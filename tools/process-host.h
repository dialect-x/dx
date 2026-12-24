// Synchronous process adapter for the Linux command host.
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <spawn.h>
#include <unistd.h>
#include <string.h>
#include <sys/wait.h>
#include <sys/mman.h>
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

struct process_grants {
  const char *paths;
  char **env;
};

// Stage stdin before spawning so a child can fill stdout before reading any input.
// The child cannot extend or modify the anonymous file.
static int stage_input(int fd, const char *bytes, size_t size) {
  while (size) {
    ssize_t n = write(fd, bytes, size);
    if (n < 0) {
      if (errno == EINTR) continue;
      return errno;
    }
    if (!n) return EIO;
    bytes += n;
    size -= n;
  }
  if (fcntl(fd, F_ADD_SEALS, F_SEAL_WRITE | F_SEAL_GROW | F_SEAL_SHRINK | F_SEAL_SEAL) < 0 ||
      lseek(fd, 0, SEEK_SET) < 0) return errno;
  return 0;
}

static int32_t launch(char **argv, int32_t limit, const char *input, size_t length,
                      const struct process_grants *grants) {
  bool allowed = false;
  for (const char *p = grants->paths; *p; p += strlen(p) + 1) {
    if (strcmp(argv[0], p) == 0) {
      allowed = true;
      break;
    }
  }
  if (!allowed) return -1;

  int error = 0, source = -1;
  if (input) {
    source = memfd_create("dx-stdin", MFD_CLOEXEC | MFD_ALLOW_SEALING);
    if (source < 0) return -256 - errno;
    error = stage_input(source, input, length);
  }
  int output[2] = {-1, -1};
  if (!error && limit >= 0 && pipe2(output, O_CLOEXEC) < 0) error = errno;
  pid_t child;
  posix_spawn_file_actions_t actions;
  if (!error) {
    error = posix_spawn_file_actions_init(&actions);
    if (!error) {
      // The pipe reader may occupy descriptor zero until we install the child's stdin.
      if (limit >= 0) error = posix_spawn_file_actions_addclose(&actions, output[0]);
      if (!error && source >= 0) {
        error = posix_spawn_file_actions_adddup2(&actions, source, STDIN_FILENO);
        if (!error && source != STDIN_FILENO)
          error = posix_spawn_file_actions_addclose(&actions, source);
      }
      if (!error && limit >= 0) {
        error = posix_spawn_file_actions_adddup2(&actions, output[1], STDOUT_FILENO);
        if (!error && output[1] != STDOUT_FILENO)
          error = posix_spawn_file_actions_addclose(&actions, output[1]);
      }
      if (!error) error = posix_spawn_file_actions_addclosefrom_np(&actions, 3);
      if (!error) error = posix_spawn(&child, argv[0], &actions, NULL, argv, grants->env);
      posix_spawn_file_actions_destroy(&actions);
    }
  }
  if (source >= 0) close(source);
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

static int32_t run_process(wasmtime_caller_t *caller, uint32_t size, int32_t limit,
                           int32_t length, const struct process_grants *grants) {
  if (!grants->paths[0]) return -1;
  if (size > 1048576 || length > INT32_MAX - (int32_t)size) return -3;
  if (!size || limit < -1 || limit > INT32_MAX - 4) return -2;
  wasmtime_extern_t item;
  const char name[] = "dx_process_memory";
  if (!wasmtime_caller_export_get(caller, name, sizeof name - 1, &item)) return -2;
  wasmtime_context_t *context = wasmtime_caller_context(caller);
  char *buffer = NULL;
  if (item.kind == WASMTIME_EXTERN_MEMORY &&
      size + (size_t)(length < 0 ? 0 : length) <= wasmtime_memory_data_size(context, &item.of.memory) &&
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
  return launch(argv, limit, length < 0 ? NULL : buffer + size, length < 0 ? 0 : length, grants);
}

static wasm_trap_t *process_callback(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, size_t nresults) {
  results[0].kind = WASMTIME_I32;
  int32_t limit = args[1].of.i32, length = nargs == 3 ? args[2].of.i32 : -1;
  results[0].of.i32 = nargs == 3 && (length < 0 || limit < 0) ? -2 :
      run_process(caller, (uint32_t)args[0].of.i32, limit, length, data);
  return NULL;
}

static void link_process(wasmtime_linker_t *linker, struct process_grants *grants) {
  wasm_functype_t *type = wasm_functype_new_2_1(
    wasm_valtype_new_i32(), wasm_valtype_new_i32(), wasm_valtype_new_i32());
  check(wasmtime_linker_define_func(linker, "dx_process_v1", 13, "run", 3,
    type, process_callback, grants, NULL), NULL);
  wasm_functype_delete(type);
  type = wasm_functype_new_3_1(wasm_valtype_new_i32(), wasm_valtype_new_i32(),
                               wasm_valtype_new_i32(), wasm_valtype_new_i32());
  check(wasmtime_linker_define_func(linker, "dx_process_v1", 13, "capture", 7,
    type, process_callback, grants, NULL), NULL);
  wasm_functype_delete(type);
}
