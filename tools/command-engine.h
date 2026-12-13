// Shared WasmGC engine configuration and command entry point.
#include <stdio.h>
#include <stdlib.h>
#include <wasmtime.h>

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
  fwrite(message.data, 1, message.size, stderr);
  fputc('\n', stderr);
  exit(1);
}

static wasm_engine_t *command_engine(void) {
  wasm_config_t *config = wasm_config_new();
  wasmtime_config_wasm_gc_set(config, true);
  wasmtime_config_wasm_custom_page_sizes_set(config, true);
  wasmtime_config_wasm_wide_arithmetic_set(config, true);
  wasmtime_config_wasm_function_references_set(config, true);
  wasmtime_config_wasm_tail_call_set(config, true);
  return wasm_engine_new_with_config(config);
}

// Take ownership of a seekable Wasm file and close it before guest code runs.
static inline wasmtime_module_t *read_command(wasm_engine_t *engine, FILE *file) {
  if (fseek(file, 0, SEEK_END)) { perror("Cannot seek Wasm command"); exit(1); }
  long size = ftell(file);
  rewind(file);
  unsigned char *bytes = size > 0 ? malloc(size) : NULL;
  if (!bytes || fread(bytes, 1, size, file) != (size_t)size) {
    fputs("Cannot read Wasm command\n", stderr);
    exit(1);
  }
  fclose(file);
  wasmtime_module_t *module;
  check(wasmtime_module_new(engine, bytes, size, &module), NULL);
  free(bytes);
  return module;
}

static void run_start(wasmtime_context_t *context, wasmtime_instance_t *instance) {
  wasm_trap_t *trap = NULL;
  wasmtime_extern_t start;
  if (!wasmtime_instance_export_get(context, instance, "_start", 6, &start)
      || start.kind != WASMTIME_EXTERN_FUNC) {
    fputs("Missing command entry point\n", stderr);
    exit(1);
  }
  wasmtime_error_t *error = wasmtime_func_call(context, &start.of.func, NULL, 0, NULL, 0, &trap);
  check(error, trap);
  wasmtime_extern_delete(&start);
}
