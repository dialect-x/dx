// Checks the unmodified binaries with Wasmtime's positional instantiation API.
#include "fixture.h"

// A negative expectation requires a link error before any start effect.
enum { MISSING = -2, INCOMPATIBLE = -1 };
static void link_case(wasm_engine_t *engine, wasmtime_module_t *provider, wasmtime_module_t *guest,
                      const char *path, int expected, const char *const names[]) {
  wasmtime_store_t *store = wasmtime_store_new(engine, NULL, NULL);
  wasmtime_context_t *ctx = wasmtime_store_context(store);
  wasmtime_instance_t host, instance;
  wasm_trap_t *trap = NULL;
  wasmtime_error_t *error = wasmtime_instance_new(ctx, provider, NULL, 0, &host, &trap);
  check("provider", error, trap);
  wasmtime_extern_t bindings[4];
  size_t n = 0;
  for (; names[n]; ++n) {
    if (n == 4) fail(path, "too many imports");
    bindings[n] = field(ctx, &host, names[n]);
  }
  error = wasmtime_instance_new(ctx, guest, bindings, n, &instance, &trap);
  if (trap || expected >= 0) check(path, error, trap);
  if (expected < 0) {
    if (!error) fail(path, "incompatible provider linked");
    wasm_name_t message;
    wasmtime_error_message(error, &message);
    const char *prefix = expected == MISSING ? "expected " : "incompatible import type";
    if (message.size < strlen(prefix) || memcmp(message.data, prefix, strlen(prefix)))
      check(path, error, NULL);
    wasm_name_delete(&message);
    wasmtime_error_delete(error);
  }
  wasmtime_extern_t state = field(ctx, &host, "state");
  if (state.kind != WASMTIME_EXTERN_GLOBAL) fail(path, "expected state global");
  wasmtime_val_t value;
  wasmtime_global_get(ctx, &state.of.global, &value);
  if (value.kind != WASMTIME_I32 || value.of.i32 != (expected < 0 ? 0 : expected))
    fail(path, "unexpected start effects");
  wasmtime_extern_delete(&state);
  for (size_t i = 0; i < n; ++i) wasmtime_extern_delete(&bindings[i]);
  wasmtime_store_delete(store);
}

int main(int argc, char **argv) {
  if (argc != 4) fail(argv[0], "expected provider, duplicate functions and mixed imports");
  wasm_engine_t *engine = wasm_engine_new();
  wasmtime_module_t *host = load(engine, argv[1]);
  wasmtime_module_t *functions = load(engine, argv[2]);
  wasmtime_module_t *mixed = load(engine, argv[3]);
  link_case(engine, host, functions, argv[2], 0, (const char *[]){"share0", "share1", NULL});
  link_case(engine, host, functions, argv[2], MISSING, (const char *[]){NULL});
  link_case(engine, host, functions, argv[2], INCOMPATIBLE, (const char *[]){"share0", "share0", NULL});
  link_case(engine, host, mixed, argv[3], 43, (const char *[]){"slo0", "slo1", "slo2", "done", NULL});
  link_case(engine, host, mixed, argv[3], MISSING, (const char *[]){"slo0", "slo1", "done", NULL});
  link_case(engine, host, mixed, argv[3], INCOMPATIBLE, (const char *[]){"slo0", "slo1", "immutable", "done", NULL});
  link_case(engine, host, mixed, argv[3], INCOMPATIBLE, (const char *[]){"slo0", "slo1", "wrong", "done", NULL});
  wasmtime_module_delete(mixed);
  wasmtime_module_delete(functions);
  wasmtime_module_delete(host);
  wasm_engine_delete(engine);
  return 0;
}
