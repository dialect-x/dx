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

static int32_t stream_request(struct process_grants *grants, wasmtime_caller_t *caller,
    int32_t id, uint32_t size) {
  if (id) {
    if (size || !grants->depth || grants->streams[grants->depth - 1].id != id) return -2;
    return stream_restore(&grants->streams[--grants->depth]);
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
