// The guest owns editing and history while this host owns the controlling terminal.
#include <sys/ioctl.h>
#include <termios.h>

enum { TERMINAL_DENIED = -1, TERMINAL_INVALID = -2, TERMINAL_UNAVAILABLE = -3,
       TERMINAL_BACKGROUND = -4, TERMINAL_BUSY = -5, TERMINAL_CLOSED = -6 };
enum { TERMINAL_OPEN, TERMINAL_BEGIN, TERMINAL_WRITE, TERMINAL_READ, TERMINAL_END, TERMINAL_CLOSE };

static int terminal_fd = -1;
static int32_t terminal_generation;
static struct termios terminal_saved;
static volatile sig_atomic_t terminal_raw;
static const int terminal_signals[] = {SIGHUP, SIGINT, SIGQUIT, SIGTERM};
static struct sigaction terminal_handlers[sizeof terminal_signals / sizeof *terminal_signals];
static size_t terminal_installed;

static int terminal_modes(int fd, const struct termios *mode) {
  int status;
  do status = tcsetattr(fd, TCSANOW, mode); while (status < 0 && errno == EINTR);
  return status;
}

// Restore the terminal before repeating a signal whose default action would terminate the host.
static void terminal_terminate(int number) {
  if (terminal_raw) terminal_modes(terminal_fd, &terminal_saved);
  kill(getpid(), number);
}

static void terminal_uninstall(void) {
  while (terminal_installed) {
    size_t i = --terminal_installed;
    if (terminal_handlers[i].sa_handler == SIG_DFL)
      sigaction(terminal_signals[i], &terminal_handlers[i], NULL);
  }
}

static int32_t terminal_restore(void) {
  if (!terminal_raw) return 0;
  if (terminal_modes(terminal_fd, &terminal_saved)) return -256 - errno;
  terminal_raw = 0;
  terminal_uninstall();
  return 0;
}

static void terminal_release(void) {
  if (terminal_fd < 0) return;
  if (terminal_restore()) {
    terminal_raw = 0;
    terminal_uninstall();
  }
  close(terminal_fd);
  terminal_fd = -1;
}

static int32_t terminal_foreground(int fd) {
  pid_t foreground = tcgetpgrp(fd);
  if (foreground < 0) return errno == ENOTTY ? TERMINAL_UNAVAILABLE : -256 - errno;
  return foreground == getpgrp() ? 0 : TERMINAL_BACKGROUND;
}

static int32_t terminal_open(void) {
  if (terminal_fd >= 0) return TERMINAL_BUSY;
  if (terminal_generation == INT32_MAX) return -256 - EOVERFLOW;
  int fd = open("/dev/tty", O_RDWR | O_NOCTTY | O_CLOEXEC);
  if (fd < 0) {
    if (errno == ENXIO || errno == ENODEV || errno == ENOTTY || errno == ENOENT)
      return TERMINAL_UNAVAILABLE;
    return -256 - errno;
  }
  int32_t error = terminal_foreground(fd);
  if (!error) {
    int failure = pipeline_descriptor(&fd);
    if (failure) error = -256 - failure;
  }
  if (!error && !terminal_generation && atexit(terminal_release)) error = -256 - ENOMEM;
  if (error) { close(fd); return error; }
  terminal_fd = fd;
  return ++terminal_generation;
}

// Disable signal-generating keys before echoing the prompt.
// A typed interrupt then wakes the same blocking read as any other key.
static int32_t terminal_begin(void) {
  if (terminal_raw) return TERMINAL_BUSY;
  int32_t code = terminal_foreground(terminal_fd);
  if (code) return code;
  if (tcgetattr(terminal_fd, &terminal_saved)) return -256 - errno;
  struct termios edit = terminal_saved;
  edit.c_iflag &= ~(IGNBRK | BRKINT | PARMRK | INPCK | ISTRIP | INLCR | IGNCR | ICRNL | IXON);
  edit.c_oflag &= ~OPOST;
  edit.c_cflag = (edit.c_cflag & ~(CSIZE | PARENB)) | CS8;
  edit.c_lflag &= ~(ECHO | ECHONL | ICANON | ISIG | IEXTEN);
  edit.c_cc[VMIN] = 1;
  edit.c_cc[VTIME] = 0;
  struct sigaction handler = {.sa_handler = terminal_terminate, .sa_flags = SA_RESETHAND};
  sigfillset(&handler.sa_mask);
  for (size_t i = 0; i < sizeof terminal_signals / sizeof *terminal_signals; ++i) {
    int number = terminal_signals[i];
    if (sigaction(number, NULL, &terminal_handlers[i]) ||
        (terminal_handlers[i].sa_handler == SIG_DFL && sigaction(number, &handler, NULL))) {
      code = -256 - errno;
      terminal_uninstall();
      return code;
    }
    terminal_installed++;
  }
  terminal_raw = 1;
  if (terminal_modes(terminal_fd, &edit)) {
    code = -256 - errno;
    terminal_raw = 0;
    terminal_uninstall();
    return code;
  }
  struct winsize size;
  return !ioctl(terminal_fd, TIOCGWINSZ, &size) && size.ws_col ? size.ws_col : 80;
}

static int32_t terminal_request(wasmtime_caller_t *caller, const struct process_grants *grants,
    int32_t op, int32_t id, uint32_t size) {
  if (!grants->terminal) return TERMINAL_DENIED;
  if (op == TERMINAL_OPEN) return !id && !size ? terminal_open() : TERMINAL_INVALID;
  if (terminal_fd < 0 || id != terminal_generation) return TERMINAL_CLOSED;
  if (op == TERMINAL_BEGIN && !size) return terminal_begin();
  if (op == TERMINAL_CLOSE && !size) {
    int32_t code = terminal_restore();
    terminal_release();
    return code;
  }
  if (!terminal_raw) return TERMINAL_INVALID;
  if (op == TERMINAL_END && !size) return terminal_restore();
  if ((op != TERMINAL_WRITE && op != TERMINAL_READ) || !size || size > 16384)
    return TERMINAL_INVALID;
  char *buffer = command_buffer(caller, "dx_terminal_memory", size);
  if (!buffer) return TERMINAL_INVALID;
  int32_t code = terminal_foreground(terminal_fd);
  if (code) return code;
  if (op == TERMINAL_WRITE) {
    int error = write_input(terminal_fd, buffer, size);
    return error ? -256 - error : 0;
  }
  ssize_t n;
  do n = read(terminal_fd, buffer, size); while (n < 0 && errno == EINTR);
  return n < 0 ? -256 - errno : (int32_t)n;
}

static wasm_trap_t *terminal_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, size_t nresults) {
  (void)nargs; (void)nresults;
  results[0].kind = WASMTIME_I32;
  results[0].of.i32 = terminal_request(caller, data, args[0].of.i32, args[1].of.i32,
                                      (uint32_t)args[2].of.i32);
  return NULL;
}
