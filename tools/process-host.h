// Runs explicitly granted programs with inherited or captured streams.
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <pthread.h>
#include <stdatomic.h>
#include <signal.h>
#include <spawn.h>
#include <time.h>
#include <unistd.h>
#include <string.h>
#include <sys/wait.h>
#ifdef __APPLE__
#include <sys/event.h>
#else
#include <sys/syscall.h>
#endif
#include <sys/resource.h>
#include <sys/mman.h>
#ifndef DX_INSTALLED_HOST
#include "run-paths.h"
#endif

static int64_t process_deadline(struct timespec start, int32_t timeout) {
  return (int64_t)start.tv_sec * 1000000000 + start.tv_nsec + (int64_t)timeout * 1000000;
}

// Round the remaining budget up so a fractional millisecond still allows a poll.
static int process_remaining(int64_t deadline) {
  struct timespec now;
  if (clock_gettime(CLOCK_MONOTONIC, &now) < 0) return -256 - errno;
  int64_t left = deadline - ((int64_t)now.tv_sec * 1000000000 + now.tv_nsec);
  return left <= 0 ? -5 : (int)((left + 999999) / 1000000);
}

// Only the reader thread touches the output buffer until the scope has joined it.
// Each enclosing reader can fail independently when stderr aliases its output.
struct output_scope {
  struct output_scope *outer;
  pthread_t thread;
  atomic_int failure;
  atomic_bool closing;
  int input;
  int32_t limit, used;
  char bytes[];
};

static int32_t capture_failure(const struct output_scope *scope) {
  for (; scope; scope = scope->outer) {
    int32_t failure = atomic_load(&scope->failure);
    if (failure) return failure;
  }
  return 0;
}

// Keep waiting interruptibly while a scope can exhaust its budget on another descriptor.
static int process_wait_ms(int64_t deadline, const struct output_scope *scope) {
  int32_t failure = capture_failure(scope);
  if (failure) return failure;
  int ms = deadline ? process_remaining(deadline) : -1;
  return scope && (!deadline || ms > 8) ? 8 : ms;
}

// Private groups require a waitable leader until the last use of the group number.
static int32_t process_group_check(void) {
  struct sigaction action;
  if (sigaction(SIGCHLD, NULL, &action) < 0) return -256 - errno;
  return action.sa_handler == SIG_IGN || (action.sa_flags & SA_NOCLDWAIT) ? -256 - ECHILD : 0;
}

// A descendant can retain either end of an intermediate pipe after its own leader exits.
// Observe every group while draining or waiting, even if the first stage is still blocked.
struct capture_watch {
  const struct output_scope *scope;
  const pid_t *leaders;
  uint32_t count, finished;
};

static int32_t process_exited(pid_t child) {
  siginfo_t state = {0};
  if (waitid(P_PID, (id_t)child, &state, WEXITED | WNOHANG | WNOWAIT) < 0)
    return errno == EINTR ? 0 : -256 - errno;
  // macOS also reports a stopped child here, although WSTOPPED is absent.
  return state.si_pid == child && state.si_code != CLD_STOPPED && state.si_code != CLD_CONTINUED;
}

static int32_t capture_progress(struct capture_watch *watch, pid_t waiting) {
  int32_t ready = 0;
  for (uint32_t i = 0; i < watch->count; i++) {
    uint32_t bit = UINT32_C(1) << i;
    pid_t child = watch->leaders[i];
    if (!(watch->finished & bit)) {
      int32_t exited = process_exited(child);
      if (exited < 0) return exited;
      if (!exited) continue;
      // Keep the leader waitable until all signalling is complete.
      kill(-child, SIGKILL);
      watch->finished |= bit;
    }
    if (child == waiting) ready = 1;
  }
  return ready;
}

// Returns one to keep reading, zero on EOF or a negative error.
// Probe one byte past a full frame to distinguish exact fits from overflow.
static int32_t process_read_chunk(int fd, char *frame, uint32_t limit, uint32_t *used) {
  char extra;
  uint32_t left = limit - *used;
  ssize_t n = left ? read(fd, frame + 4 + *used, left) : read(fd, &extra, 1);
  if (n < 0) return errno == EINTR ? 1 : -256 - errno;
  if (!n) {
    memcpy(frame, used, sizeof *used);
    return 0;
  }
  if (!left) return -4;
  *used += n;
  return 1;
}

