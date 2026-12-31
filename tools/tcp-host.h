// One bounded exchange per connection with no resolver or guest socket handles.
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <poll.h>
#include <string.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>

enum { TCP_PAGE = 65536, TCP_LIMIT = 1048576 + 16384, TCP_BACKLOG = 16, TCP_TIMEOUT = -5, TCP_DISCONNECTED = -6 };

// A negative listener opens a fresh socket and a live listener accepts one peer.
static int tcp_socket(int listener) {
#ifdef __APPLE__
  int fd = listener < 0 ? socket(AF_INET, SOCK_STREAM, 0) : accept(listener, NULL, NULL);
  if (fd < 0) return -1;
  int flags = fcntl(fd, F_GETFL);
  if (flags < 0 || fcntl(fd, F_SETFL, flags | O_NONBLOCK) < 0 || fcntl(fd, F_SETFD, FD_CLOEXEC) < 0) {
    int error = errno;
    close(fd);
    errno = error;
    return -1;
  }
  return fd;
#else
  int flags = SOCK_NONBLOCK | SOCK_CLOEXEC;
  return listener < 0 ? socket(AF_INET, SOCK_STREAM | flags, 0) : accept4(listener, NULL, NULL, flags);
#endif
}

static struct sockaddr_in tcp_loopback(int port) {
  struct sockaddr_in address = {
    .sin_family = AF_INET, .sin_addr.s_addr = htonl(INADDR_LOOPBACK), .sin_port = htons(port)
  };
#ifdef __APPLE__
  address.sin_len = sizeof address;
#endif
  return address;
}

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
    int wait = -1;
    if (deadline) {
      if (now >= deadline) return TCP_TIMEOUT;
      wait = (int)(deadline - now);
    }
    int ready = poll(&socket, 1, wait);
    if (ready > 0) return 0;
    if (!ready) return TCP_TIMEOUT;
    if (errno != EINTR) return -256 - errno;
  }
}

static int tcp_send(int fd, uint8_t *buffer, int size, int64_t deadline, int last) {
  for (int sent = 0; sent < size;) {
    int error = tcp_wait(fd, POLLOUT, deadline);
    if (error) return error;
    ssize_t count = send(fd, buffer + sent, size - sent, MSG_NOSIGNAL);
    if (count < 0 && (errno == EINTR || errno == EAGAIN)) continue;
    if (count <= 0) return -256 - (count ? errno : EPIPE);
    sent += count;
  }
  if (last && shutdown(fd, SHUT_WR)) return -256 - errno;
  return 0;
}

static int tcp_recv(int fd, uint8_t *buffer, int capacity, int64_t deadline, int overflow) {
  for (;;) {
    int error = tcp_wait(fd, POLLIN, deadline);
    if (error) return error;
    // At the limit a one-byte probe distinguishes EOF from overflow.
    uint8_t extra;
    ssize_t n = capacity ? recv(fd, buffer, capacity, 0) : recv(fd, &extra, 1, 0);
    if (n < 0 && (errno == EINTR || errno == EAGAIN)) continue;
    if (n < 0) return -256 - errno;
    return n > capacity ? overflow : (int)n;
  }
}

static int tcp_receive(int fd, uint8_t *buffer, int64_t deadline) {
  for (int used = 0;;) {
    int n = tcp_recv(fd, buffer + used, TCP_PAGE - used, deadline, -4);
    if (n <= 0) return n ? n : used;
    used += n;
  }
}

static int tcp_transfer(int fd, int port, uint8_t *buffer, int size, int64_t deadline) {
  struct sockaddr_in destination = tcp_loopback(port);
  if (connect(fd, (struct sockaddr *)&destination, sizeof destination)) {
    if (errno != EINPROGRESS) return -256 - errno;
    int error = tcp_wait(fd, POLLOUT, deadline);
    if (error) return error;
    socklen_t len = sizeof error;
    if (getsockopt(fd, SOL_SOCKET, SO_ERROR, &error, &len)) return -256 - errno;
    if (error) return -256 - error;
  }
  int error = tcp_send(fd, buffer, size, deadline, 1);
  return error ? error : tcp_receive(fd, buffer, deadline);
}

