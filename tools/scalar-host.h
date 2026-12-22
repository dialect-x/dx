// Isolated Wasmtime invocations for the Linux build host.
#include <poll.h>
#include <sys/mman.h>
#include <sys/resource.h>
#include <sys/syscall.h>

struct evaluations {
  char snapshot[65], ids[128][65];
  size_t count;
};

// The child receives a seekable expression and private, bounded output streams.
// No session pipe or project directory is passed to the evaluator.
static const char *invoke_scalar(char *wrapper, int files[3], unsigned char *output, size_t *length) {
  char *argv[] = {"wasmtime", "run",
#include "scalar-options.h"
    "--preload", "expr=/proc/self/fd/0", "--invoke", "value", wrapper, NULL};
  char *path = NULL;
  const char *search = getenv("PATH");
  if (asprintf(&path, "PATH=%s", search ? search : "") < 0) return "prepare";
  pid_t child = fork();
  if (!child) {
    char *env[] = {path, NULL};
    struct rlimit limit = {4097, 4097};
    for (int i = 0; i < 3; i++) if (dup2(files[i], i) < 0) _exit(127);
    if (setrlimit(RLIMIT_FSIZE, &limit)) _exit(127);
    execvpe(argv[0], argv, env);
    _exit(127);
  }
  free(path);
  if (child < 0) return "start";
  struct pollfd watch = {.fd = syscall(SYS_pidfd_open, child, 0), .events = POLLIN};
  int ready = watch.fd < 0 ? -1 : poll(&watch, 1, 3000);
  if (ready <= 0) kill(child, SIGKILL);
  if (watch.fd >= 0) close(watch.fd);
  int status;
  while (waitpid(child, &status, 0) < 0) if (errno != EINTR) return "start";
  if (!ready) return "timeout";
  if (ready < 0 || (WIFEXITED(status) && WEXITSTATUS(status) == 127)) return "start";
  if ((WIFSIGNALED(status) && WTERMSIG(status) == SIGXFSZ) ||
      lseek(files[1], 0, SEEK_END) > 4096 || lseek(files[2], 0, SEEK_END) > 4096) return "overflow";
  bool ok = WIFEXITED(status) && !WEXITSTATUS(status);
  ssize_t n = pread(files[ok ? 1 : 2], output, 4096, 0);
  if (n < 0) return "prepare";
  *length = n;
  return ok ? "ok" : "fail";
}

// Stage all input and output in anonymous files for this invocation only.
static const char *run_scalar(const char *tools, const char *kind, const unsigned char *bytes,
                              size_t size, unsigned char *output, size_t *length) {
  char *wrapper;
  if (asprintf(&wrapper, "%s/scalar-%s.wat", tools, kind) < 0) return "prepare";
  int files[3] = {-1, -1, -1};
  const char *status = "prepare";
  for (int i = 0; i < 3; i++) {
    files[i] = memfd_create("dx-scalar", MFD_CLOEXEC);
    if (files[i] < 0) goto done;
  }
  if (write(files[0], bytes, size) == (ssize_t)size)
    status = invoke_scalar(wrapper, files, output, length);
done:
  for (int i = 0; i < 3; i++) if (files[i] >= 0) close(files[i]);
  free(wrapper);
  return status;
}

// The identity set lasts for one public build, including nested computations.
static bool scalar_exchange(struct worker w, const char *tools, struct evaluations *batch,
                            const char *header, ssize_t n) {
  if (batch->count == 128) return false;
  char *id = batch->ids[batch->count], snapshot[65], kind[5], check[180];
  size_t size;
  if (sscanf(header, "DXSCALAR2 %64[0-9a-f] %64[0-9a-f] %4[a-z0-9] %10zu",
      id, snapshot, kind, &size) != 4 || strlen(id) != 64 || strlen(snapshot) != 64 ||
      (strcmp(kind, "i32") && strcmp(kind, "i64") && strcmp(kind, "bool") && strcmp(kind, "text")) ||
      size < 8 || size > 1048576 ||
      snprintf(check, sizeof check, "DXSCALAR2 %s %s %s %zu\n", id, snapshot, kind, size) != n ||
      memcmp(check, header, n)) return false;
  if (!batch->count) memcpy(batch->snapshot, snapshot, sizeof snapshot);
  if (strcmp(batch->snapshot, snapshot)) return false;
  for (size_t i = 0; i < batch->count; i++) if (!strcmp(batch->ids[i], id)) return false;
  batch->count++;
  unsigned char *bytes = malloc(size);
  if (!bytes || fread(bytes, 1, size, w.receive) != size || memcmp(bytes, "\0asm\1\0\0\0", 8)) {
    free(bytes);
    return false;
  }
  unsigned char output[4096];
  size_t length = 0;
  const char *status = run_scalar(tools, kind, bytes, size, output, &length);
  free(bytes);
  if (fprintf(w.send, "DXRESULT2 %s %s %s ", id, snapshot, status) < 0) return false;
  if (!length && putc('-', w.send) == EOF) return false;
  for (size_t i = 0; i < length; i++) if (fprintf(w.send, "%02x", (unsigned)output[i]) < 0) return false;
  return putc('\n', w.send) != EOF && !fflush(w.send);
}
