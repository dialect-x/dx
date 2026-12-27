// Shared compiler process, scalar exchanges and line framing for the two native hosts.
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

// The launcher follows the standard grant with --entry ENTRY [--library].
struct session_input {
  const char *compiler, *entry;
  bool library;
};

static struct session_input session_input(char **runner) {
  struct session_input input = {0};
  for (int i = 1; runner[i]; i++) {
    if (strcmp(runner[i], "--std-preopen")) continue;
    input.compiler = runner[i - 1];
    if (runner[i + 1] && !strcmp(runner[i + 1], "--entry") && runner[i + 2]) {
      input.entry = runner[i + 2];
      input.library = runner[i + 3] && !strcmp(runner[i + 3], "--library");
    }
    break;
  }
  return input;
}

// The compiler tracks file contents while the host checks for a change of layout.
static bool same_layout(const char *manifest, bool library) {
  struct stat info;
  if (lstat(manifest, &info)) return !library && errno == ENOENT;
  return library && S_ISREG(info.st_mode);
}

// Both launchers pass the import root, standard directory and entry manifest in that order.
struct grants {
  struct stat root, standard, workspace;
  const char *requested;
  bool library;
};

static bool capture(struct grants *grants, char **dirs, struct session_input input, const char *workspace) {
  grants->requested = workspace && *workspace ? workspace : NULL;
  grants->library = input.library;
  return !stat(dirs[0], &grants->root) && !stat(dirs[1], &grants->standard) &&
    (!grants->requested || (!stat(workspace, &grants->workspace) &&
      (!grants->library || same(&grants->workspace, &grants->root))));
}

static bool unchanged(char **dirs, const struct grants *grants) {
  struct stat info;
  return !stat(dirs[0], &info) && same(&grants->root, &info) &&
    !stat(dirs[1], &info) && same(&grants->standard, &info) &&
    (!grants->requested || (!stat(grants->requested, &info) && same(&grants->workspace, &info))) &&
    same_layout(dirs[2], grants->library);
}

struct worker {
  pid_t pid;
  FILE *send, *receive;
};

#include "scalar-host.h"

static struct worker start(char **args, bool quiet) {
  int in[2], out[2];
  if (pipe2(in, O_CLOEXEC) || pipe2(out, O_CLOEXEC)) exit(1);
  pid_t pid = fork();
  if (pid < 0) exit(1);
  if (!pid) {
    if (dup2(in[0], 0) < 0 || dup2(out[1], 1) < 0) _exit(1);
    // Older test compilers may print usage before the general runner takes over.
    if (quiet) {
      int fd = open("/dev/null", O_WRONLY);
      if (fd < 0 || dup2(fd, 2) < 0) _exit(1);
      if (fd != 2) close(fd);
    }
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

// Every evaluation request is answered before the compiler writes its final frame.
static ssize_t response(struct worker w, const char *tools, char **header) {
  size_t cap = 0;
  ssize_t n = getline(header, &cap, w.receive);
  struct evaluations batch = {.count = 0};
  while (n > 0 && !strncmp(*header, "DXSCALAR2 ", 10)) {
    if (!scalar_exchange(w, tools, &batch, *header, n)) return -1;
    n = getline(header, &cap, w.receive);
  }
  if (n <= 0 || (*header)[n-1] != '\n') return -1;
  return n;
}

static bool frame_size(const char *tag, const char *header, ssize_t length, size_t *size) {
  char canonical[32];
  size_t prefix = strlen(tag);
  return length > 0 && (size_t)length > prefix && !memcmp(header, tag, prefix) &&
    sscanf(header + prefix, "%10zu", size) == 1 && *size <= INT_MAX &&
    snprintf(canonical, sizeof canonical, "%s%zu\n", tag, *size) == length &&
    !memcmp(canonical, header, length);
}

// Finish compile-time requests before forwarding one module to its private staging file.
static int prepare(const char *tag, char *tools, char **args) {
  signal(SIGPIPE, SIG_IGN);
  struct worker w = start(args, false);
  char *header = NULL;
  ssize_t n = response(w, tools, &header);
  size_t left = 0;
  bool diagnostic = n == 9 && !memcmp(header, "DXERROR1\n", 9);
  bool ok = diagnostic || (frame_size(tag, header, n, &left) && left);
  free(header);
  while (ok && left) {
    unsigned char buf[16384];
    size_t count = left < sizeof buf ? left : sizeof buf;
    ok = fread(buf, 1, count, w.receive) == count && fwrite(buf, 1, count, stdout) == count;
    left -= count;
  }
  fclose(w.send);
  if (ok) ok = fgetc(w.receive) == EOF && !ferror(w.receive) && !fflush(stdout);
  fclose(w.receive);
  int status;
  pid_t pid;
  do pid = waitpid(w.pid, &status, 0); while (pid < 0 && errno == EINTR);
  if (!ok || pid != w.pid || !WIFEXITED(status) || WEXITSTATUS(status)) return 2;
  return diagnostic ? 1 : 0;
}

// A replacement worker receives the outstanding request before any later pipelined request.
static bool forward(struct worker w, const char *request) {
  if (fprintf(w.send, "%s\n", request) < 0 || fflush(w.send)) return false;
  char *line = NULL;
  size_t cap = 0;
  ssize_t n = getline(&line, &cap, w.receive);
  bool ok = n > 0 && line[n-1] == '\n';
  if (ok) fputs(line, stdout);
  free(line);
  return ok;
}

// Preserve the full request even when malformed JSON contains an embedded NUL.
static bool send_request(struct worker w, const char *text, size_t size) {
  return fwrite(text, 1, size, w.send) == size && fputc('\n', w.send) != EOF && !fflush(w.send);
}

// A line includes its byte length so an embedded NUL cannot shorten a command.
struct request_line {
  char *text;
  size_t size, capacity;
  bool cr;
};

// Consume CR immediately and skip a following LF even in a separate write.
// A fixed command needs only one byte beyond its spelling to reject a longer line.
static int read_request(struct request_line *line, size_t limit) {
  line->size = 0;
  for (;;) {
    int c = getchar();
    if (line->cr && c == '\n') { line->cr = false; continue; }
    line->cr = c == '\r';
    if (c == EOF && !line->size) return 0;
    if (line->size == line->capacity) {
      size_t n = line->capacity ? line->capacity : 2048;
      char *larger = reallocarray(line->text, n, 2);
      if (!larger) return -1;
      line->text = larger;
      line->capacity = n * 2;
    }
    if (c == EOF || c == '\n' || line->cr) {
      line->text[line->size] = '\0';
      return 1;
    }
    if (!limit || line->size < limit) line->text[line->size++] = c;
  }
}
