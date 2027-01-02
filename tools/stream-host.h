// Shares grant-checked standard streams with the guest and its children for one callback.
enum { STREAM_UNCHANGED = -1, STREAM_CLOSED = -2 };

// Keep WASI directory grants and engine files out of closed standard descriptor slots.
// The opposite access mode preserves EBADF and close-on-exec keeps the slot closed in children.
static int reserve_closed_streams(void) {
  for (int i = 0; i < 3; i++) {
    if (fcntl(i, F_GETFD) >= 0) continue;
    if (errno != EBADF) return errno;
    int fd = open("/dev/null", (i == STDIN_FILENO ? O_WRONLY : O_RDONLY) | O_CLOEXEC);
    if (fd < 0) return errno;
    if (fd != i) { close(fd); return EBUSY; }
  }
  return 0;
}

static int stream_replace(int source, int target) {
  int result;
  do result = dup2(source, target); while (result < 0 && errno == EINTR);
  return result < 0 ? errno : 0;
}

// Always attempt every restoration, even if one stream has failed.
static int32_t stream_restore(struct stream_scope *frame) {
  int32_t failure = 0;
  for (int i = 0; i < 3; i++) {
    int saved = frame->saved[i];
    if (saved == STREAM_UNCHANGED) continue;
    int error = 0;
    if (saved == STREAM_CLOSED) {
      if (close(i) && errno != EBADF) error = errno;
    } else {
      error = stream_replace(saved, i);
      if (!error && frame->flags[i] && fcntl(i, F_SETFD, frame->flags[i]) < 0) error = errno;
      if (error) {
        // A failed restore must not leave a writer pointing at a capture with no reader.
        // Recover the saved stream if its slot is still free, but report the original failure.
        close(i);
        int copy = fcntl(saved, frame->flags[i] & FD_CLOEXEC ? F_DUPFD_CLOEXEC : F_DUPFD, i);
        if (copy != i) {
          if (copy >= 0) close(copy);
          (void)reserve_closed_streams();
        }
      }
      close(saved);
    }
    if (!failure && error) failure = -256 - error;
  }
  return failure;
}

// Save only the descriptors the actions replace.
// Duplicating each one preserves aliases across nested scopes and child writes.
static int32_t stream_install(struct stream_scope *frame, const int *streams) {
  for (int i = 0; i < 3; i++) frame->saved[i] = STREAM_UNCHANGED;
  for (int i = 0; i < 3; i++) {
    if (streams[i] < 0) continue;
    int flags = fcntl(i, F_GETFD);
    if (flags < 0) {
      if (errno != EBADF) return -256 - errno;
      frame->saved[i] = STREAM_CLOSED;
    } else {
      int saved = fcntl(i, F_DUPFD_CLOEXEC, 3);
      if (saved < 0) return -256 - errno;
      frame->saved[i] = saved;
      frame->flags[i] = flags;
    }
    int error = stream_replace(streams[i], i);
    if (error) return -256 - error;
  }
  return 0;
}

static int32_t stream_enter(struct process_grants *grants, char *buffer, uint32_t size,
    struct pipeline_location *where) {
  if (grants->depth == STREAM_DEPTH || grants->stream_generation == INT32_MAX || size > 1048576)
    return -3;
  if (!buffer || size < 5) return -2;
  char *base = buffer + 4;
  char *end = memchr(base, 0, size - 4);
  if (!end) return -2;
  int directory = -1;
  int32_t failure = pipeline_directory(grants->directory, base, &directory);
  if (failure) return failure;

  const int inherited[3] = {-1, -1, -1};
  int streams[3] = {-1, -1, -1};
  int root = directory < 0 ? grants->directory : directory;
  struct pipeline_command item = {.actions = end + 1, .end = buffer + size};
  failure = pipeline_actions(&item, root, grants->writable, NULL, NULL, where);
  if (!failure) failure = pipeline_actions(&item, root, grants->writable, inherited, streams, where);
  if (directory >= 0 && directory != grants->directory) close(directory);

  struct stream_scope *frame = &grants->streams[grants->depth];
  if (!failure) {
    failure = stream_install(frame, streams);
    if (failure) {
      int32_t restore = stream_restore(frame);
      if (restore) failure = restore;
    }
  }
  for (int i = 0; i < 3; i++) if (streams[i] >= 0) close(streams[i]);
  if (failure) return failure;
  grants->depth++;
  frame->id = ++grants->stream_generation;
  return frame->id;
}