// Each captured stream has a length word followed by its reserved payload.
// Read one chunk per ready stream so a busy writer cannot starve the other pipe.
static int32_t drain_output(int out, int err, char *buffer, uint32_t limit, int32_t err_limit,
                            int64_t deadline, struct capture_watch *watch) {
  const struct output_scope *scope = watch->scope;
  struct pollfd pipes[2] = {{out, POLLIN, 0}, {err, POLLIN, 0}};
  char *frames[2] = {buffer, err < 0 ? NULL : buffer + 4 + limit};
  uint32_t limits[2] = {limit, (uint32_t)err_limit}, used[2] = {0, 0};
  int count = err < 0 ? 1 : 2;
  while (count) {
    // An EOF in this pass cannot make a sibling pipe readable.
    bool polling = deadline || scope || count == 2;
    if (polling) {
      int ms = process_wait_ms(deadline, scope);
      if ((deadline || scope) && ms < 0) return ms;
      if (scope) {
        int32_t code = capture_progress(watch, 0);
        if (code < 0) return code;
      }
      int ready = poll(pipes, 2, ms);
      if (!ready || (ready < 0 && errno == EINTR)) continue;
      if (ready < 0) return -256 - errno;
    }
    for (int i = 0; i < 2; ++i) {
      if (pipes[i].fd < 0 || (polling && !pipes[i].revents)) continue;
      int32_t code = process_read_chunk(pipes[i].fd, frames[i], limits[i], &used[i]);
      if (code < 0) return code;
      if (!code) {
        pipes[i].fd = -1;
        --count;
      }
    }
  }
  return 0;
}

// Each frame keeps the actual open file descriptions, including shared offsets.
enum { STREAM_DEPTH = 16 };
struct stream_scope {
  int32_t id;
  int saved[3], flags[3];
  struct output_scope *capture;
};

struct process_grants {
  const char *paths;
  char **env;
  int directory;
  bool writable, terminal;
  struct stream_scope streams[STREAM_DEPTH];
  struct output_scope *capture;
  unsigned depth;
  int32_t stream_generation;
};

// Stage stdin before spawning so a child can fill stdout before reading any input.
static int write_input(int fd, const char *bytes, size_t size) {
  while (size) {
    ssize_t n = write(fd, bytes, size);
    if (n < 0) {
      if (errno == EINTR) continue;
      return errno;
    }
    if (!n) return EIO;
    bytes += n;
    size -= n;
  }
  return 0;
}

#ifdef __APPLE__
#include <sys/stat.h>

// Open a read-only handle and remove the name before writing any input.
// Check both handles after unlinking and close the writer before spawning.
static int stage_input(int *source, const char *bytes, size_t size) {
  const char *dir = getenv("TMPDIR");
  char *name;
  if (asprintf(&name, "%s/dx-stdin.XXXXXXXX", dir && *dir ? dir : P_tmpdir) < 0) return ENOMEM;
  int writer = mkstemp(name);
  int error = writer < 0 ? errno : 0;
  if (!error) {
    *source = open(name, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK);
    if (*source < 0) error = errno;
    if (unlink(name) < 0 && !error) error = errno;
  }
  free(name);
  if (error) {
    if (writer >= 0) close(writer);
    return error;
  }
  struct stat a, b;
  if (fstat(writer, &a) < 0 || fstat(*source, &b) < 0 || fcntl(*source, F_SETFL, 0) < 0) error = errno;
  else if (a.st_dev != b.st_dev || a.st_ino != b.st_ino || a.st_nlink) error = EIO;
  else error = write_input(writer, bytes, size);
  if (close(writer) < 0 && !error) error = errno;
  return error;
}

// Mark both ends even when a pipe reuses an initially closed standard descriptor.
static int process_pipe(int pair[2]) {
  if (pipe(pair) < 0) return errno;
  for (int i = 0; i < 2; ++i)
    if (fcntl(pair[i], F_SETFD, FD_CLOEXEC) < 0) return errno;
  return 0;
}
#else
static int stage_input(int *source, const char *bytes, size_t size) {
  int fd = *source = memfd_create("dx-stdin", MFD_CLOEXEC | MFD_ALLOW_SEALING);
  if (fd < 0) return errno;
  int error = write_input(fd, bytes, size);
  if (error) return error;
  if (fcntl(fd, F_ADD_SEALS, F_SEAL_WRITE | F_SEAL_GROW | F_SEAL_SHRINK | F_SEAL_SEAL) < 0 ||
      lseek(fd, 0, SEEK_SET) < 0) return errno;
  return 0;
}

