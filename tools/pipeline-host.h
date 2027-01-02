// A foreground pipeline keeps only the preceding reader and the next pipe between stages.
#include <sys/stat.h>
enum { PIPELINE_LIMIT = 32, PIPELINE_ARGUMENTS = 4096 };
_Static_assert(PIPELINE_LIMIT <= 32, "Each captured stage needs one bit in the completion mask");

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

struct pipeline_command {
  char **argv;
  char *env, *actions, *end;
};

struct pipeline_location {
  int32_t command, edit, action;
};

enum { PIPELINE_EDITS = 128, PIPELINE_ACTIONS = 128 };
enum { STREAM_READ = 1, STREAM_WRITE, STREAM_APPEND, STREAM_DUPLICATE, STREAM_INPUT };

static int32_t pipeline_edits(const struct pipeline_command *item, struct pipeline_location *where) {
  int32_t index = 0;
  for (char *p = item->env; p < item->actions;) {
    where->edit = index++;
    if (where->edit == PIPELINE_EDITS) return -3;
    char *end = memchr(p, 0, item->actions - p);
    if (!end || !environment_name(p, strcspn(p, "="))) return -2;
    p = end + 1;
  }
  where->edit = -1;
  return 0;
}

// Each stage starts with the launcher's snapshot and owns only the pointer array.
// A bare name removes the variable and a trailing equals sign sets an empty value.
static char **pipeline_environment(const struct pipeline_command *item, char **base) {
  size_t count = 0;
  while (base[count]) count++;
  char **env = calloc(count + PIPELINE_EDITS + 1, sizeof *env);
  if (!env) return NULL;
  memcpy(env, base, count * sizeof *env);
  for (char *p = item->env; p < item->actions; p += strlen(p) + 1) {
    size_t length = strcspn(p, "="), kept = 0;
    for (size_t i = 0; i < count; i++) {
      if (strncmp(env[i], p, length) || env[i][length] != '=') env[kept++] = env[i];
    }
    if (p[length]) env[kept++] = p;
    count = kept;
  }
  env[count] = NULL;
  return env;
}

// Check the path without creating a file during preflight.
// An earlier action can create a missing input, so open it only when launching its stage.
static int32_t pipeline_file(int root, char *path, int mode, bool writable, int *result) {
  if (!*path || *path == '/') return -2;
  if (root < 0 || (mode != STREAM_READ && !writable)) return -1;
  char *slash = strrchr(path, '/');
  char *name = slash ? slash + 1 : path;
  if (!*name || !strcmp(name, ".")) return -2;
  if (!strcmp(name, "..")) return -1;
  int parent = root;
  if (slash) {
    *slash = 0;
    int32_t failure = pipeline_directory(root, path, &parent);
    *slash = '/';
    if (failure) return failure;
  }

  struct stat info;
  int32_t failure = 0;
  if (!result) {
    if (fstatat(parent, name, &info, AT_SYMLINK_NOFOLLOW) < 0) {
      if (errno != ENOENT) failure = -256 - errno;
    } else if (!S_ISREG(info.st_mode)) failure = -1;
  } else {
    int flags = mode == STREAM_READ ? O_RDONLY :
      O_WRONLY | O_CREAT | (mode == STREAM_APPEND ? O_APPEND : O_TRUNC);
    int fd = openat(parent, name, flags | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK, 0666);
    if (fd < 0) failure = -256 - errno;
    else {
      if (fstat(fd, &info) < 0) failure = -256 - errno;
      else if (!S_ISREG(info.st_mode)) failure = -1;
      else if (fcntl(fd, F_SETFL, mode == STREAM_APPEND ? O_APPEND : 0) < 0) failure = -256 - errno;
      else {
        int error = pipeline_descriptor(&fd);
        if (error) failure = -256 - error;
      }
      if (failure) close(fd);
      else *result = fd;
    }
  }
  if (parent != root) close(parent);
  return failure;
}