static uint8_t *tcp_buffer(wasmtime_caller_t *caller) {
  wasmtime_extern_t item;
  const char name[] = "dx_tcp_memory";
  if (!wasmtime_caller_export_get(caller, name, sizeof name - 1, &item)) return NULL;
  wasmtime_context_t *context = wasmtime_caller_context(caller);
  uint8_t *buffer = NULL;
  if (item.kind == WASMTIME_EXTERN_MEMORY &&
      wasmtime_memory_data_size(context, &item.of.memory) >= TCP_PAGE)
    buffer = wasmtime_memory_data(context, &item.of.memory);
  wasmtime_extern_delete(&item);
  return buffer;
}

typedef struct {
  uint16_t connect_port, listen_port;
  int listener, peer, remaining, timeout, accept_timeout;
  int received, sent, eof;
  int64_t deadline;
} tcp_server_t;

static int tcp_exchange(const tcp_server_t *server, wasmtime_caller_t *caller, int port, int size, int timeout) {
  if (port < 1 || port > 65535 || timeout < 1 || timeout > 30000 || size < 0) return -2;
  if (port != server->connect_port) return -1;
  if (size > TCP_PAGE) return -3;
  uint8_t *buffer = tcp_buffer(caller);
  if (!buffer) return -2;
  int64_t start = tcp_millis();
  if (start < 0) return -256 - errno;
  int fd = tcp_socket(-1);
  if (fd < 0) return -256 - errno;
  int result = tcp_transfer(fd, port, buffer, size, start + timeout);
  close(fd);
  return result;
}

static wasm_trap_t *tcp_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *out, size_t nresults) {
  (void)nargs; (void)nresults;
  out->kind = WASMTIME_I32;
  out->of.i32 = tcp_exchange(data, caller, args[0].of.i32, args[1].of.i32, args[2].of.i32);
  return NULL;
}

static void tcp_release_peer(tcp_server_t *server) {
  if (server->peer >= 0) close(server->peer);
  server->peer = -1;
}

static void tcp_close(tcp_server_t *server) {
  tcp_release_peer(server);
  if (server->listener >= 0) close(server->listener);
  server->listener = -1;
}

static int tcp_listen(tcp_server_t *server, int port, int count, int timeout) {
  if (port < 1 || port > 65535 || count < 0 || count > 1024 ||
      timeout < 0 || timeout > 30000 || server->listener >= 0) return -2;
  if (port != server->listen_port) return -1;
  struct sockaddr_in address = tcp_loopback(port);
  int fd = tcp_socket(-1);
  if (fd < 0) return -256 - errno;
  int reuse = 1;
  if (setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &reuse, sizeof reuse) ||
      bind(fd, (struct sockaddr *)&address, sizeof address) || listen(fd, TCP_BACKLOG)) {
    int error = -256 - errno;
    close(fd);
    return error;
  }
  server->listener = fd;
  // Count zero keeps the listener open until the guest closes it.
  server->remaining = count ? count : -1;
  // Timeout zero waits indefinitely for a peer and keeps a 30 second exchange budget.
  server->accept_timeout = timeout;
  server->timeout = timeout ? timeout : 30000;
  return 0;
}

static int tcp_accept(tcp_server_t *server) {
  if (server->listener < 0 || server->peer >= 0 || !server->remaining) return -2;
  int64_t start = tcp_millis();
  if (start < 0) return -256 - errno;
  for (;;) {
    int64_t deadline = server->accept_timeout ? start + server->accept_timeout : 0;
    int error = tcp_wait(server->listener, POLLIN, deadline);
    if (error) return error;
    int peer = tcp_socket(server->listener);
    if (peer < 0 && (errno == EINTR || errno == EAGAIN)) continue;
    if (peer < 0) return -256 - errno;
    server->peer = peer;
    if (server->remaining > 0) server->remaining--;
    // Reading and replying share a deadline independent of the wait for a connection.
    int64_t now = tcp_millis();
    if (now < 0) return -256 - errno;
    server->deadline = now + server->timeout;
    server->received = server->sent = server->eof = 0;
    return 0;
  }
}

static int tcp_read_chunk(tcp_server_t *server, uint8_t *buffer) {
  if (!buffer || server->peer < 0 || server->eof || server->sent) return -2;
  int room = TCP_LIMIT - server->received;
  int capacity = room < TCP_PAGE ? room : TCP_PAGE;
  int n = tcp_recv(server->peer, buffer, capacity, server->deadline, -3);
  if (n < 0) return n;
  if (!n) server->eof = 1;
  server->received += n;
  return n;
}