// The pipe remains readable after overflow so a guest write cannot raise SIGPIPE in the host.
// The synchronous wait loops observe the first failure and stop the producing groups.
static void *capture_drain(void *data) {
  struct output_scope *scope = data;
  struct pollfd input = {.fd = scope->input, .events = POLLIN};
  char chunk[16384];
  bool closing = false;
  for (;;) {
    bool done = atomic_load(&scope->closing);
    if (done && atomic_load(&scope->failure)) break;
    ssize_t n = read(scope->input, chunk, sizeof chunk);
    if (n < 0) {
      if (errno == EINTR) continue;
      if (errno == EAGAIN) {
        // Give signalled descendants one bounded interval to drop their last writers.
        if (closing) {
          atomic_store(&scope->failure, -256 - EBUSY);
          break;
        }
        int ready = poll(&input, 1, done ? 100 : 20);
        if (ready < 0 && errno == EINTR) continue;
        if (ready >= 0) {
          closing = done && !ready;
          continue;
        }
      }
      atomic_store(&scope->failure, -256 - errno);
      break;
    }
    if (!n) break;
    if (n > scope->limit - scope->used) atomic_store(&scope->failure, -4);
    else if (!atomic_load(&scope->failure)) {
      memcpy(scope->bytes + scope->used, chunk, n);
      scope->used += (int32_t)n;
    }
  }
  return NULL;
}

static int32_t capture_enter(struct process_grants *grants, int32_t limit) {
  if (grants->depth == STREAM_DEPTH || grants->stream_generation == INT32_MAX) return -3;
  struct output_scope *scope = malloc(sizeof *scope + limit);
  if (!scope) return -256 - ENOMEM;
  scope->outer = grants->capture;
  scope->limit = limit;
  scope->used = 0;
  atomic_init(&scope->closing, false);
  atomic_init(&scope->failure, 0);
  int pipe[2] = {-1, -1};
  int error = process_pipe(pipe);
  if (!error) error = pipeline_descriptor(&pipe[0]);
  if (!error) error = pipeline_descriptor(&pipe[1]);
  if (!error && fcntl(pipe[0], F_SETFL, O_NONBLOCK) < 0) error = errno;
  struct stream_scope *frame = &grants->streams[grants->depth];
  int32_t failure = -256 - error;
  if (!error) {
    scope->input = pipe[0];
    const int streams[3] = {-1, pipe[1], -1};
    failure = stream_install(frame, streams);
    if (!failure) {
      error = pthread_create(&scope->thread, NULL, capture_drain, scope);
      if (error) failure = -256 - error;
    }
    if (failure) {
      int32_t restore = stream_restore(frame);
      if (restore) failure = restore;
    }
  }
  if (pipe[1] >= 0) close(pipe[1]);
  if (failure) {
    if (pipe[0] >= 0) close(pipe[0]);
    free(scope);
    return failure;
  }
  grants->capture = frame->capture = scope;
  grants->depth++;
  frame->id = ++grants->stream_generation;
  return frame->id;
}

// Restore stdout before joining so the reader sees EOF after all queued writes.
// A callback may grow its memory, so only use a newly checked buffer on release.
static int32_t stream_leave(struct process_grants *grants, char *buffer) {
  struct stream_scope *frame = &grants->streams[--grants->depth];
  int32_t failure = stream_restore(frame);
  struct output_scope *scope = frame->capture;
  if (!scope) return failure;
  grants->capture = scope->outer;
  frame->capture = NULL;
  atomic_store(&scope->closing, true);
  int error = pthread_join(scope->thread, NULL);
  if (error) return -256 - error;
  close(scope->input);
  if (!failure && buffer) {
    int32_t status = atomic_load(&scope->failure);
    if (!status) status = scope->used;
    memcpy(buffer, &status, 4);
    if (status > 0) memcpy(buffer + 4, scope->bytes, status);
  }
  free(scope);
  return failure;
}

static int32_t capture_request(struct process_grants *grants, wasmtime_caller_t *caller,
    int32_t id, int32_t limit) {
  if (limit < 0 || limit > INT32_MAX - 4) return -2;
  char *buffer = process_buffer(caller, 4 + limit);
  if (!buffer) return -2;
  if (!id) return capture_enter(grants, limit);
  if (!grants->depth) return -2;
  struct stream_scope *frame = &grants->streams[grants->depth - 1];
  if (frame->id != id || !frame->capture || frame->capture->limit != limit) return -2;
  return stream_leave(grants, buffer);
}

static wasm_trap_t *capture_output_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, size_t nresults) {
  (void)nargs; (void)nresults;
  results[0].kind = WASMTIME_I32;
  results[0].of.i32 = capture_request(data, caller, args[0].of.i32, args[1].of.i32);
  return NULL;
}

static int32_t stream_request(struct process_grants *grants, wasmtime_caller_t *caller,
    int32_t id, uint32_t size) {
  if (id) {
    if (size || !grants->depth || grants->streams[grants->depth - 1].id != id) return -2;
    if (grants->streams[grants->depth - 1].capture) return -2;
    return stream_leave(grants, NULL);
  }
  char *buffer = process_buffer(caller, size);
  struct pipeline_location where = {-1, -1, -1};
  int32_t code = stream_enter(grants, buffer, size, &where);
  if (code < 0 && buffer && size >= 4) memcpy(buffer, &where.action, 4);
  return code;
}

static wasm_trap_t *stream_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, size_t nresults) {
  (void)nargs; (void)nresults;
  results[0].kind = WASMTIME_I32;
  results[0].of.i32 = stream_request(data, caller, args[0].of.i32, args[1].of.i32);
  return NULL;
}
