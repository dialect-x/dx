// Linux amd64 host for a resident dX compiler with separate input and publication grants.
#define _GNU_SOURCE
#include "compiler-worker.h"
#include <sys/mman.h>
#include <sys/socket.h>
#include <linux/if_alg.h>
#include <ctype.h>

static bool distinct(const struct stat *previous, const char *name) {
  struct stat info;
  return !stat(name, &info) && !same(previous, &info);
}

static char *parent_path(const char *path) {
  const char *slash = strrchr(path, '/');
  return slash ? strndup(path, slash + 1 - path) : strdup(".");
}

static int output_directory(const char *path) {
  char *dir = parent_path(path);
  if (!dir) return -1;
  int parent = open(dir, O_PATH | O_DIRECTORY | O_CLOEXEC);
  free(dir);
  return parent;
}

static bool write_bytes(int fd, const uint8_t *bytes, size_t size) {
  while (size) {
    ssize_t n = write(fd, bytes, size);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) return false;
    bytes += n;
    size -= n;
  }
  return true;
}

// Keep the explicit compiler bytes across worker restarts and in-place edits to the original.
static int pin_compiler(const char *path, int *original) {
  int input = open(path, O_RDONLY | O_NONBLOCK | O_CLOEXEC);
  if (input < 0) return -1;
  struct stat info;
  int pinned = -1;
  if (fstat(input, &info) || !S_ISREG(info.st_mode)) goto done;
  pinned = memfd_create("dx-compiler", MFD_CLOEXEC | MFD_ALLOW_SEALING);
  if (pinned < 0) goto done;
  for (;;) {
    uint8_t buffer[65536];
    ssize_t size = read(input, buffer, sizeof buffer);
    if (!size) break;
    if (size < 0 && errno == EINTR) continue;
    if (size < 0 || !write_bytes(pinned, buffer, size)) goto failed;
  }
  if (fcntl(pinned, F_ADD_SEALS, F_SEAL_WRITE | F_SEAL_GROW | F_SEAL_SHRINK | F_SEAL_SEAL) == 0) goto done;
failed:
  close(pinned);
  pinned = -1;
done:
  if (pinned >= 0 && original) *original = input;
  else close(input);
  return pinned;
}

// Keep multiline tool diagnostics in a single reply, including embedded NULs.
static void diagnostic(const char *prefix, const char *message, size_t length) {
  printf("{\"ok\":false,\"diagnostic\":\"%s", prefix);
  for (size_t i = 0; i < length; ++i) {
    unsigned char c = message[i];
    if (c < 32 || c == '"' || c == '\\') printf("\\u%04x", (unsigned)c);
    else putchar(c);
  }
  puts("\"}");
}

// Give wasm-tools the verified bytes on stdin and keep the session protocol private.
// A negative output descriptor requests validation without printing.
static bool wasm_tool(const uint8_t *bytes, size_t size, int output, bool session) {
  bool ok = false;
  int input = memfd_create("dx-wasm", MFD_CLOEXEC);
  int report = memfd_create("dx-diagnostic", MFD_CLOEXEC);
  if (input < 0 || report < 0 || !write_bytes(input, bytes, size) || lseek(input, 0, SEEK_SET)) goto done;
  pid_t child = fork();
  if (child < 0) goto done;
  if (!child) {
    int fd = output < 0 ? open("/dev/null", O_WRONLY) : output;
    if (dup2(input, 0) < 0 || dup2(fd, 1) < 0 || dup2(report, 2) < 0) _exit(1);
    if (output < 0) execlp("wasm-tools", "wasm-tools", "validate", "--features", "all", NULL);
    else execlp("wasm-tools", "wasm-tools", "print", "--name-unnamed", NULL);
    if (errno == ENOENT && output >= 0)
      dprintf(2, "Standalone --format wat requires wasm-tools on PATH.");
    _exit(1);
  }
  int status;
  while (waitpid(child, &status, 0) < 0) if (errno != EINTR) goto done;
  ok = WIFEXITED(status) && !WEXITSTATUS(status);
  if (ok && output >= 0) ok = lseek(output, 0, SEEK_END) > 0;
done:
  if (!ok && output >= 0) {
    off_t end = report < 0 ? -1 : lseek(report, 0, SEEK_END);
    char *message = end > 0 && end <= 1024 * 1024 ? mmap(NULL, end, PROT_READ, MAP_PRIVATE, report, 0) : MAP_FAILED;
    size_t first = 0, last = message == MAP_FAILED ? 0 : (size_t)end;
    while (first < last && isspace((unsigned char)message[first])) first++;
    while (first < last && isspace((unsigned char)message[last - 1])) last--;
    const char *reason = first < last ? message + first : "wasm-tools failed";
    size_t length = first < last ? last - first : strlen(reason);
    if (session) diagnostic("", reason, length);
    else { fwrite(reason, 1, length, stderr); fputc('\n', stderr); }
    if (message != MAP_FAILED) munmap(message, end);
  }
  if (input >= 0) close(input);
  if (report >= 0) close(report);
  return ok;
}

