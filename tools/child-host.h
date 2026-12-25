// Linux command hosts execute one guest with one scoped interactive child at a time.
#include <pthread.h>
#include <sys/prctl.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#include <time.h>

enum { CHILD_CHUNK = 16384, CHILD_IDLE = 512, CHILD_OUT, CHILD_ERR };

struct child_frame {
  struct child_frame *next;
  int stream;
  uint32_t size;
  char bytes[];
};

static struct {
  int32_t id, remaining, failure, status;
  pid_t pid;
  int input, output[2], ready, cancel[2], turn;
  int64_t deadline;
  pthread_t watcher;
  bool watching;
  struct child_frame *head, *tail;
} session;

static int64_t child_now(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return (int64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000;
}

// A callback may compute indefinitely without making another host call.
// Keep the PID reserved until the watcher has stopped.
static void *child_watch(void *unused) {
  struct pollfd stop = {session.cancel[0], POLLIN, 0};
  for (;;) {
    int64_t left = session.deadline - child_now();
    if (left <= 0) break;
    int n = poll(&stop, 1, left);
    if (n > 0) return NULL;
    if (n < 0 && errno != EINTR) break;
  }
  kill(session.pid, SIGKILL);
  return NULL;
}

static void child_close(int *fd) {
  if (*fd >= 0) close(*fd);
  *fd = -1;
}

static void child_reap(bool aborting) {
  if (!session.pid) return;
  if (session.watching) {
    child_close(&session.cancel[1]);
    pthread_join(session.watcher, NULL);
    session.watching = false;
  }
  if (aborting) kill(session.pid, SIGKILL);
  int status;
  while (waitpid(session.pid, &status, 0) < 0) {
    if (errno == EINTR) continue;
    session.failure = -256 - errno;
    session.pid = 0;
    return;
  }
  session.status = WIFEXITED(status) ? WEXITSTATUS(status) : 256 + WTERMSIG(status);
  session.pid = 0;
}

static void child_release(void) {
  if (!session.id) return;
  child_reap(true);
  child_close(&session.input);
  child_close(&session.ready);
  for (int i = 0; i < 2; ++i) {
    child_close(&session.cancel[i]);
    child_close(&session.output[i]);
  }
  while (session.head) {
    struct child_frame *next = session.head->next;
    free(session.head);
    session.head = next;
  }
  session.tail = NULL;
  session.id = 0;
}

// Keep all staging descriptors above stderr even when the host has closed stdin.
static int child_pair(int pair[2], bool socket) {
  if (socket ? socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, pair)
             : pipe2(pair, O_CLOEXEC)) return errno;
  for (int i = 0; i < 2; ++i) {
    if (pair[i] >= 3) continue;
    int fd = fcntl(pair[i], F_DUPFD_CLOEXEC, 3);
    if (fd < 0) return errno;
    close(pair[i]);
    pair[i] = fd;
  }
  return 0;
}

static int32_t child_start(char **argv, char **env, int32_t limit, int32_t timeout) {
  static int32_t generation;
  if (session.id || limit < 0 || timeout <= 0) return -2;
  if (generation == INT32_MAX) return -3;
  if (!generation && atexit(child_release)) return -256 - ENOMEM;
  session.id = ++generation;
  session.remaining = limit;
  session.deadline = child_now() + timeout;
  session.failure = session.turn = 0;
  session.ready = session.input = -1;
  session.output[0] = session.output[1] = -1;
  session.cancel[0] = session.cancel[1] = -1;
  int pipes[4][2] = {{-1,-1}, {-1,-1}, {-1,-1}, {-1,-1}};
  int error = child_pair(session.cancel, false);
  for (int i = 0; !error && i < 4; ++i) error = child_pair(pipes[i], i == 0);
  if (!error) {
    struct sigaction reset = {.sa_handler = SIG_DFL};
    sigemptyset(&reset.sa_mask);
    pid_t parent = getpid();
    pid_t pid = fork();
    if (!pid) {
      // Use only direct system calls and async-signal-safe operations before exec.
      // Recheck parentage to cover death between fork and prctl.
      if (prctl(PR_SET_PDEATHSIG, SIGKILL) == 0 && getppid() == parent &&
          sigaction(SIGINT, &reset, NULL) == 0 && sigaction(SIGTERM, &reset, NULL) == 0 &&
          sigprocmask(SIG_SETMASK, &reset.sa_mask, NULL) == 0 &&
          dup2(pipes[0][1], 0) >= 0 && dup2(pipes[1][1], 1) >= 0 &&
          dup2(pipes[2][1], 2) >= 0 &&
          syscall(SYS_close_range, 3, ~0u, CLOSE_RANGE_CLOEXEC) == 0) {
        execve(argv[0], argv, env);
      }
      int failure = errno ? errno : ECHILD;
      while (write(pipes[3][1], &failure, sizeof failure) < 0 && errno == EINTR) {}
      _exit(127);
    }
    if (pid < 0) error = errno;
    else session.pid = pid;
  }
  for (int i = 0; i < 4; ++i) child_close(&pipes[i][1]);
  session.input = pipes[0][0];
  session.output[0] = pipes[1][0];
  session.output[1] = pipes[2][0];
  if (!error) {
    session.ready = syscall(SYS_pidfd_open, session.pid, 0);
    if (session.ready < 0) error = errno;
  }
  if (!error) {
    error = pthread_create(&session.watcher, NULL, child_watch, NULL);
    session.watching = !error;
  }
  if (!error) {
    ssize_t n;
    do n = read(pipes[3][0], &error, sizeof error); while (n < 0 && errno == EINTR);
    if (n < 0) error = errno;
  }
  child_close(&pipes[3][0]);
  if (error) {
    child_release();
    return -256 - error;
  }
  return session.id;
}

