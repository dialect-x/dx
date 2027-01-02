// Holds each stage until the full group is ready and any terminal handoff has succeeded.
#include <pthread.h>
#include <stdatomic.h>
#ifndef __APPLE__
#include <sys/prctl.h>
#endif

struct job_gate {
  pid_t group;
#ifndef __APPLE__
  int release[2];
#endif
};

static const int job_signals[] = {SIGINT, SIGQUIT, SIGTSTP, SIGTTIN, SIGTTOU,
                                  SIGCHLD, SIGCONT, SIGPIPE, SIGHUP, SIGTERM};

static void job_reap(pid_t pid) {
  while (waitpid(pid, NULL, 0) < 0 && errno == EINTR) {}
}

#ifdef __APPLE__
// Darwin can stop the new image before its first user instruction.
static int job_spawn(void *context, pid_t *child, char **argv, char **env,
    int directory, const int *streams) {
  struct job_gate *gate = context;
  posix_spawnattr_t attributes;
  int error = posix_spawnattr_init(&attributes);
  if (error) return error;
  sigset_t reset, empty;
  sigemptyset(&empty);
  sigemptyset(&reset);
  for (size_t i = 0; i < sizeof job_signals / sizeof *job_signals; i++)
    sigaddset(&reset, job_signals[i]);
  error = posix_spawnattr_setpgroup(&attributes, gate->group);
  if (!error) error = posix_spawnattr_setsigdefault(&attributes, &reset);
  if (!error) error = posix_spawnattr_setsigmask(&attributes, &empty);
  if (!error) error = posix_spawnattr_setflags(&attributes, POSIX_SPAWN_CLOEXEC_DEFAULT |
    POSIX_SPAWN_START_SUSPENDED | POSIX_SPAWN_SETPGROUP | POSIX_SPAWN_SETSIGDEF | POSIX_SPAWN_SETSIGMASK);
  if (!error) error = pipeline_spawn(&attributes, child, argv, env, directory, streams, false);
  posix_spawnattr_destroy(&attributes);
  if (!error && !gate->group) gate->group = *child;
  return error;
}

static int job_gate_open(struct job_gate *gate) { (void)gate; return 0; }
static int job_gate_go(struct job_gate *gate, unsigned count) {
  (void)count;
  return kill(-gate->group, SIGCONT) ? errno : 0;
}
static void job_gate_close(struct job_gate *gate) { (void)gate; }
#else
static int job_pipe(int pair[2]) {
  int error = process_pipe(pair);
  if (error) return error;
  error = pipeline_descriptor(&pair[0]);
  if (!error) error = pipeline_descriptor(&pair[1]);
  if (error) { close(pair[0]); close(pair[1]); }
  return error;
}

static int job_gate_open(struct job_gate *gate) { return job_pipe(gate->release); }

static void job_gate_close(struct job_gate *gate) {
  close(gate->release[0]);
  close(gate->release[1]);
}

// A single atomic write grants one byte per waiting child.
// The parent holds a reader until after this write so an early child exit cannot cause SIGPIPE.
static int job_gate_go(struct job_gate *gate, unsigned count) {
  char tokens[PIPELINE_LIMIT] = {0};
  ssize_t n;
  do n = write(gate->release[1], tokens, count); while (n < 0 && errno == EINTR);
  return n == (ssize_t)count ? 0 : n < 0 ? errno : EIO;
}

// Only async-signal-safe operations and direct system calls are used between fork and exec.
static int job_prepare(struct job_gate *gate, pid_t parent, int directory, const int *streams) {
  struct sigaction action = {.sa_handler = SIG_DFL};
  sigemptyset(&action.sa_mask);
  if (prctl(PR_SET_PDEATHSIG, SIGKILL) < 0) return errno;
  if (getppid() != parent) return ECHILD;
  if (setpgid(0, gate->group)) return errno;
  for (size_t i = 0; i < sizeof job_signals / sizeof *job_signals; i++)
    if (sigaction(job_signals[i], &action, NULL)) return errno;
  if (sigprocmask(SIG_SETMASK, &action.sa_mask, NULL)) return errno;
  if (directory >= 0 && fchdir(directory)) return errno;
  for (int i = 0; i < 3; i++)
    if (streams[i] >= 0 && dup2(streams[i], i) < 0) return errno;
  if (syscall(SYS_close_range, 3, ~0u, CLOSE_RANGE_CLOEXEC)) return errno;
  return 0;
}

