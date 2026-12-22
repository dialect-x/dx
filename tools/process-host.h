// Synchronous process adapter for the Linux command host.
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <spawn.h>
#include <unistd.h>
#include <string.h>
#include <sys/wait.h>
#ifndef DX_INSTALLED_HOST
#include "run-paths.h"
#endif

// After posix_spawn returns the argument storage can hold the result.
// Read one byte past the bound to distinguish exact fits from overflow.
static int32_t drain_output(int fd, char *buffer, uint32_t limit) {
  uint32_t used = 0;
  char extra;
  for (;;) {
    ssize_t n = used == limit ? read(fd, &extra, 1)
                             : read(fd, buffer + 4 + used, limit - used);
    if (n < 0) {
      if (errno == EINTR) continue;
      return -256 - errno;
    }
    if (!n) {
      memcpy(buffer, &used, sizeof used);
      return 0;
    }
    if (used == limit) return -4;
    used += n;
  }
}

static int32_t launch(char **argv, int32_t limit, const char *paths) {
#ifdef DX_INSTALLED_HOST
  if (strcmp(argv[0], paths)) return -1;
#else
  bool allowed = false;
  for (const char *p = paths; *p; p += strlen(p) + 1) {
    if (strcmp(argv[0], p) == 0) {
      allowed = true;
      break;
    }
  }
  if (!allowed) return -1;

#endif
  static const char *const names[] = {
#ifdef DX_INSTALLED_HOST
    NULL
#else
#include "env-names.h"
#endif
  };
  char *env[sizeof names / sizeof *names] = {NULL};
  size_t count = 0;
  int error = 0;
  for (size_t i = 0; names[i]; ++i) {
    const char *value = getenv(names[i]);
    if (!value) continue;
    if (asprintf(&env[count], "%s=%s", names[i], value) < 0) {
      error = ENOMEM;
      break;
    }
    count++;
  }
  int output[2] = {-1, -1};
  if (!error && limit >= 0 && pipe2(output, O_CLOEXEC) < 0) error = errno;
  pid_t child;
  posix_spawn_file_actions_t actions;
  if (!error) {
    error = posix_spawn_file_actions_init(&actions);
    if (!error) {
      if (limit >= 0) {
        error = posix_spawn_file_actions_addclose(&actions, output[0]);
        if (!error) error = posix_spawn_file_actions_adddup2(&actions, output[1], STDOUT_FILENO);
        if (!error && output[1] != STDOUT_FILENO)
          error = posix_spawn_file_actions_addclose(&actions, output[1]);
      }
      if (!error) error = posix_spawn_file_actions_addclosefrom_np(&actions, 3);
      if (!error) error = posix_spawn(&child, argv[0], &actions, NULL, argv, env);
      posix_spawn_file_actions_destroy(&actions);
    }
  }
  while (count) free(env[--count]);
  if (output[1] >= 0) close(output[1]);
  if (error) {
    if (output[0] >= 0) close(output[0]);
    return -256 - error;
  }
  int32_t failure = 0;
  if (limit >= 0) {
    failure = drain_output(output[0], argv[0], limit);
    close(output[0]);
    if (failure) kill(child, SIGKILL);
  }
  int status;
  while (waitpid(child, &status, 0) < 0) {
    if (errno != EINTR) return -256 - errno;
  }
  if (failure) return failure;
  if (WIFEXITED(status)) return WEXITSTATUS(status);
  if (WIFSIGNALED(status)) return 256 + WTERMSIG(status);
  return -256 - ECHILD;
}

static int32_t run_process(wasmtime_caller_t *caller, uint32_t size, int32_t limit, const char *paths) {
  if (!paths[0]) return -1;
  if (size > 1048576) return -3;
  if (!size || limit < -1 || limit > INT32_MAX - 4) return -2;
  wasmtime_extern_t item;
  const char name[] = "dx_process_memory";
  if (!wasmtime_caller_export_get(caller, name, sizeof name - 1, &item)) return -2;
  wasmtime_context_t *context = wasmtime_caller_context(caller);
  char *buffer = NULL;
  if (item.kind == WASMTIME_EXTERN_MEMORY &&
      size <= wasmtime_memory_data_size(context, &item.of.memory) &&
      (limit < 0 || (size_t)limit + 4 <= wasmtime_memory_data_size(context, &item.of.memory))) {
    buffer = (char *)wasmtime_memory_data(context, &item.of.memory);
  }
  wasmtime_extern_delete(&item);
  if (!buffer || buffer[0] != '/' || buffer[size - 1] != 0) return -2;
  char *argv[4097];
  size_t count = 0;
  for (size_t i = 0; i < size; i += strlen(buffer + i) + 1) {
    if (count == 4096) return -3;
    argv[count++] = buffer + i;
  }
  argv[count] = NULL;
  return launch(argv, limit, paths);
}

static wasm_trap_t *process_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, size_t nresults) {
  results[0].kind = WASMTIME_I32;
  results[0].of.i32 = run_process(caller, (uint32_t)args[0].of.i32, args[1].of.i32, data);
  return NULL;
}

static void link_process(wasmtime_linker_t *linker, char *paths) {
  wasm_functype_t *type = wasm_functype_new_2_1(
    wasm_valtype_new_i32(), wasm_valtype_new_i32(), wasm_valtype_new_i32());
  check(wasmtime_linker_define_func(linker, "dx_process_v1", 13, "run", 3,
    type, process_callback, paths, NULL), NULL);
  wasm_functype_delete(type);
}