// Keep at most one private descriptor for each stream, even after repeated replacements.
// Duplicating the current descriptor preserves its open file offset across later actions.
static int32_t pipeline_actions(const struct pipeline_command *item, int root, bool writable,
    const int *pipes, int *streams, struct pipeline_location *where) {
  int32_t index = 0;
  for (char *p = item->actions; p < item->end;) {
    where->action = index++;
    if (where->action == PIPELINE_ACTIONS) return -3;
    if (item->end - p < 3) return -2;
    unsigned mode = (unsigned char)*p++, target = (unsigned char)*p++;
    if (mode < STREAM_READ || mode > STREAM_INPUT || target > 2) return -2;
    int fd = -1;
    if (mode == STREAM_INPUT) {
      if (target != STDIN_FILENO || item->end - p < 4) return -2;
      uint32_t size;
      memcpy(&size, p, sizeof size);
      p += sizeof size;
      if (size > (size_t)(item->end - p)) return -2;
      if (streams) {
        int error = stage_input(&fd, p, size);
        if (!error) error = pipeline_descriptor(&fd);
        if (error) {
          if (fd >= 0) close(fd);
          return -256 - error;
        }
      }
      p += size;
    } else if (mode == STREAM_DUPLICATE) {
      unsigned source = (unsigned char)*p++;
      if (source > 2) return -2;
      if (!streams) continue;
      int from = streams[source] < 0 ? pipes[source] : streams[source];
      if (from < 0) {
        // A private reservation for a closed standard stream cannot be duplicated.
        from = (int)source;
        int flags = fcntl(from, F_GETFD);
        if (flags < 0) return -256 - errno;
        if (flags & FD_CLOEXEC) return -256 - EBADF;
      }
      fd = fcntl(from, F_DUPFD_CLOEXEC, 3);
      if (fd < 0) return -256 - errno;
    } else {
      char *end = memchr(p, 0, item->end - p);
      if (!end) return -2;
      int32_t failure = pipeline_file(root, p, mode, writable, streams ? &fd : NULL);
      if (failure) return failure;
      p = end + 1;
    }
    if (streams) {
      if (streams[target] >= 0) close(streams[target]);
      streams[target] = fd;
    }
  }
  where->action = -1;
  return 0;
}

// The ordinary launcher and the terminal job launcher share the exact same stage setup.
struct pipeline_launch {
  pid_t children[PIPELINE_LIMIT];
  uint32_t started;
  int32_t timeout;
  int64_t deadline;
  int (*spawn)(void *context, pid_t *pid, char **argv, char **env, int directory, const int *streams);
  void *context;
};

static int pipeline_spawn(const posix_spawnattr_t *attributes, pid_t *child, char **argv, char **env,
    int directory, const int *streams, bool grouped) {
  posix_spawn_file_actions_t actions;
  int error = posix_spawn_file_actions_init(&actions);
  if (!error) {
    if (directory >= 0) {
#if defined(__APPLE__) && __ENVIRONMENT_MAC_OS_X_VERSION_MIN_REQUIRED__ >= 160000
      error = posix_spawn_file_actions_addfchdir(&actions, directory);
#else
      error = posix_spawn_file_actions_addfchdir_np(&actions, directory);
#endif
    }
    for (int i = 0; !error && i < 3; i++)
      error = redirect_stream(&actions, streams[i], i);
    if (!error) {
      if (attributes) error = posix_spawn(child, argv[0], &actions, attributes, argv, env);
      else error = spawn_command(child, &actions, argv, env, NULL, PIPELINE_STAGE | (grouped ? PRIVATE_GROUP : 0));
    }
    posix_spawn_file_actions_destroy(&actions);
  }
  return error;
}

static int32_t pipeline_stage(struct pipeline_launch *launch, const struct pipeline_command *item,
    const struct process_grants *grants, int directory, int input, int output,
    struct pipeline_location *where) {
  const int pipes[3] = {input, output, -1};
  int streams[3] = {-1, -1, -1};
  int root = directory >= 0 ? directory : grants->directory;
  char **env = grants->env;
  if (item->env != item->actions) {
    env = pipeline_environment(item, grants->env);
    if (!env) return -256 - ENOMEM;
  }
  int32_t failure = pipeline_actions(item, root, grants->writable, pipes, streams, where);
  if (!failure) {
    int selected[3];
    for (int i = 0; i < 3; i++) selected[i] = streams[i] < 0 ? pipes[i] : streams[i];
    pid_t *child = &launch->children[launch->started];
    int error = launch->spawn ? launch->spawn(launch->context, child, item->argv, env, directory, selected)
                              : pipeline_spawn(NULL, child, item->argv, env, directory, selected, launch->deadline || grants->capture);
    if (error) failure = -256 - error;
  }
  if (env != grants->env) free(env);
  for (int i = 0; i < 3; i++) if (streams[i] >= 0) close(streams[i]);
  return failure;
}

