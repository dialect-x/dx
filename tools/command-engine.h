// Shared WasmGC engine configuration and command entry point.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wasmtime.h>

// Accept the same environment names for launcher grants and stage-local edits.
static inline bool environment_name(const char *name, size_t length) {
  return length && (*name < '0' || *name > '9') &&
    strspn(name, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789") == length;
}

static void check(wasmtime_error_t *error, wasm_trap_t *trap) {
  wasm_name_t message;
  if (error) {
    int status;
    if (wasmtime_error_exit_status(error, &status)) exit(status);
    wasmtime_error_message(error, &message);
  } else if (trap) {
    wasm_trap_message(trap, &message);
  } else {
    return;
  }
#ifdef DX_TRACE
  // The script runner has a private channel for offsets.
  // Guest stderr can contain arbitrary bytes and is never parsed by this host.
  wasm_frame_vec_t frames;
  if (trap) wasm_trap_trace(trap, &frames);
  else wasmtime_error_wasm_trace(error, &frames);
  for (size_t i = 0; i < frames.size; i++) {
    dprintf(4, "%zu\n", wasm_frame_module_offset(frames.data[i]));
  }
  wasm_frame_vec_delete(&frames);
#endif
  // Wasmtime can include a terminating NUL in a trap message.
  size_t length = message.size;
  if (length && !message.data[length - 1]) length--;
  fwrite(message.data, 1, length, stderr);
  fputc('\n', stderr);
  exit(1);
}

#if defined(__APPLE__)
#include <unistd.h>

// Wasmtime stores its macOS cache and configuration under the user's Library.
static inline bool native_cache_enabled(void) {
  if (issetugid()) return false;
  const char *home = getenv("HOME");
  const char *cache = getenv("DX_NATIVE_CACHE");
  return home && *home == '/' && (!cache || strcmp(cache, "0"));
}
#elif defined(_GNU_SOURCE)
// Keep empty environments from falling back to the account database.
static inline bool cache_location(const char *name) {
  const char *path = secure_getenv(name);
  if (!path) path = secure_getenv("HOME");
  return path && *path == '/';
}

static inline bool native_cache_enabled(void) {
  const char *cache = secure_getenv("DX_NATIVE_CACHE");
  return (!cache || strcmp(cache, "0")) &&
    cache_location("XDG_CACHE_HOME") && cache_location("XDG_CONFIG_HOME");
}
#endif

static inline bool enable_command_cache(wasm_config_t *config) {
#ifdef WASMTIME_FEATURE_CACHE
  wasmtime_error_t *error = wasmtime_config_cache_config_load(config, NULL);
  if (!error) return true;
  wasmtime_error_delete(error);
#else
  (void)config;
#endif
  return false;
}

static inline wasm_config_t *command_config(bool cache) {
  wasm_config_t *config = wasm_config_new();
  wasmtime_config_wasm_gc_set(config, true);
  wasmtime_config_wasm_memory64_set(config, true);
#ifdef WASMTIME_FEATURE_THREADS
  wasmtime_config_wasm_threads_set(config, true);
  wasmtime_config_shared_memory_set(config, true);
#endif
  wasmtime_config_wasm_custom_page_sizes_set(config, true);
  wasmtime_config_wasm_wide_arithmetic_set(config, true);
  wasmtime_config_wasm_function_references_set(config, true);
  wasmtime_config_wasm_tail_call_set(config, true);
  // A bad cache configuration must not block execution.
  if (cache) enable_command_cache(config);
  return config;
}

static inline wasm_engine_t *command_engine(bool cache) {
  return wasm_engine_new_with_config(command_config(cache));
}

// Take ownership of a seekable Wasm file and close it before guest code runs.
static inline unsigned char *read_command_bytes(FILE *file, size_t *length) {
  if (fseek(file, 0, SEEK_END)) { perror("Cannot seek Wasm command"); exit(1); }
  long size = ftell(file);
  rewind(file);
  unsigned char *bytes = size > 0 ? malloc(size) : NULL;
  if (!bytes || fread(bytes, 1, size, file) != (size_t)size) {
    fputs("Cannot read Wasm command\n", stderr);
    exit(1);
  }
  fclose(file);
  *length = (size_t)size;
  return bytes;
}

static inline wasmtime_module_t *read_command(wasm_engine_t *engine, FILE *file) {
  size_t size;
  unsigned char *bytes = read_command_bytes(file, &size);
  wasmtime_module_t *module;
  check(wasmtime_module_new(engine, bytes, size, &module), NULL);
  free(bytes);
  return module;
}

static inline wasmtime_error_t *call_start(wasmtime_context_t *context, wasmtime_instance_t *instance,
                                           wasm_trap_t **trap) {
  wasmtime_extern_t start;
  if (!wasmtime_instance_export_get(context, instance, "_start", 6, &start)
      || start.kind != WASMTIME_EXTERN_FUNC) {
    fputs("Missing command entry point\n", stderr);
    exit(1);
  }
  wasmtime_error_t *error = wasmtime_func_call(context, &start.of.func, NULL, 0, NULL, 0, trap);
  wasmtime_extern_delete(&start);
  return error;
}

static inline void run_start(wasmtime_context_t *context, wasmtime_instance_t *instance) {
  wasm_trap_t *trap = NULL;
  wasmtime_error_t *error = call_start(context, instance, &trap);
  check(error, trap);
}
