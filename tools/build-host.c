// Linux amd64 host for a resident dX compiler with separate input and publication grants.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <signal.h>
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>
#include "command-engine.h"

static bool same(const struct stat *a, const struct stat *b) {
  return a->st_dev == b->st_dev && a->st_ino == b->st_ino;
}

static bool distinct(const struct stat *previous, const char *name) {
  struct stat info;
  return !stat(name, &info) && !same(previous, &info);
}

// The output directory is pinned across staging, alias checks and rename.
static bool publish(const char *path, const char *compiler, const char *seed, const char *entry,
                    const char *names, size_t length, const void *bytes, size_t size) {
  const char *leaf = strrchr(path, '/');
  char *dir = leaf ? strndup(path, leaf + 1 - path) : strdup(".");
  if (!dir) return false;
  leaf = leaf ? leaf + 1 : path;
  int parent = open(dir, O_PATH | O_DIRECTORY | O_CLOEXEC);
  free(dir);
  if (parent < 0) return false;
  char stage[96];
  snprintf(stage, sizeof stage, "/proc/self/fd/%d/.dx-build-XXXXXX", parent);
  bool ok = false;
  if (!mkdtemp(stage)) goto done;
  int work = open(stage, O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
  if (work < 0) goto cleanup;
  int fd = openat(work, "output", O_CREAT | O_EXCL | O_WRONLY | O_CLOEXEC, 0666);
  if (fd < 0) goto finish;
  size_t written = 0;
  while (written < size) {
    ssize_t n = write(fd, (const char *)bytes + written, size - written);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) break;
    written += n;
  }
  if (close(fd) || written != size) goto discard;
  struct stat previous;
  if (!fstatat(parent, leaf, &previous, AT_SYMLINK_NOFOLLOW)) {
    if (!S_ISREG(previous.st_mode) || !distinct(&previous, compiler) || (*seed && !distinct(&previous, seed)) ||
        !distinct(&previous, entry) || !distinct(&previous, "/proc/self/exe")) goto discard;
    for (size_t i = 0; i < length; i += strlen(names + i) + 1)
      if (!distinct(&previous, names + i)) goto discard;
  } else if (errno != ENOENT) goto discard;
  ok = !renameat(work, "output", parent, leaf);
discard:
  if (!ok) unlinkat(work, "output", 0);
finish:
  close(work);
cleanup:
  rmdir(stage);
done:
  close(parent);
  return ok;
}

// The launcher has already checked the path as UTF-8.
static void invalid_output(const char *path) {
  fputs("{\"ok\":false,\"diagnostic\":\"Invalid output path: ", stdout);
  for (const unsigned char *s = (const unsigned char *)path; *s; s++) {
    if (*s < 32 || *s == '"' || *s == '\\') printf("\\u%04x", (unsigned)*s);
    else putchar(*s);
  }
  puts("\"}");
}

// Leave proposal-specific validation to the regular publisher if the SDK lacks a feature.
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

// The launcher supplies the regular publisher followed by directory identities and the compiler command.
enum { SCRIPT = 1, ENTRY, OUTPUT, FORMAT, COMPILER, WORKSPACE, SEED, MODE,
       ROOT, STANDARD, MANIFEST, TOOLS, RUNNER };
struct worker {
  pid_t pid;
  FILE *send, *receive;
};

#include "scalar-host.h"

static struct worker start(char **args) {
  int in[2], out[2];
  if (pipe2(in, O_CLOEXEC) || pipe2(out, O_CLOEXEC)) exit(1);
  pid_t pid = fork();
  if (pid < 0) exit(1);
  if (!pid) {
    if (dup2(in[0], 0) < 0 || dup2(out[1], 1) < 0) _exit(1);
    execvp(args[0], args);
    _exit(1);
  }
  close(in[0]);
  close(out[1]);
  FILE *send = fdopen(in[1], "w"), *receive = fdopen(out[0], "r");
  if (!send || !receive) exit(1);
  return (struct worker){pid, send, receive};
}

static void stop(struct worker w) {
  fclose(w.send);
  fclose(w.receive);
  while (waitpid(w.pid, NULL, 0) < 0 && errno == EINTR) {}
}

static bool unchanged(char **args, const struct stat *root, const struct stat *standard) {
  struct stat info;
  return !stat(args[ROOT], &info) && same(root, &info) &&
    !stat(args[STANDARD], &info) && same(standard, &info) &&
    lstat(args[MANIFEST], &info) && errno == ENOENT;
}

enum reply { DONE, REDIRECT, FAILED };

