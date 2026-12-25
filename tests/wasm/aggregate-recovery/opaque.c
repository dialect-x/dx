// Supplies a host object to an immutable externref import and verifies its identity.
#include "fixture.h"

int main(int argc, char **argv) {
  if (argc < 3) fail(argv[0], "expected an export and at least one module");
  wasm_config_t *config = wasm_config_new();
  wasmtime_config_wasm_function_references_set(config, true);
  wasmtime_config_wasm_gc_set(config, true);
  wasm_engine_t *engine = wasm_engine_new_with_config(config);
  for (int i = 2; i < argc; ++i) {
    wasmtime_module_t *module = load(engine, argv[i]);
    wasmtime_store_t *store = wasmtime_store_new(engine, NULL, NULL);
    wasmtime_context_t *ctx = wasmtime_store_context(store);
    wasmtime_val_t seed = {.kind = WASMTIME_EXTERNREF};
    if (!wasmtime_externref_new(ctx, argv[i], NULL, &seed.of.externref))
      fail(argv[i], "cannot allocate host reference");
    wasm_globaltype_t *type = wasm_globaltype_new(wasm_valtype_new_externref(), WASM_CONST);
    wasmtime_extern_t binding = {.kind = WASMTIME_EXTERN_GLOBAL};
    check(argv[i], wasmtime_global_new(ctx, type, &seed, &binding.of.global), NULL);
    wasm_globaltype_delete(type);
    wasmtime_instance_t instance;
    wasm_trap_t *trap = NULL;
    wasmtime_error_t *error = wasmtime_instance_new(ctx, module, &binding, 1, &instance, &trap);
    check(argv[i], error, trap);
    wasmtime_extern_t get = field(ctx, &instance, argv[1]);
    if (get.kind != WASMTIME_EXTERN_FUNC) fail(argv[i], "expected a getter");
    wasmtime_val_t result;
    error = wasmtime_func_call(ctx, &get.of.func, NULL, 0, &result, 1, &trap);
    check(argv[i], error, trap);
    if (result.kind != WASMTIME_EXTERNREF || wasmtime_externref_is_null(&result.of.externref) ||
        wasmtime_externref_data(ctx, &result.of.externref) != argv[i])
      fail(argv[i], "lost host identity");
    wasmtime_val_unroot(&result);
    wasmtime_val_unroot(&seed);
    wasmtime_store_delete(store);
    wasmtime_module_delete(module);
  }
  wasm_engine_delete(engine);
  return 0;
}