static int process_pipe(int pair[2]) {
  return pipe2(pair, O_CLOEXEC) < 0 ? errno : 0;
}
#endif

static int redirect_stream(posix_spawn_file_actions_t *actions, int source, int target) {
  if (source < 0) {
#ifdef __APPLE__
    // With close-on-exec by default, inherited streams need an explicit action.
    if (fcntl(target, F_GETFD) == 0) return posix_spawn_file_actions_addinherit_np(actions, target);
#endif
    return 0;
  }
  int error = posix_spawn_file_actions_adddup2(actions, source, target);
  if (!error && source != target) error = posix_spawn_file_actions_addclose(actions, source);
  return error;
}

enum launch_mode { INHERIT_GROUP = 0, PRIVATE_GROUP = 1, PIPELINE_STAGE = 2 };

static int spawn_command(pid_t *child, posix_spawn_file_actions_t *actions,
                         char **argv, char **env, struct timespec *start, unsigned mode) {
  posix_spawnattr_t attr, *attributes = NULL;
  short flags = mode & PRIVATE_GROUP ? POSIX_SPAWN_SETPGROUP : 0;
  if (mode & PIPELINE_STAGE) flags |= POSIX_SPAWN_SETSIGDEF | POSIX_SPAWN_SETSIGMASK;
  int error = 0;
#ifdef __APPLE__
  flags |= POSIX_SPAWN_CLOEXEC_DEFAULT;
#else
  error = posix_spawn_file_actions_addclosefrom_np(actions, 3);
#endif
  if (!error && flags) {
    error = posix_spawnattr_init(&attr);
    if (error) return error;
    attributes = &attr;
    if (mode & PRIVATE_GROUP) error = posix_spawnattr_setpgroup(attributes, 0);
    if (!error && (mode & PIPELINE_STAGE)) {
      // A reader that exits early must break the writer even if the caller ignores SIGPIPE.
      sigset_t signals;
      sigemptyset(&signals);
      sigaddset(&signals, SIGPIPE);
      error = posix_spawnattr_setsigdefault(attributes, &signals);
      if (!error) error = pthread_sigmask(SIG_BLOCK, NULL, &signals);
      if (!error) {
        sigdelset(&signals, SIGPIPE);
        error = posix_spawnattr_setsigmask(attributes, &signals);
      }
    }
    if (!error) error = posix_spawnattr_setflags(attributes, flags);
  }
  if (!error && start && clock_gettime(CLOCK_MONOTONIC, start) < 0) error = errno;
  if (!error) error = posix_spawn(child, argv[0], actions, attributes, argv, env);
  if (attributes) posix_spawnattr_destroy(attributes);
  return error;
}

// The child can have exited between the last read and registration.
static int process_exit_event(pid_t child) {
#ifdef __APPLE__
  int fd = kqueue();
  if (fd < 0) return -1;
  struct kevent event;
  EV_SET(&event, child, EVFILT_PROC, EV_ADD | EV_ONESHOT, NOTE_EXIT, 0, NULL);
  if (kevent(fd, &event, 1, NULL, 0, NULL) == 0) return fd;
  close(fd);
  return -1;
#else
  return syscall(SYS_pidfd_open, child, 0);
#endif
}

// Observe completion without releasing the group leader while another stage can still fail.
static int32_t process_wait_exit(pid_t child, int64_t deadline, struct capture_watch *watch) {
  int32_t failure = 0;
  struct pollfd event = {process_exit_event(child), POLLIN, 0};
  int delay = 1;
  for (;;) {
    int ms = process_wait_ms(deadline, watch->scope);
    if (ms < 0) {
      failure = ms;
      break;
    }
    int32_t exited = watch->scope ? capture_progress(watch, child) : process_exited(child);
    if (exited) {
      if (exited < 0) failure = exited;
      break;
    }
    // Fall back to bounded waits when the host cannot register an exit event.
    if (event.fd < 0 && ms > delay) ms = delay;
    if (delay < 8) delay *= 2;
    int ready = poll(&event, 1, ms);
    if (ready < 0 && errno == EINTR) continue;
    if (ready < 0 || (event.revents & (POLLERR | POLLNVAL))) {
      if (event.fd < 0) {
        failure = -256 - errno;
        break;
      }
      close(event.fd);
      event.fd = -1;
    }
  }
  if (event.fd >= 0) close(event.fd);
  return failure;
}