static int job_spawn(void *context, pid_t *child, char **argv, char **env,
    int directory, const int *streams) {
  struct job_gate *gate = context;
  struct stat file;
  if (stat(argv[0], &file) || access(argv[0], X_OK)) return errno;
  if (!S_ISREG(file.st_mode)) return EACCES;
  int ack[2];
  int error = job_pipe(ack);
  if (error) return error;
  pid_t parent = getpid();
  pid_t pid = fork();
  if (!pid) {
    close(ack[0]);
    close(gate->release[1]);
    int status = job_prepare(gate, parent, directory, streams);
    ssize_t n;
    do n = write(ack[1], &status, sizeof status); while (n < 0 && errno == EINTR);
    close(ack[1]);
    if (status || n != sizeof status) _exit(126);
    char token;
    do n = read(gate->release[0], &token, 1); while (n < 0 && errno == EINTR);
    if (n != 1) _exit(126);
    execve(argv[0], argv, env);
    _exit(errno == ENOENT ? 127 : 126);
  }
  if (pid < 0) error = errno;
  close(ack[1]);
  if (pid > 0) {
    struct pollfd ready = {.fd = ack[0], .events = POLLIN};
    int active;
    do active = poll(&ready, 1, 5000); while (active < 0 && errno == EINTR);
    if (active < 0) error = errno;
    else if (!active) error = ETIMEDOUT;
    else {
      ssize_t n;
      do n = read(ack[0], &error, sizeof error); while (n < 0 && errno == EINTR);
      if (n != sizeof error) error = n < 0 ? errno : ECHILD;
    }
    if (error) {
      kill(pid, SIGKILL);
      job_reap(pid);
    } else {
      if (!gate->group) gate->group = pid;
      *child = pid;
    }
  }
  close(ack[0]);
  return error;
}
#endif

// Every operation and every waitpid runs under the same lock.
// A completed stage keeps its status but loses its PID immediately.
enum { JOB_CAPACITY = 32, JOB_RUNNING = -1, JOB_STOPPED = 512 };
struct terminal_job {
  int32_t id, error;
  pid_t group;
  uint32_t count;
  pid_t children[PIPELINE_LIMIT];
  int32_t status[PIPELINE_LIMIT];
  struct termios modes;
  bool saved;
};

static struct {
  int32_t id;
  int tty;
  struct termios original;
  struct terminal_job entries[JOB_CAPACITY];
  pthread_t worker;
  bool closing;
  struct sigaction prior_chld, prior_int;
} jobs;
static int32_t job_generation;
static pthread_mutex_t job_lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t job_change = PTHREAD_COND_INITIALIZER;
static bool job_registered;
static _Atomic int job_interrupted;
static _Atomic int job_ending;
_Static_assert(ATOMIC_INT_LOCK_FREE == 2, "Job signals require lock-free integer stores");

static struct terminal_job *job_find(int32_t id) {
  for (unsigned i = 0; i < JOB_CAPACITY; i++)
    if (jobs.entries[i].id == id) return &jobs.entries[i];
  return NULL;
}

static bool job_live(struct terminal_job *job) {
  for (uint32_t i = 0; i < job->count; i++)
    if (job->children[i]) return true;
  return false;
}

// A child can leave its original group, so a saved group number alone cannot authorize a signal.
static bool job_owns_group(struct terminal_job *job) {
  if (job->group <= 1) return false;
  for (uint32_t i = 0; i < job->count; i++)
    if (job->children[i] && getpgid(job->children[i]) == job->group) return true;
  return false;
}

static bool job_running(struct terminal_job *job) {
  for (uint32_t i = 0; i < job->count; i++)
    if (job->children[i] && job->status[i] == JOB_RUNNING) return true;
  return false;
}