// The first argument selects a session or names the private proof for a one-shot build.
enum { SCRIPT = 1, ENTRY, OUTPUT, FORMAT, COMPILER, WORKSPACE, OTHER_COMPILER, MODE,
       ROOT, STANDARD, MANIFEST, TOOLS, RUNNER };

enum publication { BAD_PATH, PUBLISHED, REPORTED };

// The output directory is pinned across staging, alias checks and rename.
static enum publication publish(char **args, const struct grants *grants, int pinned,
                                const char *names, size_t length, const uint8_t *bytes, size_t size, bool draft) {
  const char *path = args[OUTPUT], *compiler = args[COMPILER], *other = args[OTHER_COMPILER], *entry = args[ENTRY];
  const char *leaf = strrchr(path, '/');
  leaf = leaf ? leaf + 1 : path;
  int parent = pinned < 0 ? output_directory(path) : dup(pinned);
  if (parent < 0) return BAD_PATH;
  char stage[96];
  snprintf(stage, sizeof stage, "/proc/self/fd/%d/.dx-build-XXXXXX", parent);
  enum publication result = BAD_PATH;
  // An absent lockfile is still an input to library resolution.
  if (grants->library && !strcmp(leaf, "dx.lock")) {
    // The entry directory can be below the workspace grant.
    struct stat directory;
    char *input = parent_path(entry);
    if (!input) goto done;
    bool allowed = !fstat(parent, &directory) && distinct(&directory, input);
    free(input);
    if (!allowed) goto done;
  }
  if (!mkdtemp(stage)) goto done;
  int work = open(stage, O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
  if (work < 0) goto cleanup;
  int fd = openat(work, "output", O_CREAT | O_EXCL | O_WRONLY | O_CLOEXEC, 0666);
  if (fd < 0) goto finish;
  bool wat = !strcmp(args[FORMAT], "wat");
  bool written = wat ? wasm_tool(bytes, size, fd, pinned < 0) : write_bytes(fd, bytes, size);
  if (wat && !written) result = REPORTED;
  if (close(fd) || !written || (wat && !unchanged(args + ROOT, grants))) goto discard;
  // A draft publication lists the proposed file first, even before its first save.
  size_t saved = 0;
  if (draft) {
    struct stat input, directory;
    char *dir = parent_path(names);
    bool separate = dir && !stat(dir, &input) && S_ISDIR(input.st_mode) &&
                    (strcmp(leaf, strrchr(names, '/') + 1) ||
                     (!fstat(parent, &directory) && !same(&directory, &input)));
    free(dir);
    if (!separate) goto discard;
    if (lstat(names, &input)) {
      if (errno != ENOENT) goto discard;
      saved = strlen(names) + 1;
      if (saved >= length) goto discard;
    }
  }
  struct stat previous;
  if (!fstatat(parent, leaf, &previous, AT_SYMLINK_NOFOLLOW)) {
    if (!S_ISREG(previous.st_mode) || !distinct(&previous, compiler) || (*other && !distinct(&previous, other)) ||
        !distinct(&previous, entry) || !distinct(&previous, "/proc/self/exe")) goto discard;
    for (size_t i = saved; i < length; i += strlen(names + i) + 1)
      if (!distinct(&previous, names + i)) goto discard;
    if (faccessat(parent, leaf, W_OK, AT_EACCESS) ||
        fchmodat(work, "output", previous.st_mode & 0777, 0)) goto discard;
  } else if (errno != ENOENT) goto discard;
  if (!renameat(work, "output", parent, leaf)) result = PUBLISHED;
discard:
  if (result != PUBLISHED) unlinkat(work, "output", 0);
finish:
  close(work);
cleanup:
  rmdir(stage);
done:
  close(parent);
  return result;
}

// Use wasm-tools for proposal-specific validation if the SDK lacks a feature.
static bool valid(wasm_engine_t *engine, const uint8_t *bytes, size_t size, bool *unsupported) {
  if (size < 8 || memcmp(bytes, "\0asm\1\0\0\0", 8)) return false;
  wasmtime_error_t *error = wasmtime_module_validate(engine, bytes, size);
  if (!error) return true;
  wasm_name_t reason;
  wasmtime_error_message(error, &reason);
  const char *features[] = {"stack switching", "stack-switching", "custom descriptor",
                            "custom-descriptor", "heap type Exact("};
  for (size_t i = 0; i < sizeof features / sizeof *features; i++)
    if (memmem(reason.data, reason.size, features[i], strlen(features[i]))) *unsupported = true;
  wasm_name_delete(&reason);
  wasmtime_error_delete(error);
  return false;
}

enum operation { RESIDENT, BUILD_ONCE, RUN_ONCE };
enum reply { DONE, REDIRECT, FAILED, REJECTED, INVALID_PATH, NEEDS_HOST, NEEDS_CLOCK, NEEDS_PROCESS, NEEDS_BOTH,
             NEEDS_TCP, NEEDS_CLOCK_TCP, NEEDS_PROCESS_TCP, NEEDS_ALL };

// Retain one validated module for the lifetime of this engine.
struct validated_module {
  uint8_t *bytes;
  size_t size;
};

enum { BUILD_VERB = sizeof "build" - 1, BUILD_IMPORT = sizeof "build-import " - 1 };

// The worker owns diagnostic formatting and the host sees only complete, counted binary frames.
static enum reply build(struct worker w, wasm_engine_t *engine, char **args,
                        const struct grants *grants, enum operation operation, int pinned,
                        struct validated_module *previous, const struct request_line *draft) {
  bool once = operation != RESIDENT;
  if (!unchanged(args + ROOT, grants)) return REDIRECT;
  const char *request = *args[MODE] ? "module" : "build";
  char *header = NULL, *proof = NULL;
  size_t capacity = 0;
  ssize_t n;
  if (w.send) {
    if (draft) {
      // Replace just the public verb and leave the complete draft for the dX parser.
      if (fputs(request, w.send) == EOF ||
          !send_request(w, draft->text + BUILD_VERB, draft->size - BUILD_VERB)) return FAILED;
    } else if (fprintf(w.send, "%s%s\n", request, once ? "-once" : "") < 0 || fflush(w.send)) return FAILED;
    n = response(w, args[TOOLS], &header);
    if (once && n > 9 && !memcmp(header, "DXCACHE1 ", 9)) {
      proof = header;
      header = NULL;
      n = getline(&header, &capacity, w.receive);
    }
  } else {
    // A verifier may supply a publication frame but cannot request scalar execution.
    n = getline(&header, &capacity, w.receive);
  }
  char *names = NULL;
  uint8_t *bytes = NULL;
  enum reply result = FAILED;
  if (n <= 0 || header[n - 1] != '\n') goto done;
  if (once && !strcmp(header, "DXERROR1\n")) {
    result = REJECTED;
    goto done;
  }
  if (!strncmp(header, "{\"ok\":false,", 12)) {
    if (once) {
      result = REDIRECT;
      goto done;
    }
    fputs(header, stdout);
    result = DONE;
    goto done;
  }
  size_t length, size;
  int end = 0;
  char check[48];
  static const struct { const char *tag; enum reply runner; } commands[] = {
    {"DXWASI1 ", DONE}, {"DXCLOCK1 ", NEEDS_CLOCK},
    {"DXPROC1 ", NEEDS_PROCESS}, {"DXCPROC1 ", NEEDS_BOTH},
    {"DXTCP1 ", NEEDS_TCP}, {"DXCTCP1 ", NEEDS_CLOCK_TCP},
    {"DXPTCP1 ", NEEDS_PROCESS_TCP}, {"DXCPTCP1 ", NEEDS_ALL}
  };
  const char *tag = "DXBUILD1 ";
  enum reply runner = NEEDS_HOST;
  for (size_t i = 0; once && i < sizeof commands / sizeof *commands; i++) {
    if (!strncmp(header, commands[i].tag, strlen(commands[i].tag))) {
      tag = commands[i].tag;
      runner = commands[i].runner;
      break;
    }
  }
  size_t prefix = strlen(tag);
  if (strncmp(header, tag, prefix) ||
      sscanf(header + prefix, "%10zu %10zu%n", &length, &size, &end) != 2 ||
      prefix + end != (size_t)n - 1 || !length || length > INT_MAX || !size || size > INT_MAX - length ||
      snprintf(check, sizeof check, "%s%zu %zu\n", tag, length, size) != n ||
      memcmp(check, header, n)) goto done;
  names = malloc(length + 1);
  bytes = malloc(size);
  if (!names || !bytes || fread(names, 1, length, w.receive) != length ||
      fread(bytes, 1, size, w.receive) != size || getc(w.receive) != '\n') goto done;
  names[length] = 0;
  for (size_t i = 0; i <= length; i += strlen(names + i) + 1)
    if (names[i] != '/') goto done;
  // Build-only frames can be published to a file but must never reach the plain runner.
  if (operation == RUN_ONCE && runner == NEEDS_HOST) {
    result = NEEDS_HOST;
    goto done;
  }
  enum publication publication;
  bool unsupported = false;
  bool identical = previous && previous->size == size && !memcmp(previous->bytes, bytes, size);
  if (!identical && !valid(engine, bytes, size, &unsupported) &&
      !(unsupported && wasm_tool(bytes, size, -1, false))) {
    if (once) {
      fputs("Invalid standalone Wasm output\n", stderr);
      result = REJECTED;
      goto done;
    }
    puts("{\"ok\":false,\"diagnostic\":\"Invalid standalone Wasm output\"}");
  } else if (!unchanged(args + ROOT, grants)) {
    result = REDIRECT;
    goto done;
  } else if (once && !*args[OUTPUT]) {
    if (!strcmp(args[FORMAT], "wat")) {
      // Do not expose a partial listing if the printer fails after writing.
      int fd = memfd_create("dx-wat", MFD_CLOEXEC);
      bool ok = fd >= 0 && wasm_tool(bytes, size, fd, false);
      off_t end = ok ? lseek(fd, 0, SEEK_END) : -1;
      void *text = end > 0 ? mmap(NULL, end, PROT_READ, MAP_PRIVATE, fd, 0) : MAP_FAILED;
      ok = text != MAP_FAILED && write_bytes(STDOUT_FILENO, text, end);
      if (text != MAP_FAILED) munmap(text, end);
      if (fd >= 0) close(fd);
      if (!ok) { result = REJECTED; goto done; }
    } else if (fwrite(bytes, 1, size, stdout) != size || fflush(stdout)) {
      result = REJECTED;
      goto done;
    }
  } else if ((publication = publish(args, grants, pinned, names, length, bytes, size, draft != NULL)) == PUBLISHED) {
    // Only a successful resident publication can transfer its frame to the cache.
    if (previous && !identical) {
      free(previous->bytes);
      *previous = (struct validated_module){0};
      if (size <= 16777216) {
        previous->bytes = bytes;
        previous->size = size;
        bytes = NULL;
      }
    }
    if (!once) puts("{\"ok\":true}");
  } else if (once) {
    if (publication == REPORTED) { result = REJECTED; goto done; }
    fprintf(stderr, "Invalid output path: %s\n", args[OUTPUT]);
    result = INVALID_PATH;
    goto done;
  } else if (publication == BAD_PATH) diagnostic("Invalid output path: ", args[OUTPUT], strlen(args[OUTPUT]));
  result = operation == RUN_ONCE ? runner : DONE;
  // Only the launcher can rename a complete private record into the cache.
  if (proof && *args[SCRIPT] && length + size <= 16777216) {
    FILE *file = fopen(args[SCRIPT], "wx");
    if (file) {
      bool ok = fputs(proof + 9, file) >= 0 && fputs(header, file) >= 0 &&
        fwrite(names, 1, length, file) == length && fwrite(bytes, 1, size, file) == size;
      if (fclose(file) || !ok) unlink(args[SCRIPT]);
    }
  }
done:
  free(proof);
  free(header);
  free(names);
  free(bytes);
  return result;
}

// Keep the compiler image across edits and grant loose files only their own directory.
struct resident {
  struct worker worker;
  struct grants grants;
  char *root;
};

static void close_session(struct resident *session) {
  if (session->worker.pid) stop(session->worker);
  free(session->root);
  *session = (struct resident){0};
}

// Resolve the entry layout again only when a directory or the manifest changes.
static bool ready(struct resident *s, char **args, bool checker) {
  char **dirs = args + ROOT;
  if (s->worker.pid && unchanged(dirs, &s->grants)) return true;
  close_session(s);
  char *dir = parent_path(args[ENTRY]);
  if (!dir) return false;
  size_t length = strlen(dir);
  if (length > 1 && dir[length - 1] == '/') dir[length - 1] = 0;
  bool ok = false;
  char *canonical = realpath(dir, NULL), *workspace = NULL, *grant = NULL, *standard = NULL, *name = NULL;
  if (!canonical || strcmp(dir, canonical)) goto done;
  struct session_input input = {.library = same_layout(args[MANIFEST], true)};
  if (!input.library && !same_layout(args[MANIFEST], false)) goto done;
  const char *file = strrchr(args[ENTRY], '/') + 1;
  if (*args[WORKSPACE]) {
    workspace = realpath(args[WORKSPACE], NULL);
    if (!workspace || strstr(workspace, "::")) goto done;
    size_t n = !strcmp(workspace, "/") ? 0 : strlen(workspace);
    if (strncmp(args[ENTRY], workspace, n) || args[ENTRY][n] != '/') goto done;
    if (input.library) file = args[ENTRY] + n + 1;
  }
  s->root = strdup(input.library && workspace ? workspace : dir);
  dirs[0] = s->root;
  if (!s->root || !capture(&s->grants, dirs, input, args[WORKSPACE]) ||
      !unchanged(dirs, &s->grants)) goto done;
  if (!input.library && !strcmp(dir, args[STANDARD])) {
    if (asprintf(&name, "std/%s", file) < 0) goto done;
    file = name;
  }
  if (asprintf(&grant, "%s::.", s->root) < 0 ||
      asprintf(&standard, "%s::std", args[STANDARD]) < 0) goto done;
  char **runner = args + RUNNER + 2;
  size_t i = 0;
  while (runner[i]) i++;
  char **command = calloc(i + 14, sizeof *command);
  if (!command) goto done;
  memcpy(command, runner, i * sizeof *command);
  command[i++] = "--dir";
  command[i++] = grant;
  command[i++] = "--dir";
  command[i++] = standard;
  command[i++] = args[RUNNER];
  command[i++] = "--std-preopen";
  command[i++] = "--entry";
  command[i++] = (char *)file;
  if (input.library) command[i++] = "--library";
  command[i++] = "session";
  command[i++] = checker ? "inspect" : "publish";
  command[i++] = s->root;
  command[i++] = args[RUNNER+1];
  s->worker = start(command, checker);
  free(command);
  ok = true;
done:
  free(name);
  free(standard);
  free(grant);
  free(workspace);
  free(canonical);
  free(dir);
  return ok;
}

// Overlay requests may span many buffers and contain NUL bytes.
static bool exchange_check(struct worker w, const char *request, size_t size) {
  if (!send_request(w, request, size)) return false;
  char *line = NULL;
  size_t capacity = 0;
  ssize_t n = getline(&line, &capacity, w.receive);
  bool ok = n > 0 && line[n-1] == '\n' && !strncmp(line, "{\"ok\":", 6);
  if (ok) fwrite(line, 1, n, stdout);
  free(line);
  return ok;
}

static int serve_checks(char **args) {
  struct resident session = {0};
  struct request_line request = {0};
  int status;
  while ((status = read_request(&request)) > 0) {
    if (!ready(&session, args, true)) {
      puts("{\"ok\":false,\"diagnostic\":\"Cannot open check session inputs\"}");
    } else if (!exchange_check(session.worker, request.text, request.size)) {
      close_session(&session);
      puts("{\"ok\":false,\"diagnostic\":\"Check worker failed\"}");
    }
    if (fflush(stdout)) break;
  }
  free(request.text);
  close_session(&session);
  return status < 0;
}

// Match the stream budget in tools/source-batch.dx, including each length.
enum { SOURCE_LIMIT = 8 * 1024 * 1024 };

// Frame explicit regular files for a dX reader without granting their directories.
// A short read ends the stream before any later input can complete this file.
static int sources(void) {
  char *path = NULL;
  size_t capacity = 0;
  int remaining = SOURCE_LIMIT;
  ssize_t n;
  while ((n = getdelim(&path, &capacity, 0, stdin)) > 0) {
    if (path[n - 1]) break;
    int fd = open(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC);
    if (fd < 0) break;
    struct stat info;
    if (fstat(fd, &info) || !S_ISREG(info.st_mode) || info.st_size < 0 || info.st_size > remaining - 4) {
      close(fd);
      break;
    }
    uint32_t size = info.st_size;
    remaining -= 4 + size;
    if (fwrite(&size, sizeof size, 1, stdout) != 1) {
      close(fd);
      break;
    }
    char buf[65536];
    while (size) {
      n = read(fd, buf, size < sizeof buf ? size : sizeof buf);
      if (n < 0 && errno == EINTR) continue;
      if (n <= 0 || fwrite(buf, 1, n, stdout) != (size_t)n) break;
      size -= n;
    }
    // A growing final input must also invalidate the otherwise complete stream.
    if (!size && read(fd, buf, 1) != 0) {
      fputc(0, stdout);
      close(fd);
      break;
    }
    close(fd);
    if (size) break;
  }
  free(path);
  return feof(stdin) && !ferror(stdin) && !fflush(stdout) ? 0 : 2;
}

// The formatter sees only framed bytes and labels, never a directory or source descriptor.
struct format_input {
  int fd, destination;
  struct stat info;
  char *original;
  char *revision;
  size_t length;
};

static bool read_source(int fd, char *bytes, size_t size) {
  while (size) {
    ssize_t n = read(fd, bytes, size);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) return false;
    bytes += n;
    size -= n;
  }
  char extra;
  return read(fd, &extra, 1) == 0;
}