static int32_t child_fail(int32_t code) {
  child_reap(true);
  return session.failure = code;
}

static int32_t child_deliver(char *buffer) {
  struct child_frame *frame = session.head;
  session.head = frame->next;
  if (!session.head) session.tail = NULL;
  memcpy(buffer, &frame->size, 4);
  memcpy(buffer + 4, frame->bytes, frame->size);
  int stream = frame->stream;
  free(frame);
  return stream;
}

// Drain both streams during writes so a child can write a full reply before reading.
// Each accepted byte counts once against the combined lifetime budget.
static int32_t child_transfer(char *buffer, int32_t length, int32_t wait_ms) {
  bool writing = length >= 0;
  if (writing && session.input < 0) return -2;
  int64_t until = writing ? session.deadline : child_now() + wait_ms;
  if (until > session.deadline) until = session.deadline;
  for (;;) {
    if (!writing && session.head) return child_deliver(buffer);
    if (!session.pid) return writing ? -2 : session.status;
    int64_t now = child_now();
    if (now >= session.deadline) return child_fail(-5);
    if (writing && !length) return 0;
    bool drained = session.output[0] < 0 && session.output[1] < 0;
    struct pollfd fds[] = {
      {session.output[0], POLLIN, 0}, {session.output[1], POLLIN, 0},
      {writing ? session.input : -1, POLLOUT, 0},
      {drained && !writing ? session.ready : -1, POLLIN, 0}
    };
    int n = poll(fds, 4, until > now ? until - now : 0);
    if (n < 0 && errno == EINTR) continue;
    if (n < 0) return child_fail(-256 - errno);
    if (child_now() >= session.deadline) return child_fail(-5);
    if (!n) return CHILD_IDLE;
    if (fds[3].revents) {
      child_reap(false);
      return session.failure ? session.failure : session.status;
    }
    for (int j = 0; j < 2; ++j) {
      int i = (session.turn + j) % 2;
      if (!fds[i].revents) continue;
      char bytes[CHILD_CHUNK];
      ssize_t size = read(fds[i].fd, bytes, sizeof bytes);
      if (size < 0 && errno == EINTR) continue;
      if (size < 0) return child_fail(-256 - errno);
      if (!size) {
        child_close(&session.output[i]);
        continue;
      }
      if (size > session.remaining) return child_fail(-4);
      session.remaining -= size;
      struct child_frame *frame = malloc(sizeof *frame + size);
      if (!frame) return child_fail(-256 - ENOMEM);
      frame->next = NULL;
      frame->stream = CHILD_OUT + i;
      frame->size = size;
      memcpy(frame->bytes, bytes, size);
      if (session.tail) session.tail->next = frame;
      else session.head = frame;
      session.tail = frame;
      session.turn = 1 - i;
      break;
    }
    if (fds[2].revents) {
      ssize_t count = send(session.input, buffer, length, MSG_DONTWAIT | MSG_NOSIGNAL);
      if (count < 0 && (errno == EAGAIN || errno == EINTR)) continue;
      if (count < 0) return -256 - errno;
      buffer += count;
      length -= count;
    }
  }
}

static int32_t child_request(wasmtime_caller_t *caller, struct process_grants *grants,
                             int32_t op, int32_t id, int32_t a, int32_t b) {
  if (!op) {
    char *argv[4097];
    int32_t failure = process_args(process_buffer(caller, (uint32_t)id), id, argv, grants);
    return failure ? failure : child_start(argv, grants->env, a, b);
  }
  if (!id || id != session.id) return -2;
  if (op == 5) {
    child_release();
    return 0;
  }
  if (session.failure) return session.failure;
  if (session.pid && child_now() >= session.deadline) return child_fail(-5);
  if (op == 1 || op == 6) {
    if (a < 0) return -2;
    char *buffer = process_buffer(caller, op == 1 ? a : CHILD_CHUNK + 4);
    if (!buffer) return -2;
    return op == 1 ? child_transfer(buffer, a, 0) : child_transfer(buffer, -1, a);
  }
  if (op == 2) {
    child_close(&session.input);
    return 0;
  }
  if ((op == 3 || op == 4) && session.pid)
    return kill(session.pid, op == 3 ? SIGINT : SIGTERM) ? -256 - errno : 0;
  return -2;
}

static wasm_trap_t *child_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, size_t nresults) {
  results[0].kind = WASMTIME_I32;
  results[0].of.i32 = child_request(caller, data, args[0].of.i32, args[1].of.i32,
                                   args[2].of.i32, args[3].of.i32);
  return NULL;
}