// Never take a status from a synchronous pipeline or a separately scoped child.
static void job_collect(struct terminal_job *job) {
  for (uint32_t i = 0; i < job->count; i++) {
    while (job->children[i]) {
      int status;
      pid_t pid = waitpid(job->children[i], &status, WNOHANG | WUNTRACED | WCONTINUED);
      if (pid < 0 && errno == EINTR) continue;
      if (!pid) break;
      if (pid < 0) {
        job->error = -256 - errno;
        if (errno == ECHILD) job->children[i] = 0;
        break;
      }
      if (WIFSTOPPED(status)) job->status[i] = JOB_STOPPED + WSTOPSIG(status);
      else if (WIFCONTINUED(status)) job->status[i] = JOB_RUNNING;
      else {
        job->status[i] = process_status(status);
        job->children[i] = 0;
      }
    }
  }
}

static void job_tick(void) {
  struct timespec until;
  clock_gettime(CLOCK_REALTIME, &until);
  until.tv_nsec += 20000000;
  if (until.tv_nsec >= 1000000000) {
    until.tv_nsec -= 1000000000;
    until.tv_sec++;
  }
  pthread_cond_timedwait(&job_change, &job_lock, &until);
}

// A blocking terminal or WASI read must not leave a finished background job unreaped.
// Park entirely when no child remains, including when completed handles are retained.
static void *job_watch(void *unused) {
  (void)unused;
  pthread_mutex_lock(&job_lock);
  while (!jobs.closing) {
    bool active = false;
    for (unsigned i = 0; i < JOB_CAPACITY; i++) {
      struct terminal_job *job = &jobs.entries[i];
      if (job->id) {
        job_collect(job);
        if (job_live(job)) active = true;
      }
    }
    pthread_cond_broadcast(&job_change);
    if (active) job_tick();
    else pthread_cond_wait(&job_change, &job_lock);
  }
  pthread_mutex_unlock(&job_lock);
  return NULL;
}

static void job_interrupt(int number) {
  (void)number;
  job_interrupted = 1;
}

static void job_terminate(int number) {
  job_ending = number;
}

// SIGINT can arrive on a different host thread while a pipe writer stays open.
// Check the scope flag around a bounded poll and leave it set for the guest to consume.
static int32_t job_input_ready(void) {
  if (!jobs.id) return 0;
  struct pollfd input = {.fd = STDIN_FILENO, .events = POLLIN};
  while (!job_interrupted) {
    int n = poll(&input, 1, 40);
    if (n > 0) break;
    if (n < 0 && errno != EINTR) return -256 - errno;
  }
  return job_interrupted ? -6 : 0;
}

// Only a background wait consumes a pending interrupt without signalling the job.
static int32_t job_wait(struct terminal_job *job, bool interruptible) {
  while (job_running(job) && !job->error && !job_ending) {
    if (interruptible && atomic_exchange(&job_interrupted, 0)) return 1;
    pthread_cond_wait(&job_change, &job_lock);
  }
  return job_ending ? -256 - EINTR : job->error;
}

static int32_t job_continue(struct terminal_job *job) {
  bool stopped = false;
  for (uint32_t i = 0; i < job->count; i++)
    if (job->status[i] >= JOB_STOPPED) stopped = true;
  if (!stopped) return 0;
  if (!job_owns_group(job)) return -256 - ESRCH;
  if (kill(-job->group, SIGCONT)) return -256 - errno;
  // A foreground wait can run before the kernel reports WCONTINUED.
  for (uint32_t i = 0; i < job->count; i++)
    if (job->status[i] >= JOB_STOPPED) job->status[i] = JOB_RUNNING;
  return 0;
}

// The host is in the background while it takes its terminal back.
static int32_t job_terminal(pid_t group, const struct termios *modes) {
  sigset_t block, prior;
  sigemptyset(&block);
  sigaddset(&block, SIGTTOU);
  int error = pthread_sigmask(SIG_BLOCK, &block, &prior);
  if (error) return -256 - error;
  int status;
  do status = tcsetpgrp(jobs.tty, group); while (status < 0 && errno == EINTR);
  if (status || (modes && terminal_modes(jobs.tty, modes))) error = errno;
  int restored = pthread_sigmask(SIG_SETMASK, &prior, NULL);
  return error ? -256 - error : restored ? -256 - restored : 0;
}