// Hash the sealed bytes that the worker can actually open.
static bool compiler_digest(int image, int algorithm, const char *expected) {
  struct stat info;
  if (fstat(image, &info) || info.st_size <= 0) return false;
  size_t size = info.st_size;
  const uint8_t *bytes = mmap(NULL, size, PROT_READ, MAP_PRIVATE, image, 0);
  if (bytes == MAP_FAILED) return false;
  int hash = accept4(algorithm, NULL, NULL, SOCK_CLOEXEC);
  bool matches = false;
  if (hash >= 0) {
    size_t sent = 0;
    while (sent < size) {
      size_t left = size - sent;
      ssize_t length = send(hash, bytes + sent, left < 65536 ? left : 65536, MSG_MORE);
      if (length < 0 && errno == EINTR) continue;
      if (length <= 0) break;
      sent += length;
    }
    uint8_t digest[32];
    if (sent == size && send(hash, "", 0, 0) == 0 && recv(hash, digest, sizeof digest, 0) == sizeof digest) {
      const char hex[] = "0123456789abcdef";
      char encoded[64];
      for (size_t i = 0; i < sizeof digest; ++i) {
        encoded[2*i] = hex[digest[i] >> 4];
        encoded[2*i+1] = hex[digest[i] & 15];
      }
      matches = !memcmp(encoded, expected, sizeof encoded);
    }
    close(hash);
  }
  munmap((void *)bytes, size);
  return matches;
}