// Both pipes can close while the child is still running.
static int32_t finish_process(pid_t child, int *status, struct rusage *usage,
                              int64_t deadline, int32_t failure, struct capture_watch *watch) {
  bool grouped = deadline || (watch && watch->scope);
  if (grouped && !failure) {
    failure = process_wait_exit(child, deadline, watch);
    if (failure == -256 - ECHILD) return failure;
  }
  if (failure && grouped) kill(-child, SIGKILL);
  if (failure) kill(child, SIGKILL);
  while ((usage ? wait4(child, status, 0, usage) : waitpid(child, status, 0)) < 0) {
    if (errno != EINTR) return -256 - errno;
  }
  return failure;
}

static int32_t process_status(int status) {
  if (WIFEXITED(status)) return WEXITSTATUS(status);
  if (WIFSIGNALED(status)) return 256 + WTERMSIG(status);
  return -256 - ECHILD;
}

static int32_t launch(char **argv, int32_t limit, int32_t err_limit, const char *input, size_t length,
                      const struct process_grants *grants, char *metrics, int32_t timeout) {
  const struct output_scope *scope = grants->capture;
  if (scope || timeout) {
    int32_t code = process_group_check();
    if (!code) code = capture_failure(scope);
    if (code) return code;
  }
  int error = 0, source = -1;
  if (input) error = stage_input(&source, input, length);
  int output[2] = {-1, -1}, diagnostic[2] = {-1, -1};
  if (!error && limit >= 0) error = process_pipe(output);
  if (!error && err_limit >= 0) error = process_pipe(diagnostic);
  pid_t child;
  struct timespec start;
  posix_spawn_file_actions_t actions;
  if (!error) {
    error = posix_spawn_file_actions_init(&actions);
    if (!error) {
      // The pipe reader may occupy descriptor zero until we install the child's stdin.
      if (limit >= 0) error = posix_spawn_file_actions_addclose(&actions, output[0]);
      if (!error && err_limit >= 0) error = posix_spawn_file_actions_addclose(&actions, diagnostic[0]);
      if (!error) error = redirect_stream(&actions, source, STDIN_FILENO);
      if (!error) error = redirect_stream(&actions, output[1], STDOUT_FILENO);
      if (!error) error = redirect_stream(&actions, diagnostic[1], STDERR_FILENO);
      if (!error) error = spawn_command(&child, &actions, argv, grants->env,
                                       metrics || timeout ? &start : NULL,
                                       (timeout || scope) ? PRIVATE_GROUP : INHERIT_GROUP);
      posix_spawn_file_actions_destroy(&actions);
    }
  }
  if (source >= 0) close(source);
  if (output[1] >= 0) close(output[1]);
  if (diagnostic[1] >= 0) close(diagnostic[1]);
  if (error) {
    if (output[0] >= 0) close(output[0]);
    if (diagnostic[0] >= 0) close(diagnostic[0]);
    return -256 - error;
  }
  struct capture_watch watch = {.scope = scope, .leaders = &child, .count = 1};
  int64_t deadline = timeout ? process_deadline(start, timeout) : 0;
  int32_t failure = 0;
  if (limit >= 0) {
    failure = drain_output(output[0], diagnostic[0], argv[0], limit, err_limit, deadline, &watch);
    if (diagnostic[0] >= 0) close(diagnostic[0]);
    close(output[0]);
  }
  int status;
  struct rusage usage;
  failure = finish_process(child, &status, metrics ? &usage : NULL, deadline, failure, &watch);
  if (failure) return failure;
  if (metrics) {
    struct timespec end;
    if (clock_gettime(CLOCK_MONOTONIC, &end) < 0) return -256 - errno;
    uint64_t elapsed = (uint64_t)(end.tv_sec - start.tv_sec) * UINT64_C(1000000000)
                     + (end.tv_nsec - start.tv_nsec);
#ifdef __APPLE__
    // Darwin reports the child's peak in bytes.
    int64_t peak = usage.ru_maxrss;
#else
    // Linux includes the largest individual peak of descendants this child waited for.
    int64_t peak = usage.ru_maxrss >= 0 && usage.ru_maxrss <= INT64_MAX / 1024
                 ? (int64_t)usage.ru_maxrss * 1024 : -1;
#endif
    // Arbitrary byte limits can leave both counters unaligned.
    memcpy(metrics, &elapsed, 8);
    memcpy(metrics + 8, &peak, 8);
  }
  return process_status(status);
}

