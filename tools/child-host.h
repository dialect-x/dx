// A guest may interleave operations on scoped interactive children.
// Keep each child's address stable until its watchdog has joined.
#include <pthread.h>
#include <sys/prctl.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#include <time.h>

enum { CHILD_SCOPES = 16, CHILD_CHUNK = 16384, CHILD_IDLE = 512, CHILD_OUT, CHILD_ERR };

struct child_frame {
  struct child_frame *next;
  int stream;
  uint32_t size;
  char bytes[];
};

struct child_session {
  int32_t id, remaining, failure, status;
  pid_t pid;
  int input, output[2], ready, cancel[2], turn;
  int64_t deadline;
  pthread_t watcher;
  bool watching;
  struct child_frame *head, *tail;
};

static struct child_session children[CHILD_SCOPES];

// ID zero finds an unused slot while positive IDs identify live scopes.
static struct child_session *child_find(int32_t id) {
  for (int i = 0; i < CHILD_SCOPES; ++i)
    if (children[i].id == id) return &children[i];
  return NULL;
}

static int64_t child_now(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return (int64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000;
}

// A callback may compute indefinitely without making another host call.
// Keep the PID reserved until the watcher has stopped.
static void *child_watch(void *data) {
  struct child_session *child = data;
  struct pollfd stop = {child->cancel[0], POLLIN, 0};
  for (;;) {
    int64_t left = child->deadline - child_now();
    if (left <= 0) break;
    int n = poll(&stop, 1, left);
    if (n > 0) return NULL;
    if (n < 0 && errno != EINTR) break;
  }
  kill(child->pid, SIGKILL);
  return NULL;
}

static void child_close(int *fd) {
  if (*fd >= 0) close(*fd);
  *fd = -1;
}

static void child_reap(struct child_session *child, bool aborting) {
  if (!child->pid) return;
  if (child->watching) {
    child_close(&child->cancel[1]);
    pthread_join(child->watcher, NULL);
    child->watching = false;
  }
  if (aborting) kill(child->pid, SIGKILL);
  int status;
  while (waitpid(child->pid, &status, 0) < 0) {
    if (errno == EINTR) continue;
    child->failure = -256 - errno;
    child->pid = 0;
    return;
  }
  child->status = WIFEXITED(status) ? WEXITSTATUS(status) : 256 + WTERMSIG(status);
  child->pid = 0;
}

static void child_release(struct child_session *child) {
  if (!child->id) return;
  child_reap(child, true);
  child_close(&child->input);
  child_close(&child->ready);
  for (int i = 0; i < 2; ++i) {
    child_close(&child->cancel[i]);
    child_close(&child->output[i]);
  }
  while (child->head) {
    struct child_frame *next = child->head->next;
    free(child->head);
    child->head = next;
  }
  child->tail = NULL;
  child->id = 0;
}

static void child_release_all(void) {
  for (int i = 0; i < CHILD_SCOPES; ++i) child_release(&children[i]);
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
  if (limit < 0 || timeout <= 0) return -2;
  struct child_session *child = child_find(0);
  if (!child || generation == INT32_MAX) return -3;
  if (!generation && atexit(child_release_all)) return -256 - ENOMEM;
  *child = (struct child_session){
    .id = ++generation, .remaining = limit, .deadline = child_now() + timeout,
    .ready = -1, .input = -1, .output = {-1, -1}, .cancel = {-1, -1}
  };
  int pipes[4][2] = {{-1,-1}, {-1,-1}, {-1,-1}, {-1,-1}};
  int error = child_pair(child->cancel, false);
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
    else child->pid = pid;
  }
  for (int i = 0; i < 4; ++i) child_close(&pipes[i][1]);
  child->input = pipes[0][0];
  child->output[0] = pipes[1][0];
  child->output[1] = pipes[2][0];
  if (!error) {
    child->ready = syscall(SYS_pidfd_open, child->pid, 0);
    if (child->ready < 0) error = errno;
  }
  if (!error) {
    error = pthread_create(&child->watcher, NULL, child_watch, child);
    child->watching = !error;
  }
  if (!error) {
    ssize_t n;
    do n = read(pipes[3][0], &error, sizeof error); while (n < 0 && errno == EINTR);
    if (n < 0) error = errno;
  }
  child_close(&pipes[3][0]);
  if (error) {
    child_release(child);
    return -256 - error;
  }
  return child->id;
}