static int32_t pipeline_start(struct pipeline_launch *launch, char *buffer, uint32_t size, uint32_t count,
    const struct process_grants *grants, bool extended, int *capture,
    struct pipeline_location *where) {
  if (count > PIPELINE_LIMIT || size > 1048576) return -3;
  uint32_t width = extended ? 12 : 4;
  if (!count || !buffer || size <= width * count) return -2;
  char *cwd = buffer + width * count;
  char *end = memchr(cwd, 0, size - width * count);
  if (!end) return -2;
  uint32_t start = (uint32_t)(end + 1 - buffer);
  char *storage[PIPELINE_ARGUMENTS + PIPELINE_LIMIT], **next = storage;
  struct pipeline_command stages[PIPELINE_LIMIT];
  size_t room = PIPELINE_ARGUMENTS;
  for (uint32_t i = 0; i < count; i++) {
    where->command = (int32_t)i;
    // The original request ends each argv vector with a single offset.
    // A typed stage also carries the ends of the environment edits and stream actions.
    uint32_t bounds[3];
    memcpy(bounds, buffer + width * i, width);
    if (!extended) bounds[2] = bounds[1] = bounds[0];
    if (bounds[0] <= start || bounds[0] > bounds[1] || bounds[1] > bounds[2] || bounds[2] > size) return -2;
    int32_t used = process_vector(buffer + start, bounds[0] - start, next, room, grants);
    if (used < 0) return used;
    stages[i] = (struct pipeline_command){next, buffer + bounds[0], buffer + bounds[1], buffer + bounds[2]};
    int32_t failure = pipeline_edits(&stages[i], where);
    if (failure) return failure;
    next += used + 1;
    room -= used;
    start = bounds[2];
  }
  if (start != size) return -2;
  where->command = -1;
  int directory = -1;
  int32_t failure = pipeline_directory(grants->directory, cwd, &directory);
  if (failure) return failure;

  // Validate every action before launching or creating files, then start all stages before waiting.
  int root = directory >= 0 ? directory : grants->directory;
  for (uint32_t i = 0; i < count; i++) {
    where->command = (int32_t)i;
    failure = pipeline_actions(&stages[i], root, grants->writable, NULL, NULL, where);
    if (failure) break;
  }
  if (!failure && (launch->timeout || grants->capture)) {
    where->command = -1;
    failure = process_group_check();
  }
  if (!failure && launch->timeout) {
    struct timespec start;
    if (clock_gettime(CLOCK_MONOTONIC, &start) < 0) failure = -256 - errno;
    else launch->deadline = process_deadline(start, launch->timeout);
  }
  int input = -1;
  while (!failure && launch->started < count) {
    if (launch->deadline || grants->capture) {
      int ms = process_wait_ms(launch->deadline, grants->capture);
      if (ms < 0) { failure = ms; break; }
    }
    where->command = (int32_t)launch->started;
    int output[2] = {-1, -1};
    if (launch->started + 1 < count || capture) {
      int error = process_pipe(output);
      if (!error) error = pipeline_descriptor(&output[0]);
      if (!error) error = pipeline_descriptor(&output[1]);
      if (error) failure = -256 - error;
    }
    if (!failure) failure = pipeline_stage(launch, &stages[launch->started], grants, directory,
                                            input, output[1], where);
    if (input >= 0) close(input);
    if (output[1] >= 0) close(output[1]);
    input = output[0];
    if (!failure) launch->started++;
  }
  // A suspended launch cannot drain its pipe until the caller hands over the terminal.
  if (!failure && capture) *capture = input;
  else if (input >= 0) close(input);
  if (directory >= 0 && directory != grants->directory) close(directory);
  return failure;
}