static char *command_buffer(wasmtime_caller_t *caller, const char *name, size_t capacity) {
  wasmtime_extern_t item;
  if (!wasmtime_caller_export_get(caller, name, strlen(name), &item)) return NULL;
  wasmtime_context_t *context = wasmtime_caller_context(caller);
  char *buffer = NULL;
  if (item.kind == WASMTIME_EXTERN_MEMORY &&
      capacity <= wasmtime_memory_data_size(context, &item.of.memory)) {
    buffer = (char *)wasmtime_memory_data(context, &item.of.memory);
  }
  wasmtime_extern_delete(&item);
  return buffer;
}

static char *process_buffer(wasmtime_caller_t *caller, size_t capacity) {
  return command_buffer(caller, "dx_process_memory", capacity);
}

static int32_t job_input_ready(void);

// Reading one byte at a time keeps the shared file offset exact even on a pipe.
// The low bit reports a delimiter and the remaining bits count payload bytes.
static int32_t read_record(wasmtime_caller_t *caller, int32_t delimiter, int32_t limit) {
  if (delimiter < 0 || delimiter > 255 || limit < 0) return -2;
  if (limit > 1048576) return -3;
  char *buffer = process_buffer(caller, (size_t)limit);
  if (!buffer) return -2;
  int32_t length = 0;
  for (;;) {
    int32_t pending = job_input_ready();
    if (pending) return pending;
    unsigned char byte;
    ssize_t count = read(STDIN_FILENO, &byte, 1);
    if (count < 0) {
      if (errno == EINTR) continue;
      return -256 - errno;
    }
    if (!count) return 2 * length;
    if (byte == delimiter) return 2 * length + 1;
    if (length == limit) return -4;
    buffer[length++] = (char)byte;
  }
}

static wasm_trap_t *record_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, size_t nresults) {
  results[0].kind = WASMTIME_I32;
  results[0].of.i32 = read_record(caller, args[0].of.i32, args[1].of.i32);
  return NULL;
}

// Return the number of arguments so a pipeline can share one bounded vector.
static int32_t process_vector(char *buffer, uint32_t size, char **argv, size_t room,
                              const struct process_grants *grants) {
  if (!grants->paths[0]) return -1;
  if (size > 1048576) return -3;
  if (!size) return -2;
  if (!buffer || buffer[0] != '/' || buffer[size - 1] != 0) return -2;
  size_t count = 0;
  for (size_t i = 0; i < size; i += strlen(buffer + i) + 1) {
    if (count == room) return -3;
    argv[count++] = buffer + i;
  }
  argv[count] = NULL;
  for (const char *p = grants->paths; *p; p += strlen(p) + 1) {
    if (!strcmp(argv[0], p)) return (int32_t)count;
  }
  return -1;
}

static int32_t process_args(char *buffer, uint32_t size, char **argv,
                            const struct process_grants *grants) {
  int32_t count = process_vector(buffer, size, argv, 4096, grants);
  return count < 0 ? count : 0;
}

#include "pipeline-host.h"
#include "stream-host.h"
#include "terminal-host.h"
#include "job-host.h"

#ifdef __APPLE__
// Scoped child sessions rely on Linux process descriptors and lifetime tracking.
static wasm_trap_t *child_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, size_t nresults) {
  results[0].kind = WASMTIME_I32;
  results[0].of.i32 = -256 - ENOTSUP;
  return NULL;
}
#else
#include "child-host.h"
#endif

static int32_t run_process(wasmtime_caller_t *caller, uint32_t size, int32_t limit,
                           int32_t length, int32_t err_limit, const struct process_grants *grants,
                           bool measured, int32_t timeout) {
  if (!grants->paths[0]) return -1;
  if (size > 1048576 || length > INT32_MAX - (int32_t)size) return -3;
  if (!size || limit < -1 || limit > INT32_MAX - 4) return -2;
  size_t capacity = limit < 0 ? 0 : (size_t)limit + 4;
  if (err_limit >= 0) capacity += (size_t)err_limit + 4;
  if (capacity > INT32_MAX) return -2;
  size_t frames = capacity;
  if (measured) capacity += 16;
  size_t request = size + (size_t)(length < 0 ? 0 : length);
  char *buffer = process_buffer(caller, capacity > request ? capacity : request);
  char *argv[4097];
  int32_t failure = process_args(buffer, size, argv, grants);
  if (failure) return failure;
  return launch(argv, limit, err_limit, length < 0 ? NULL : buffer + size, length < 0 ? 0 : length,
                grants, measured ? buffer + frames : NULL, timeout);
}

