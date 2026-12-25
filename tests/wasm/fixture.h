// Loads small Wasm fixtures and looks up their exports for native tests.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wasmtime.h>

static void fail(const char *subject, const char *message) {
  fprintf(stderr, "%s: %s\n", subject, message);
  exit(1);
}

static void check(const char *subject, wasmtime_error_t *error, wasm_trap_t *trap) {
  wasm_name_t message;
  if (error) wasmtime_error_message(error, &message);
  else if (trap) wasm_trap_message(trap, &message);
  else return;
  fprintf(stderr, "%s: %.*s\n", subject, (int)message.size, message.data);
  exit(1);
}

static wasmtime_module_t *load(wasm_engine_t *engine, const char *path) {
  FILE *input = fopen(path, "rb");
  if (!input) fail(path, "cannot open fixture");
  unsigned char bytes[8192];
  size_t length = fread(bytes, 1, sizeof bytes, input);
  if (!feof(input) || ferror(input)) fail(path, "incomplete or oversized fixture");
  fclose(input);
  wasmtime_module_t *module;
  check(path, wasmtime_module_new(engine, bytes, length, &module), NULL);
  return module;
}

static wasmtime_extern_t field(wasmtime_context_t *ctx, wasmtime_instance_t *host, const char *name) {
  wasmtime_extern_t value;
  if (!wasmtime_instance_export_get(ctx, host, name, strlen(name), &value))
    fail(name, "missing provider export");
  return value;
}