static void job_kill(struct terminal_job *job) {
  if (job_owns_group(job)) kill(-job->group, SIGKILL);
  for (uint32_t i = 0; i < job->count; i++)
    if (job->children[i]) kill(job->children[i], SIGKILL);
  for (uint32_t i = 0; i < job->count; i++)
    if (job->children[i]) job_reap(job->children[i]);
  *job = (struct terminal_job){0};
}

struct job_capture {
  int fd;
  char *frame;
  uint32_t limit, used;
};

// A stopped writer can hold the pipe open and a running child can close it early.
// Wait for both the last byte and the last status, checking each stage between reads.
static int32_t job_capture_wait(struct terminal_job *job, struct job_capture *capture) {
  struct pollfd input = {.fd = capture->fd, .events = POLLIN};
  bool eof = false;
  for (;;) {
    job_collect(job);
    if (job_ending) return -256 - EINTR;
    if (job->error) return job->error;
    for (uint32_t i = 0; i < job->count; i++) {
      if (job->status[i] == 256 + SIGINT) return 1;
      if (job->status[i] >= JOB_STOPPED) return job->status[i];
    }
    bool live = job_live(job);
    if (eof) {
      if (!live) return 0;
      pthread_cond_wait(&job_change, &job_lock);
      continue;
    }

    // Let the watcher reap unrelated jobs while this group is silent.
    pthread_mutex_unlock(&job_lock);
    int ready = poll(&input, 1, live ? 20 : 0);
    int32_t code = 1;
    if (ready > 0)
      code = process_read_chunk(input.fd, capture->frame, capture->limit, &capture->used);
    else if (ready < 0 && errno != EINTR) code = -256 - errno;
    // An inherited writer outside the direct stages must not keep the terminal indefinitely.
    else if (!ready && !live) code = -256 - EBUSY;
    pthread_mutex_lock(&job_lock);
    if (code < 0) return code;
    eof = !code;
  }
}

// Remember each stopped group's modes independently from the caller and every other job.
static int32_t job_foreground(struct terminal_job *job, struct job_gate *gate,
    struct job_capture *capture) {
  if (terminal_raw) return -256 - EBUSY;
  if (tcgetpgrp(jobs.tty) != getpgrp()) return -256 - EPERM;
  if (tcgetattr(jobs.tty, &jobs.original)) return -256 - errno;
  if (!job_owns_group(job)) return -256 - ESRCH;
  // Defer default termination until the caller has its terminal back and all groups are reaped.
  const int signals[] = {SIGHUP, SIGQUIT, SIGTERM};
  struct sigaction prior[sizeof signals / sizeof *signals], cancel = {.sa_handler = job_terminate};
  sigemptyset(&cancel.sa_mask);
  int32_t code = 0;
  size_t installed = 0;
  for (; installed < sizeof signals / sizeof *signals; installed++) {
    int number = signals[installed];
    if (sigaction(number, NULL, &prior[installed]) ||
        (prior[installed].sa_handler == SIG_DFL && sigaction(number, &cancel, NULL))) {
      code = -256 - errno;
      break;
    }
  }
  if (!code) code = job_terminal(job->group, job->saved ? &job->modes : NULL);
  if (!code) {
    if (gate) {
      int error = job_gate_go(gate, job->count);
      if (error) code = -256 - error;
    } else code = job_continue(job);
  }
  if (!code) code = capture ? job_capture_wait(job, capture) : job_wait(job, false);
  if (capture && code) job_kill(job);
  if (!code && job_live(job)) {
    if (tcgetattr(jobs.tty, &job->modes)) code = -256 - errno;
    else job->saved = true;
  }
  int32_t restored = job_terminal(getpgrp(), &jobs.original);
  if (restored) job_terminal(getpgrp(), &jobs.original);
  while (installed) {
    size_t i = --installed;
    if (prior[i].sa_handler == SIG_DFL) sigaction(signals[i], &prior[i], NULL);
  }
  // A failed restoration takes precedence over a normal cancellation result.
  if (restored && code >= 0) return restored;
  return code;
}