static wasm_trap_t *process_request(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, bool measured) {
  results[0].kind = WASMTIME_I32;
  int32_t limit = args[1].of.i32, length = nargs >= 3 ? args[2].of.i32 : -1;
  int32_t err_limit = nargs >= 4 ? args[3].of.i32 : -1;
  int32_t timeout = nargs == 5 ? args[4].of.i32 : 0;
  if ((nargs >= 3 && (length < 0 || limit < 0)) || (nargs >= 4 && err_limit < 0) ||
      (nargs == 5 && timeout <= 0))
    results[0].of.i32 = -2;
  else
    results[0].of.i32 = run_process(caller, (uint32_t)args[0].of.i32, limit, length, err_limit,
                                    data, measured, timeout);
  return NULL;
}

static wasm_trap_t *process_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, size_t nresults) {
  return process_request(data, caller, args, nargs, results, false);
}

static wasm_trap_t *measure_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, size_t nresults) {
  return process_request(data, caller, args, nargs, results, true);
}

static wasm_functype_t *process_signature(size_t count) {
  wasm_valtype_vec_t inputs, outputs;
  wasm_valtype_vec_new_uninitialized(&inputs, count);
  for (size_t i = 0; i < count; ++i) inputs.data[i] = wasm_valtype_new_i32();
  wasm_valtype_vec_new_uninitialized(&outputs, 1);
  outputs.data[0] = wasm_valtype_new_i32();
  return wasm_functype_new(&inputs, &outputs);
}

static void link_process(wasmtime_linker_t *linker, struct process_grants *grants) {
  wasm_functype_t *type = process_signature(2);
  check(wasmtime_linker_define_func(linker, "dx_process_v1", 13, "read-record", 11,
    type, record_callback, grants, NULL), NULL);
  check(wasmtime_linker_define_func(linker, "dx_process_v1", 13, "streams", 7,
    type, stream_callback, grants, NULL), NULL);
  check(wasmtime_linker_define_func(linker, "dx_process_v1", 13, "capture-output", 14,
    type, capture_output_callback, grants, NULL), NULL);
  check(wasmtime_linker_define_func(linker, "dx_process_v1", 13, "pipeline", 8,
    type, pipeline_callback, grants, NULL), NULL);
  check(wasmtime_linker_define_func(linker, "dx_process_v1", 13, "pipeline-stages", 15,
    type, stage_callback, grants, NULL), NULL);
  check(wasmtime_linker_define_func(linker, "dx_process_v1", 13, "run", 3,
    type, process_callback, grants, NULL), NULL);
  wasm_functype_delete(type);
  type = process_signature(3);
  check(wasmtime_linker_define_func(linker, "dx_process_v1", 13, "capture-stages", 14,
    type, capture_stage_callback, grants, NULL), NULL);
  check(wasmtime_linker_define_func(linker, "dx_process_v1", 13, "terminal", 8,
    type, terminal_callback, grants, NULL), NULL);
  check(wasmtime_linker_define_func(linker, "dx_process_v1", 13, "capture", 7,
    type, process_callback, grants, NULL), NULL);
  wasm_functype_delete(type);
  type = process_signature(4);
  check(wasmtime_linker_define_func(linker, "dx_process_v1", 13, "pipeline-with-timeout", 21,
    type, timed_pipeline_callback, grants, NULL), NULL);
  check(wasmtime_linker_define_func(linker, "dx_process_v1", 13, "capture-streams", 15,
    type, process_callback, grants, NULL), NULL);
  check(wasmtime_linker_define_func(linker, "dx_process_v1", 13, "measure-streams", 15,
    type, measure_callback, grants, NULL), NULL);
  check(wasmtime_linker_define_func(linker, "dx_process_v1", 13, "child", 5,
    type, child_callback, grants, NULL), NULL);
  wasm_functype_delete(type);
  type = process_signature(5);
  check(wasmtime_linker_define_func(linker, "dx_process_v1", 13, "job", 3,
    type, job_callback, grants, NULL), NULL);
  check(wasmtime_linker_define_func(linker, "dx_process_v1", 13, "capture-with-timeout", 20,
    type, process_callback, grants, NULL), NULL);
  wasm_functype_delete(type);
}