static int32_t pipeline_run(char *buffer, uint32_t size, uint32_t count,
    const struct process_grants *grants, bool extended, int32_t limit, int32_t timeout,
    struct pipeline_location *where) {
  struct pipeline_launch launch = {.timeout = timeout};
  const struct output_scope *scope = grants->capture;
  int output = -1;
  int32_t failure = pipeline_start(&launch, buffer, size, count, grants, extended,
                                   limit < 0 ? NULL : &output, where);
  struct capture_watch watch = {.scope = scope, .leaders = launch.children, .count = launch.started};
  if (output >= 0) {
    failure = drain_output(output, -1, buffer + 4 * count, (uint32_t)limit, -1, launch.deadline, &watch);
    close(output);
  }
  if (launch.deadline || scope) {
    for (uint32_t i = 0; !failure && i < launch.started; i++) {
      failure = process_wait_exit(launch.children[i], launch.deadline, &watch);
      if (failure) where->command = (int32_t)i;
    }
    if (failure == -5) where->command = -1;
  }
  // Close the lifetime of every private group before releasing any of its leaders.
  if (failure) {
    for (uint32_t i = 0; i < launch.started; i++) {
      if (launch.deadline || scope) kill(-launch.children[i], SIGKILL);
      kill(launch.children[i], SIGKILL);
    }
  }
  for (uint32_t i = 0; i < launch.started; i++) {
    int status;
    int32_t code = finish_process(launch.children[i], &status, NULL, 0, 0, NULL);
    if (!code) code = process_status(status);
    if (!failure && code < 0) {
      where->command = (int32_t)i;
      failure = code;
    }
    if (!failure) memcpy(buffer + 4 * i, &code, 4);
  }
  return failure;
}

static void pipeline_failure(char *buffer, uint32_t size, struct pipeline_location where) {
  if (buffer && size >= 12) {
    memcpy(buffer, &where.command, 4);
    memcpy(buffer + 4, &where.edit, 4);
    memcpy(buffer + 8, &where.action, 4);
  }
}

// The output frame follows one status per stage and can exceed the input request.
static int32_t pipeline_capacity(wasmtime_caller_t *caller, uint32_t count, int32_t limit) {
  if (count > PIPELINE_LIMIT) return -3;
  if (limit < 0 || limit > INT32_MAX - 4 * ((int32_t)count + 1) ||
      !process_buffer(caller, 4 * (count + 1) + (uint32_t)limit)) return -2;
  return 0;
}

enum pipeline_kind { PIPELINE_ARGV, PIPELINE_TYPED, PIPELINE_CAPTURE, PIPELINE_TIMED };

static wasm_trap_t *pipeline_request(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, wasmtime_val_t *results, enum pipeline_kind kind) {
  uint32_t size = (uint32_t)args[0].of.i32;
  uint32_t count = (uint32_t)args[1].of.i32;
  bool extended = kind != PIPELINE_ARGV;
  char *buffer = process_buffer(caller, size);
  struct pipeline_location where = {-1, -1, -1};
  int32_t code = 0, limit = -1, timeout = 0;
  if (kind == PIPELINE_TIMED) {
    timeout = args[3].of.i32;
    if (timeout <= 0 || args[2].of.i32 < -1) code = -2;
  }
  if (!code && (kind == PIPELINE_CAPTURE || kind == PIPELINE_TIMED)) {
    limit = args[2].of.i32;
    if (kind == PIPELINE_CAPTURE || limit != -1) code = pipeline_capacity(caller, count, limit);
  }
  if (!code) code = pipeline_run(buffer, size, count, data, extended, limit, timeout, &where);
  if (extended && code < 0) pipeline_failure(buffer, size, where);
  results[0].kind = WASMTIME_I32;
  results[0].of.i32 = code;
  return NULL;
}

static wasm_trap_t *pipeline_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, size_t nresults) {
  (void)nargs; (void)nresults;
  return pipeline_request(data, caller, args, results, PIPELINE_ARGV);
}

static wasm_trap_t *stage_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, size_t nresults) {
  (void)nargs; (void)nresults;
  return pipeline_request(data, caller, args, results, PIPELINE_TYPED);
}

static wasm_trap_t *timed_pipeline_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, size_t nresults) {
  (void)nargs; (void)nresults;
  return pipeline_request(data, caller, args, results, PIPELINE_TIMED);
}

static wasm_trap_t *capture_stage_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, size_t nresults) {
  (void)nargs; (void)nresults;
  return pipeline_request(data, caller, args, results, PIPELINE_CAPTURE);
}