// All jobs share one grace period on scope exit, including stopped groups that ignore hangup.
static void job_release(void) {
  if (!jobs.id) return;
  pthread_mutex_lock(&job_lock);
  jobs.closing = true;
  pthread_cond_broadcast(&job_change);
  pthread_mutex_unlock(&job_lock);
  pthread_join(jobs.worker, NULL);
  for (unsigned i = 0; i < JOB_CAPACITY; i++) {
    struct terminal_job *job = &jobs.entries[i];
    job_collect(job);
    if (job_owns_group(job)) {
      kill(-job->group, SIGHUP);
      kill(-job->group, SIGCONT);
    }
  }
  for (int step = 0; step < 10; step++) {
    bool active = false;
    for (unsigned i = 0; i < JOB_CAPACITY; i++) {
      job_collect(&jobs.entries[i]);
      if (job_live(&jobs.entries[i])) active = true;
    }
    if (!active) break;
    nanosleep(&(struct timespec){.tv_nsec = 10000000}, NULL);
  }
  for (unsigned i = 0; i < JOB_CAPACITY; i++) job_kill(&jobs.entries[i]);
  close(jobs.tty);
  sigaction(SIGCHLD, &jobs.prior_chld, NULL);
  sigaction(SIGINT, &jobs.prior_int, NULL);
  jobs.id = 0;
}

static int32_t job_open(void) {
  if (jobs.id || terminal_raw) return -256 - EBUSY;
  if (job_generation == INT32_MAX) return -3;
  int fd = open("/dev/tty", O_RDWR | O_NOCTTY | O_CLOEXEC);
  if (fd < 0) return -256 - errno;
  int error = pipeline_descriptor(&fd);
  if (!error) {
    pid_t group = tcgetpgrp(fd);
    if (group < 0) error = errno;
    else if (group != getpgrp()) error = EPERM;
  }
  if (!error && !job_registered) {
    if (atexit(job_release)) error = ENOMEM;
    else job_registered = true;
  }
  if (!error) {
    struct sigaction reset = {.sa_handler = SIG_DFL};
    sigemptyset(&reset.sa_mask);
    if (sigaction(SIGCHLD, &reset, &jobs.prior_chld)) error = errno;
    else {
      jobs.tty = fd;
      jobs.closing = false;
      job_interrupted = 0;
      reset.sa_handler = job_interrupt;
      if (sigaction(SIGINT, &reset, &jobs.prior_int)) error = errno;
      else {
        error = pthread_create(&jobs.worker, NULL, job_watch, NULL);
        if (error) sigaction(SIGINT, &jobs.prior_int, NULL);
      }
      if (error) sigaction(SIGCHLD, &jobs.prior_chld, NULL);
    }
  }
  if (error) { close(fd); return -256 - error; }
  jobs.id = ++job_generation;
  return jobs.id;
}

enum job_op { JOB_OPEN, JOB_CLOSE, JOB_START, JOB_START_FOREGROUND, JOB_POLL, JOB_WAIT,
              JOB_FOREGROUND, JOB_BACKGROUND, JOB_FORGET, JOB_INTERRUPT, JOB_CAPTURE };