// The worker owns diagnostic formatting and the host sees only complete, counted binary frames.
static enum reply build(struct worker w, wasm_engine_t *engine, char **args,
                        const struct stat *root, const struct stat *standard) {
  if (!unchanged(args, root, standard)) return REDIRECT;
  const char *request = *args[MODE] ? "module" : "build";
  if (fprintf(w.send, "%s\n", request) < 0 || fflush(w.send)) return FAILED;
  char *header = NULL;
  size_t cap = 0;
  ssize_t n = getline(&header, &cap, w.receive);
  char *names = NULL;
  uint8_t *bytes = NULL;
  enum reply result = FAILED;
  struct evaluations batch = {.count = 0};
  while (n > 0 && !strncmp(header, "DXSCALAR2 ", 10)) {
    if (!scalar_exchange(w, args[TOOLS], &batch, header, n)) goto done;
    n = getline(&header, &cap, w.receive);
  }
  if (n <= 0 || header[n-1] != '\n') goto done;
  if (!strncmp(header, "{\"ok\":false,", 12)) {
    fputs(header, stdout);
    result = DONE;
    goto done;
  }
  size_t length, size;
  int end = 0;
  char check[48];
  if (sscanf(header, "DXBUILD1 %10zu %10zu%n", &length, &size, &end) != 2 ||
      end != n - 1 || !length || length > INT_MAX || !size || size > INT_MAX - length ||
      snprintf(check, sizeof check, "DXBUILD1 %zu %zu\n", length, size) != n ||
      memcmp(check, header, n)) goto done;
  names = malloc(length + 1);
  bytes = malloc(size);
  if (!names || !bytes || fread(names, 1, length, w.receive) != length ||
      fread(bytes, 1, size, w.receive) != size || getc(w.receive) != '\n') goto done;
  names[length] = 0;
  for (size_t i = 0; i <= length; i += strlen(names + i) + 1)
    if (names[i] != '/') goto done;
  bool unsupported = false;
  if (!valid(engine, bytes, size, &unsupported)) {
    if (unsupported) {
      result = REDIRECT;
      goto done;
    }
    puts("{\"ok\":false,\"diagnostic\":\"Invalid standalone Wasm output\"}");
  } else if (!unchanged(args, root, standard)) {
    result = REDIRECT;
    goto done;
  } else if (publish(args[OUTPUT], args[COMPILER], args[SEED], args[ENTRY], names, length, bytes, size))
    puts("{\"ok\":true}");
  else invalid_output(args[OUTPUT]);
  result = DONE;
done:
  free(header);
  free(names);
  free(bytes);
  return result;
}

// A replacement worker receives the outstanding build before any later pipelined request.
static bool forward(struct worker w) {
  if (fputs("build\n", w.send) < 0 || fflush(w.send)) return false;
  char *line = NULL;
  size_t cap = 0;
  ssize_t n = getline(&line, &cap, w.receive);
  bool ok = n > 0 && line[n-1] == '\n';
  if (ok) fputs(line, stdout);
  free(line);
  return ok;
}

// Read CR immediately and consume its optional LF even when it arrives in a separate write.
int main(int argc, char **argv) {
  if (argc <= RUNNER) return 2;
  struct stat root, standard;
  if (stat(argv[ROOT], &root) || stat(argv[STANDARD], &standard)) return 1;
  // A checkout can hold an unlinked compiler copy for both workers while protecting the published path.
  char **runner = argv + RUNNER;
  char *image = *argv[SEED] ? *runner++ : NULL;
  if (!*runner) return 2;
  struct worker w = start(runner);
  signal(SIGPIPE, SIG_IGN);
  wasm_config_t *config = command_config(false);
  wasmtime_config_wasm_exceptions_set(config, true);
  wasm_engine_t *engine = wasm_engine_new_with_config(config);
  if (!engine) return 1;
  char *fallback[] = {"node", argv[SCRIPT], argv[ENTRY], argv[OUTPUT], argv[FORMAT],
    argv[COMPILER], argv[WORKSPACE], argv[SEED], argv[MODE], image, NULL};
  char line[6];
  size_t used = 0;
  bool cr = false, redirected = false;
  for (;;) {
    int c = getchar();
    if (cr && c == '\n') { cr = false; continue; }
    cr = c == '\r';
    if (c != EOF && c != '\n' && !cr) {
      if (used < sizeof line) line[used++] = c;
      continue;
    }
    if (c == EOF && !used) break;
    if (used != 5 || memcmp(line, "build", 5))
      puts("{\"ok\":false,\"diagnostic\":\"expected build\"}");
    else {
      enum reply reply = redirected ? REDIRECT : build(w, engine, argv, &root, &standard);
      if (reply == REDIRECT && !redirected) {
        stop(w);
        w = start(fallback);
        redirected = true;
      }
      if (reply == FAILED || (reply == REDIRECT && !forward(w))) {
        stop(w);
        puts("{\"ok\":false,\"diagnostic\":\"Build worker failed\"}");
        w = start(redirected ? fallback : runner);
      }
    }
    used = 0;
    if (fflush(stdout) || c == EOF) break;
  }
  stop(w);
  wasm_engine_delete(engine);
  return 0;
}