static int32_t child_fail(struct child_session *child, int32_t code) {
  child_reap(child, true);
  return child->failure = code;
}

static int32_t child_deliver(struct child_session *child, char *buffer) {
  struct child_frame *frame = child->head;
  child->head = frame->next;
  if (!child->head) child->tail = NULL;
  memcpy(buffer, &frame->size, 4);
  memcpy(buffer + 4, frame->bytes, frame->size);
  int stream = frame->stream;
  free(frame);
  return stream;
}

// Drain both streams during writes so a child can write a full reply before reading.
// Each accepted byte counts once against the combined lifetime budget.
static int32_t child_transfer(struct child_session *child, char *buffer,
                              int32_t length, int32_t wait_ms) {
  bool writing = length >= 0;
  if (writing && child->input < 0) return -2;
  int64_t until = writing ? child->deadline : child_now() + wait_ms;
  if (until > child->deadline) until = child->deadline;
  for (;;) {
    if (!writing && child->head) return child_deliver(child, buffer);
    if (!child->pid) return writing ? -2 : child->status;
    int64_t now = child_now();
    if (now >= child->deadline) return child_fail(child, -5);
    if (writing && !length) return 0;
    bool drained = child->output[0] < 0 && child->output[1] < 0;
    struct pollfd fds[] = {
      {child->output[0], POLLIN, 0}, {child->output[1], POLLIN, 0},
      {writing ? child->input : -1, POLLOUT, 0},
      {drained && !writing ? child->ready : -1, POLLIN, 0}
    };
    int n = poll(fds, 4, until > now ? until - now : 0);
    if (n < 0 && errno == EINTR) continue;
    if (n < 0) return child_fail(child, -256 - errno);
    if (child_now() >= child->deadline) return child_fail(child, -5);
    if (!n) return CHILD_IDLE;
    if (fds[3].revents) {
      child_reap(child, false);
      return child->failure ? child->failure : child->status;
    }
    for (int j = 0; j < 2; ++j) {
      int i = (child->turn + j) % 2;
      if (!fds[i].revents) continue;
      char bytes[CHILD_CHUNK];
      ssize_t size = read(fds[i].fd, bytes, sizeof bytes);
      if (size < 0 && errno == EINTR) continue;
      if (size < 0) return child_fail(child, -256 - errno);
      if (!size) {
        child_close(&child->output[i]);
        continue;
      }
      if (size > child->remaining) return child_fail(child, -4);
      child->remaining -= size;
      struct child_frame *frame = malloc(sizeof *frame + size);
      if (!frame) return child_fail(child, -256 - ENOMEM);
      frame->next = NULL;
      frame->stream = CHILD_OUT + i;
      frame->size = size;
      memcpy(frame->bytes, bytes, size);
      if (child->tail) child->tail->next = frame;
      else child->head = frame;
      child->tail = frame;
      child->turn = 1 - i;
      break;
    }
    if (fds[2].revents) {
      ssize_t count = send(child->input, buffer, length, MSG_DONTWAIT | MSG_NOSIGNAL);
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
  struct child_session *child = child_find(id);
  if (!id || !child) return -2;
  if (op == 5) {
    child_release(child);
    return 0;
  }
  if (child->failure) return child->failure;
  if (child->pid && child_now() >= child->deadline) return child_fail(child, -5);
  if (op == 1 || op == 6) {
    if (a < 0) return -2;
    char *buffer = process_buffer(caller, op == 1 ? a : CHILD_CHUNK + 4);
    if (!buffer) return -2;
    return op == 1 ? child_transfer(child, buffer, a, 0) : child_transfer(child, buffer, -1, a);
  }
  if (op == 2) {
    child_close(&child->input);
    return 0;
  }
  if ((op == 3 || op == 4) && child->pid)
    return kill(child->pid, op == 3 ? SIGINT : SIGTERM) ? -256 - errno : 0;
  return -2;
}

static wasm_trap_t *child_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, size_t nresults) {
  results[0].kind = WASMTIME_I32;
  results[0].of.i32 = child_request(caller, data, args[0].of.i32, args[1].of.i32,
                                   args[2].of.i32, args[3].of.i32);
  return NULL;
}