// A missing companion, changed compiler or unavailable kernel hash leaves the general worker selected.
static int paired_compiler(int general, const char *path, int *original) {
  char manifest[PATH_MAX], peer[PATH_MAX];
  char *directory = parent_path(path);
  if (!directory) return -1;
  int length = snprintf(manifest, sizeof manifest, "%sresident-compiler.sha256", directory);
  int peer_length = snprintf(peer, PATH_MAX, "%sresident-compiler.wasm", directory);
  free(directory);
  if (length < 0 || length >= PATH_MAX || peer_length < 0 || peer_length >= PATH_MAX) return -1;
  int file = open(manifest, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC);
  if (file < 0) return -1;
  char digests[130];
  struct stat info;
  bool valid = !fstat(file, &info) && S_ISREG(info.st_mode) &&
               read_source(file, digests, sizeof digests) && digests[64] == '\n' && digests[129] == '\n';
  close(file);
  if (!valid) return -1;
  int algorithm = socket(AF_ALG, SOCK_SEQPACKET | SOCK_CLOEXEC, 0);
  if (algorithm < 0) return -1;
  struct sockaddr_alg sha256 = {.salg_family = AF_ALG, .salg_type = "hash", .salg_name = "sha256"};
  int worker = -1;
  if (!bind(algorithm, (struct sockaddr *)&sha256, sizeof sha256) &&
      compiler_digest(general, algorithm, digests)) {
    worker = pin_compiler(peer, original);
    if (worker >= 0 && !compiler_digest(worker, algorithm, digests + 65)) {
      close(worker);
      close(*original);
      worker = -1;
    }
  }
  close(algorithm);
  return worker;
}

