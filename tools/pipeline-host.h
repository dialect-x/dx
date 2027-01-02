// A foreground pipeline keeps only the preceding reader and the next pipe in the parent.
enum { PIPELINE_LIMIT = 32, PIPELINE_ARGUMENTS = 4096 };

// Keep private descriptors clear of any standard stream the caller closed.
static int pipeline_descriptor(int *fd) {
  if (*fd > STDERR_FILENO) return 0;
  int replacement = fcntl(*fd, F_DUPFD_CLOEXEC, 3);
  if (replacement < 0) return errno;
  close(*fd);
  *fd = replacement;
  return 0;
}

// Walk from the launcher's directory grant without following symbolic links.
static int32_t pipeline_directory(int root, const char *path, int *directory) {
  if (!*path) return 0;
  if (*path == '/') return -2;
  if (root < 0) return -1;
  char *copy = strdup(path);
  if (!copy) return -256 - ENOMEM;
  int32_t failure = 0;
  char *remaining = copy, *name;
  int parent = root;
  while ((name = strsep(&remaining, "/"))) {
    if (!strcmp(name, "..")) { failure = -1; break; }
    if (!*name || !strcmp(name, ".")) continue;
    int child = openat(parent, name, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    if (child < 0) { failure = -256 - errno; break; }
    if (parent != root) close(parent);
    parent = child;
  }
  free(copy);
  if (parent != root) {
    if (!failure) {
      int error = pipeline_descriptor(&parent);
      if (error) failure = -256 - error;
    }
    if (failure) close(parent);
  }
  if (!failure) *directory = parent;
  return failure;
}

static int pipeline_stage(pid_t *child, char **argv, char **env, int directory, int input, int output) {
  posix_spawn_file_actions_t actions;
  int error = posix_spawn_file_actions_init(&actions);
  if (error) return error;
  if (directory >= 0) {
#if defined(__APPLE__) && __ENVIRONMENT_MAC_OS_X_VERSION_MIN_REQUIRED__ >= 160000
    error = posix_spawn_file_actions_addfchdir(&actions, directory);
#else
    error = posix_spawn_file_actions_addfchdir_np(&actions, directory);
#endif
  }
  if (!error) error = redirect_stream(&actions, input, STDIN_FILENO);
  if (!error) error = redirect_stream(&actions, output, STDOUT_FILENO);
  if (!error) error = redirect_stream(&actions, -1, STDERR_FILENO);
  if (!error) error = spawn_command(child, &actions, argv, env, NULL, PIPELINE_STAGE);
  posix_spawn_file_actions_destroy(&actions);
  return error;
}

static int32_t pipeline_run(char *buffer, uint32_t size, uint32_t count,
                            const struct process_grants *grants) {
  if (count > PIPELINE_LIMIT || size > 1048576) return -3;
  if (!count || !buffer || size <= 4 * count) return -2;
  // Each little-endian word ends one argv vector after the shared NUL-terminated cwd.
  char *cwd = buffer + 4 * count;
  char *end = memchr(cwd, 0, size - 4 * count);
  if (!end) return -2;
  uint32_t start = (uint32_t)(end + 1 - buffer);
  char *storage[PIPELINE_ARGUMENTS + PIPELINE_LIMIT];
  char **stage[PIPELINE_LIMIT], **next = storage;
  size_t room = PIPELINE_ARGUMENTS;
  for (uint32_t i = 0; i < count; i++) {
    uint32_t stop;
    memcpy(&stop, buffer + 4 * i, 4);
    if (stop <= start || stop > size) return -2;
    int32_t used = process_vector(buffer + start, stop - start, next, room, grants);
    if (used < 0) return used;
    stage[i] = next;
    next += used + 1;
    room -= used;
    start = stop;
  }
  if (start != size) return -2;
  int directory = -1;
  int32_t failure = pipeline_directory(grants->directory, cwd, &directory);
  if (failure) return failure;

  // Preflight every grant before spawning and launch all stages before waiting.
  pid_t children[PIPELINE_LIMIT];
  uint32_t started = 0;
  int input = -1;
  while (started < count) {
    int output[2] = {-1, -1};
    int error = 0;
    if (started + 1 < count) {
      error = process_pipe(output);
      if (!error) error = pipeline_descriptor(&output[0]);
      if (!error) error = pipeline_descriptor(&output[1]);
    }
    if (!error) error = pipeline_stage(&children[started], stage[started], grants->env,
                                       directory, input, output[1]);
    if (input >= 0) close(input);
    if (output[1] >= 0) close(output[1]);
    input = output[0];
    if (error) { failure = -256 - error; break; }
    started++;
  }
  if (input >= 0) close(input);
  if (directory >= 0 && directory != grants->directory) close(directory);
  if (failure) {
    for (uint32_t i = 0; i < started; i++) kill(children[i], SIGKILL);
  }
  for (uint32_t i = 0; i < started; i++) {
    int status;
    int32_t code = finish_process(children[i], &status, NULL, 0, 0);
    if (!code) code = process_status(status);
    if (!failure && code < 0) failure = code;
    if (!failure) memcpy(buffer + 4 * i, &code, 4);
  }
  return failure;
}

static wasm_trap_t *pipeline_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, size_t nresults) {
  (void)nargs; (void)nresults;
  uint32_t size = (uint32_t)args[0].of.i32;
  results[0].kind = WASMTIME_I32;
  results[0].of.i32 = pipeline_run(process_buffer(caller, size), size, (uint32_t)args[1].of.i32, data);
  return NULL;
}