static int tcp_reply(tcp_server_t *server, uint8_t *buffer, int size, int last) {
  if (!buffer || server->peer < 0 || size < 0 || (last != 0 && last != 1) || (!last && !size)) return -2;
  if (size > TCP_PAGE) return -4;
  // Even an empty response must respect the time spent in the handler.
  int64_t now = tcp_millis();
  if (now < 0) return -256 - errno;
  if (now >= server->deadline) return TCP_TIMEOUT;
  int status = tcp_send(server->peer, buffer, size, server->deadline, last);
  if (status) return status;
  server->sent += size;
  if (last) tcp_release_peer(server);
  return 0;
}

static wasm_trap_t *listen_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *out, size_t nresults) {
  (void)caller; (void)nargs; (void)nresults;
  out->kind = WASMTIME_I32;
  out->of.i32 = tcp_listen(data, args[0].of.i32, args[1].of.i32, args[2].of.i32);
  return NULL;
}

static wasm_trap_t *accept_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *out, size_t nresults) {
  (void)caller; (void)args; (void)nargs; (void)nresults;
  out->kind = WASMTIME_I32;
  out->of.i32 = tcp_accept(data);
  if (out->of.i32 < 0) tcp_close(data);
  return NULL;
}

// An accepted peer has spent its slot. Only the guest decides whether to accept the next one.
static int tcp_finish_io(tcp_server_t *server, int status) {
  if (status == -256 - ECONNRESET || status == -256 - EPIPE ||
      status == -256 - ENOTCONN || status == -256 - ECONNABORTED)
    status = TCP_DISCONNECTED;
  if (status == TCP_TIMEOUT || status == TCP_DISCONNECTED) tcp_release_peer(server);
  else if (status < 0) { tcp_close(server); return status; }
  if (!server->remaining && server->peer < 0) tcp_close(server);
  return status;
}

static wasm_trap_t *read_chunk_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *out, size_t nresults) {
  (void)args; (void)nargs; (void)nresults;
  out->kind = WASMTIME_I32;
  out->of.i32 = tcp_finish_io(data, tcp_read_chunk(data, tcp_buffer(caller)));
  return NULL;
}

static wasm_trap_t *reply_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *out, size_t nresults) {
  (void)nargs; (void)nresults;
  tcp_server_t *server = data;
  out->kind = WASMTIME_I32;
  int status = tcp_reply(server, tcp_buffer(caller), args[0].of.i32, args[1].of.i32);
  out->of.i32 = tcp_finish_io(server, status);
  return NULL;
}

static wasm_trap_t *close_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *out, size_t nresults) {
  (void)caller; (void)args; (void)nargs; (void)nresults;
  tcp_close(data);
  out->kind = WASMTIME_I32;
  out->of.i32 = 0;
  return NULL;
}

static void tcp_define(wasmtime_linker_t *linker, tcp_server_t *server, const char *name,
    wasm_functype_t *type, wasmtime_func_callback_t callback) {
  check(wasmtime_linker_define_func(linker, "dx_tcp_v1", 9, name, strlen(name),
    type, callback, server, NULL), NULL);
  wasm_functype_delete(type);
}

static void link_tcp(wasmtime_linker_t *linker, tcp_server_t *server) {
  tcp_define(linker, server, "exchange", wasm_functype_new_3_1(wasm_valtype_new_i32(),
    wasm_valtype_new_i32(), wasm_valtype_new_i32(), wasm_valtype_new_i32()), tcp_callback);
  tcp_define(linker, server, "listen", wasm_functype_new_3_1(wasm_valtype_new_i32(),
    wasm_valtype_new_i32(), wasm_valtype_new_i32(), wasm_valtype_new_i32()), listen_callback);
  tcp_define(linker, server, "accept", wasm_functype_new_0_1(wasm_valtype_new_i32()), accept_callback);
  tcp_define(linker, server, "read", wasm_functype_new_0_1(wasm_valtype_new_i32()), read_chunk_callback);
  tcp_define(linker, server, "reply", wasm_functype_new_2_1(wasm_valtype_new_i32(), wasm_valtype_new_i32(),
    wasm_valtype_new_i32()), reply_callback);
  tcp_define(linker, server, "close", wasm_functype_new_0_1(wasm_valtype_new_i32()), close_callback);
}