// Retry from offset zero after a partial write.
static bool write_revision(const struct format_input *file) {
  int fd = file->destination;
  if (lseek(fd, 0, SEEK_SET) || ftruncate(fd, 0)) return false;
  size_t at = 0;
  while (at < file->length) {
    ssize_t n = write(fd, file->revision + at, file->length - at);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) break;
    at += n;
  }
  return at == file->length;
}

// This one-shot command owns all snapshots and descriptors until process exit.
// Only status 4 allows the launcher to retry through another reader before publication.
static int format_files(char **runner, char **paths, int count) {
  struct format_input *files = calloc(count, sizeof *files);
  int input = memfd_create("dx-sources", MFD_CLOEXEC);
  int output = memfd_create("dx-edits", MFD_CLOEXEC);
  int report = memfd_create("dx-report", MFD_CLOEXEC);
  if (!files || input < 0 || output < 0 || report < 0) return 4;
  int remaining = SOURCE_LIMIT;
  for (int i = 0; i < count; i++) {
    struct format_input *file = files + i;
    file->fd = open(paths[i], O_RDONLY | O_NONBLOCK | O_NOFOLLOW | O_CLOEXEC);
    if (file->fd < 0 || fstat(file->fd, &file->info) || !S_ISREG(file->info.st_mode) ||
        file->info.st_size < 0 || file->info.st_size > remaining - 4) return 4;
    uint32_t size = file->info.st_size;
    remaining -= 4 + size;
    file->original = malloc(size + 1);
    if (!file->original) return 4;
    if (!read_source(file->fd, file->original, size)) goto changed;
    if (write(input, &size, 4) != 4 || write(input, file->original, size) != size) return 4;
  }
  if (lseek(input, 0, SEEK_SET)) return 4;
  pid_t child = fork();
  if (child < 0) return 4;
  if (!child) {
    if (dup2(input, 0) < 0 || dup2(output, 1) < 0 || dup2(report, 2) < 0) _exit(2);
    execvp(*runner, runner);
    _exit(2);
  }
  int status;
  while (waitpid(child, &status, 0) < 0) if (errno != EINTR) goto invalid;
  if (!WIFEXITED(status) || lseek(report, 0, SEEK_SET) || lseek(output, 0, SEEK_SET)) goto invalid;
  FILE *messages = fdopen(report, "r");
  FILE *edits = fdopen(output, "r");
  if (!messages || !edits) goto invalid;
  char *line = NULL;
  size_t capacity = 0;
  if (WEXITSTATUS(status) == 3) {
    while (getline(&line, &capacity, messages) >= 0) fputs(line, stderr);
    return 1;
  }
  if (WEXITSTATUS(status)) goto invalid;
  for (int i = 0; i < count; i++) {
    struct format_input *file = files + i;
    ssize_t n = getline(&line, &capacity, messages);
    if (n == 10 && !memcmp(line, "unchanged\n", 10)) continue;
    if (!frame_size("formatted ", line, n, &file->length)) goto invalid;
    file->revision = malloc(file->length + 1);
    if (!file->revision || fread(file->revision, 1, file->length, edits) != file->length) goto invalid;
  }
  if (getline(&line, &capacity, messages) != 6 || memcmp(line, "ready\n", 6) ||
      getc(messages) != EOF || getc(edits) != EOF || ferror(messages) || ferror(edits)) goto invalid;
  for (int i = 0; i < count; i++) {
    struct format_input *file = files + i;
    struct stat current;
    size_t size = file->info.st_size;
    char *bytes = malloc(size + 1);
    if (!bytes || lseek(file->fd, 0, SEEK_SET) || !read_source(file->fd, bytes, size) ||
        memcmp(bytes, file->original, size) || lstat(paths[i], &current) || !same(&file->info, &current)) goto changed;
    free(bytes);
    if (!file->revision) continue;
    // Resolve every writable descriptor before truncating the first file.
    char path[64];
    snprintf(path, sizeof path, "/proc/self/fd/%d", file->fd);
    file->destination = open(path, O_WRONLY | O_CLOEXEC);
    if (file->destination < 0) {
      fprintf(stderr, "Cannot write %s\n", paths[i]);
      return 1;
    }
  }
  for (int i = 0; i < count; i++) {
    if (!files[i].revision) continue;
    int j = 0;
    while (j < i && strcmp(paths[j], paths[i])) j++;
    if (j < i) continue;
    if ((!write_revision(files + i) && !write_revision(files + i)) || close(files[i].destination)) {
      fprintf(stderr, "Cannot write %s\n", paths[i]);
      return 1;
    }
  }
  return 0;
changed:
  fputs("File changed during edit\n", stderr);
  return 1;
invalid:
  fputs("Invalid formatter response\n", stderr);
  return 1;
}