static int32_t job_start(const struct process_grants *grants, char *buffer, uint32_t size,
    uint32_t count, bool foreground, struct job_capture *capture, struct pipeline_location *where) {
  struct terminal_job *job = job_find(0);
  if (!job || job_generation == INT32_MAX) return -3;
  if (terminal_raw) return -256 - EBUSY;
  struct job_gate gate = {0};
  int error = job_gate_open(&gate);
  if (error) return -256 - error;
  struct pipeline_launch launch = {.spawn = job_spawn, .context = &gate};
  int32_t code = pipeline_start(&launch, buffer, size, count, grants, true,
                                capture ? &capture->fd : NULL, where);
  *job = (struct terminal_job){.group = gate.group, .count = launch.started};
  for (unsigned i = 0; i < launch.started; i++) {
    job->children[i] = launch.children[i];
    job->status[i] = JOB_RUNNING;
  }
  if (!code) {
    job->id = ++job_generation;
    where->command = -1;
    pthread_cond_broadcast(&job_change);
    if (capture) capture->frame = buffer + 4 * count;
    if (foreground) code = job_foreground(job, &gate, capture);
    else {
      error = job_gate_go(&gate, count);
      if (error) code = -256 - error;
    }
  }
  if (capture && capture->fd >= 0) {
    close(capture->fd);
    if (!code) memcpy(buffer, job->status, count * 4);
    else {
      memset(capture->frame, 0, 4 + capture->used);
      if (code == -4) where->command = (int32_t)count - 1;
    }
  }
  if (code && job->count) job_kill(job);
  else if (capture) *job = (struct terminal_job){0};
  job_gate_close(&gate);
  if (code || capture) return code;
  return job->id;
}

static int32_t job_control(wasmtime_caller_t *caller, int32_t op, struct terminal_job *job) {
  job_collect(job);
  if (job->error) return job->error;
  if (op == JOB_FORGET) {
    if (job_live(job)) return -256 - EBUSY;
    *job = (struct terminal_job){0};
    return 0;
  }
  if (op == JOB_BACKGROUND) return job_continue(job);
  char *buffer = process_buffer(caller, job->count * 4);
  if (!buffer) return -2;
  int32_t code = 0;
  if (op == JOB_WAIT) code = job_wait(job, true);
  else if (op == JOB_FOREGROUND && job_live(job)) code = job_foreground(job, NULL, NULL);
  if (code >= 0) memcpy(buffer, job->status, job->count * 4);
  return code;
}

static int32_t job_request(const struct process_grants *grants, wasmtime_caller_t *caller,
    int32_t op, int32_t scope, int32_t id, uint32_t size, uint32_t count) {
  if (op == JOB_START || op == JOB_START_FOREGROUND || op == JOB_CAPTURE) {
    char *buffer = process_buffer(caller, size);
    struct pipeline_location where = {-1, -1, -1};
    // A terminal job can stop or continue in the background past the lifetime of a capture.
    int32_t code = grants->terminal && !grants->capture ? -2 : -1;
    if (grants->terminal && !grants->capture && scope && scope == jobs.id && (op == JOB_CAPTURE || !id)) {
      // A capture has no retained handle and uses its operand for the byte limit.
      struct job_capture capture = {.fd = -1, .limit = (uint32_t)id};
      code = op == JOB_CAPTURE ? pipeline_capacity(caller, count, id) : 0;
      if (!code) {
        pthread_mutex_lock(&job_lock);
        code = job_start(grants, buffer, size, count, op != JOB_START,
                         op == JOB_CAPTURE ? &capture : NULL, &where);
        pthread_mutex_unlock(&job_lock);
      }
    }
    if (code < 0) pipeline_failure(buffer, size, where);
    return code;
  }
  if (!grants->terminal) return -1;
  if (size || count) return -2;
  if (op == JOB_OPEN) return !scope && !id ? job_open() : -2;
  if (!scope || scope != jobs.id) return -2;
  if (op == JOB_CLOSE && !id) { job_release(); return 0; }
  if (op == JOB_INTERRUPT && !id) return atomic_exchange(&job_interrupted, 0);
  if (!id || op < JOB_POLL || op > JOB_FORGET) return -2;
  pthread_mutex_lock(&job_lock);
  struct terminal_job *job = job_find(id);
  int32_t code = job ? job_control(caller, op, job) : -2;
  pthread_mutex_unlock(&job_lock);
  return code;
}

static wasm_trap_t *job_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, size_t nresults) {
  (void)nargs; (void)nresults;
  results[0].kind = WASMTIME_I32;
  results[0].of.i32 = job_request(data, caller, args[0].of.i32, args[1].of.i32, args[2].of.i32,
                                  args[3].of.i32, args[4].of.i32);
  int number = atomic_exchange(&job_ending, 0);
  if (number) {
    job_release();
    raise(number);
  }
  return NULL;
}
