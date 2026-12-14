// One EOF-delimited exchange per connection with no resolver or guest socket handles.
#include <errno.h>
#include <netinet/in.h>
#include <poll.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>

enum { TCP_PAGE = 65536, TCP_TIMEOUT = -5 };

static int64_t tcp_millis(void) {
  struct timespec now;
  if (clock_gettime(CLOCK_MONOTONIC, &now)) return -1;
  return (int64_t)now.tv_sec * 1000 + now.tv_nsec / 1000000;
}

static int tcp_wait(int fd, short events, int64_t deadline) {
  struct pollfd socket = {.fd = fd, .events = events};
  for (;;) {
    int64_t now = tcp_millis();
    if (now < 0) return -256 - errno;
    if (now >= deadline) return TCP_TIMEOUT;
    int ready = poll(&socket, 1, (int)(deadline - now));
    if (ready > 0) return 0;
    if (!ready) return TCP_TIMEOUT;
    if (errno != EINTR) return -256 - errno;
  }
}

static int tcp_transfer(int fd, int port, uint8_t *buffer, int size, int64_t deadline) {
  struct sockaddr_in destination = {
    .sin_family = AF_INET, .sin_addr.s_addr = htonl(INADDR_LOOPBACK), .sin_port = htons(port)
  };
  if (connect(fd, (struct sockaddr *)&destination, sizeof destination)) {
    if (errno != EINPROGRESS) return -256 - errno;
    int error = tcp_wait(fd, POLLOUT, deadline);
    if (error) return error;
    socklen_t len = sizeof error;
    if (getsockopt(fd, SOL_SOCKET, SO_ERROR, &error, &len)) return -256 - errno;
    if (error) return -256 - error;
  }
  for (int sent = 0; sent < size;) {
    int error = tcp_wait(fd, POLLOUT, deadline);
    if (error) return error;
    ssize_t count = send(fd, buffer + sent, size - sent, MSG_NOSIGNAL);
    if (count < 0 && (errno == EINTR || errno == EAGAIN)) continue;
    if (count <= 0) return -256 - (count ? errno : EPIPE);
    sent += count;
  }
  if (shutdown(fd, SHUT_WR)) return -256 - errno;
  for (int used = 0;;) {
    int error = tcp_wait(fd, POLLIN, deadline);
    if (error) return error;
    // Only EOF distinguishes a full reply from an oversized one.
    uint8_t extra;
    ssize_t count = used == TCP_PAGE ? recv(fd, &extra, 1, 0)
      : recv(fd, buffer + used, TCP_PAGE - used, 0);
    if (count < 0 && (errno == EINTR || errno == EAGAIN)) continue;
    if (count < 0) return -256 - errno;
    if (!count) return used;
    if (used == TCP_PAGE) return -4;
    used += count;
  }
}

static int tcp_exchange(wasmtime_caller_t *caller, int port, int size, int timeout) {
  if (port < 1 || port > 65535 || timeout < 1 || timeout > 30000 || size < 0) return -2;
  if (port != DX_TCP_PORT) return -1;
  if (size > TCP_PAGE) return -3;
  wasmtime_extern_t item;
  const char name[] = "dx_tcp_memory";
  if (!wasmtime_caller_export_get(caller, name, sizeof name - 1, &item)) return -2;
  wasmtime_context_t *context = wasmtime_caller_context(caller);
  uint8_t *buffer = NULL;
  if (item.kind == WASMTIME_EXTERN_MEMORY &&
      wasmtime_memory_data_size(context, &item.of.memory) >= TCP_PAGE)
    buffer = wasmtime_memory_data(context, &item.of.memory);
  wasmtime_extern_delete(&item);
  if (!buffer) return -2;
  int64_t start = tcp_millis();
  if (start < 0) return -256 - errno;
  int fd = socket(AF_INET, SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
  if (fd < 0) return -256 - errno;
  int result = tcp_transfer(fd, port, buffer, size, start + timeout);
  close(fd);
  return result;
}

static wasm_trap_t *tcp_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *out, size_t nresults) {
  (void)data; (void)nargs; (void)nresults;
  out->kind = WASMTIME_I32;
  out->of.i32 = tcp_exchange(caller, args[0].of.i32, args[1].of.i32, args[2].of.i32);
  return NULL;
}

static void link_tcp(wasmtime_linker_t *linker) {
  wasm_functype_t *type = wasm_functype_new_3_1(wasm_valtype_new_i32(), wasm_valtype_new_i32(),
    wasm_valtype_new_i32(), wasm_valtype_new_i32());
  check(wasmtime_linker_define_func(linker, "dx_tcp_v1", 9, "exchange", 8,
    type, tcp_callback, NULL, NULL), NULL);
  wasm_functype_delete(type);
}