// Runs a script with the grants selected by its installed entry point.
int installed_script(const char *directory, bool writable, const char *paths, bool clock_enabled,
                     const char *allowed, const uint16_t *ports);

// Accept only the environment name grammar understood by the launcher.
static bool environment_name(const char *name) {
  return *name && (*name < '0' || *name > '9') &&
    !name[strspn(name, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789")];
}

// Each TCP port is a canonical decimal number, with zero denying that operation.
static bool port_grant(const char *field, uint16_t *port) {
  if (!*field || (*field == '0' && field[1])) return false;
  unsigned value = 0;
  for (; *field; field++) {
    if (*field < '0' || *field > '9') return false;
    value = value * 10 + (*field - '0');
    if (value > UINT16_MAX) return false;
  }
  *port = value;
  return true;
}

// Directory runners receive a preopen path and the retained import set before the grant lists.
static int run_script(const char *host, const char *data, size_t size) {
  const bool writable = !strcmp(host, "write-host");
  const char *directory = NULL;
  size_t at = 0;
  if (writable || !strcmp(host, "read-host")) {
    directory = data;
    at = strlen(directory) + 1;
    if (!*directory || at >= size) return 2;
    host = data + at;
    at += strlen(host) + 1;
  }
  uint16_t ports[2];
  const bool tcp = !strcmp(host, "tcp-host");
  if (tcp) {
    for (size_t i = 0; i < 2; i++) {
      if (at >= size || !port_grant(data + at, &ports[i])) return 2;
      at += strlen(data + at) + 1;
    }
    if (at >= size) return 2;
    host = data + at;
    at += strlen(host) + 1;
  }
  const bool both = !strcmp(host, "clock-process-host");
  const bool process = both || !strcmp(host, "process-host");
  const bool clock = both || !strcmp(host, "clock-host");
  if (!process && !clock && strcmp(host, "wasi")) return 2;
  const char *paths = process ? data + at : NULL;
  while (process && at < size && data[at]) {
    if (data[at] != '/') return 2;
    at += strlen(data + at) + 1;
  }
  if (at >= size || data[at]) return 2;
  if (at < size - 1) at++;
  const char *names = data + at;
  while (at < size && environment_name(data + at)) at += strlen(data + at) + 1;
  if (at != size - 1) return 2;
  return installed_script(directory, writable, paths, clock, names, tcp ? ports : NULL);
}

// Read the private descriptor once and close it before starting the guest.
static int script(const char *host) {
  struct stat info;
  if (fstat(5, &info) || !S_ISREG(info.st_mode) || info.st_size < 1) return 2;
  size_t size = info.st_size;
  char *data = malloc(size);
  if (!data) return 2;
  bool valid = read_source(5, data, size) && data[size - 1] == 0;
  close(5);
  int status = valid ? run_script(host, data, size) : 2;
  free(data);
  return status;
}

int main(int argc, char **argv) {
  // Select the entry point before interpreting any script arguments as host options.
  const char *name = argc ? basename(argv[0]) : "";
  if (!strcmp(name, "clock-host") || !strcmp(name, "process-host") ||
      !strcmp(name, "clock-process-host") || !strcmp(name, "read-host") ||
      !strcmp(name, "write-host") || !strcmp(name, "tcp-host")) return script(name);
  if (argc >= 6 && !strcmp(argv[1], "--format")) {
    for (int i = 3; i < argc - 1; i++)
      if (!strcmp(argv[i], "stage-frames")) return format_files(argv + 2, argv + i + 1, argc - i - 1);
    return 2;
  }
  if (argc == 2 && !strcmp(argv[1], "--sources")) return sources();
  if (argc == 2 && !strcmp(argv[1], "--supports-build-import")) return 0;
  if (argc >= 4 && !strcmp(argv[1], "--stream")) return prepare("DXWASM1 ", argv[2], argv + 3);
  signal(SIGPIPE, SIG_IGN);
  bool run = argc > 1 && (!strcmp(argv[1], "--run-once") || !strcmp(argv[1], "--run-replay"));
  bool replay = argc > 1 && (!strcmp(argv[1], "--replay") || !strcmp(argv[1], "--run-replay"));
  bool once = run || replay || (argc > 1 && !strcmp(argv[1], "--once"));
  if (once) {
    argv++;
    argc--;
  }
  if (argc <= RUNNER) return 2;
  struct grants grants;
  char **runner = argv + RUNNER;
  char compiler_path[64], peer_path[64];
  if (!once) {
    if (argc <= RUNNER + 2 || argv[ENTRY][0] != '/') return 2;
    bool checker = !strcmp(argv[1], "--check") || !strcmp(argv[1], "--check-installed");
    bool installed = !strcmp(argv[1], "--check-installed") || !strcmp(argv[1], "--publish-installed");
    if (!checker && !installed && strcmp(argv[1], "--publish")) return 2;
    if (!*argv[OTHER_COMPILER]) {
      // The host retains the sealed descriptor while each worker opens its procfs path.
      int fd = pin_compiler(runner[0], NULL);
      if (fd < 0) {
        fprintf(stderr, "Cannot pin resident compiler: %s\n", runner[0]);
        return 1;
      }
      int original;
      int peer = installed ? paired_compiler(fd, runner[0], &original) : -1;
      if (peer >= 0) {
        close(fd);
        fd = peer;
        snprintf(peer_path, sizeof peer_path, "/proc/%ld/fd/%d", (long)getpid(), original);
        argv[OTHER_COMPILER] = peer_path;
      }
      snprintf(compiler_path, sizeof compiler_path, "/proc/%ld/fd/%d", (long)getpid(), fd);
      runner[0] = compiler_path;
    }
    if (checker) return serve_checks(argv);
  } else if (!capture(&grants, argv + ROOT, session_input(runner), argv[WORKSPACE])) return 1;
  int pinned = -1;
  if (once && *argv[OUTPUT]) {
    pinned = output_directory(argv[OUTPUT]);
    if (pinned < 0) {
      fprintf(stderr, "Invalid output path: %s\n", argv[OUTPUT]);
      return 3;
    }
  }

  wasm_config_t *config = command_config(false);
  wasmtime_config_wasm_exceptions_set(config, true);
  wasm_engine_t *engine = wasm_engine_new_with_config(config);
  if (!engine) return 1;
  if (once) {
    struct worker w = replay ? (struct worker){.receive = stdin} : start(runner, false);
    enum reply reply = build(w, engine, argv, &grants, run ? RUN_ONCE : BUILD_ONCE, pinned, NULL, NULL);
    if (pinned >= 0) close(pinned);
    if (!replay) stop(w);
    wasm_engine_delete(engine);
    if (reply == INVALID_PATH) return 3;
    if (reply == NEEDS_HOST) return 4;
    // Runner statuses encode clock, process and TCP as successive bits above status 4.
    if (reply >= NEEDS_CLOCK && reply <= NEEDS_ALL) return 5 + (reply - NEEDS_CLOCK);
    return reply == DONE ? 0 : reply == REJECTED ? 1 : 2;
  }
  struct validated_module previous = {0};
  struct resident session = {0};
  struct request_line line = {0};
  int status;
  while ((status = read_request(&line)) > 0) {
    bool draft = line.size >= BUILD_IMPORT && !memcmp(line.text, "build-import ", BUILD_IMPORT);
    if (!draft && (line.size != BUILD_VERB || memcmp(line.text, "build", BUILD_VERB)))
      puts("{\"ok\":false,\"diagnostic\":\"expected build\"}");
    else if (!ready(&session, argv, false))
      puts("{\"ok\":false,\"diagnostic\":\"Cannot open build session inputs\"}");
    else {
      enum reply reply = build(session.worker, engine, argv, &session.grants, RESIDENT, -1,
                               &previous, draft ? &line : NULL);
      if (reply != DONE) {
        close_session(&session);
        if (reply == REDIRECT) puts("{\"ok\":false,\"diagnostic\":\"Build session inputs changed\"}");
        else puts("{\"ok\":false,\"diagnostic\":\"Build worker failed\"}");
      }
    }
    if (fflush(stdout)) break;
  }
  close_session(&session);
  free(line.text);
  free(previous.bytes);
  wasm_engine_delete(engine);
  return status < 0;
}
