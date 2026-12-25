// Checks opaque host identity in globals, aggregate fields and table initializers.
#include "fixture.h"

static void expect_seed(wasmtime_context_t *ctx, const char *path, wasmtime_val_t *value) {
  if (value->kind != WASMTIME_EXTERNREF || wasmtime_externref_is_null(&value->of.externref) ||
      wasmtime_externref_data(ctx, &value->of.externref) != path)
    fail(path, "lost host identity");
  wasmtime_val_unroot(value);
}

static void verify(wasm_engine_t *engine, char *path, const char *entry) {
  bool full = !strcmp(entry, "local");
  bool indexed = full || !strcmp(entry, "read");
  wasmtime_module_t *module = load(engine, path);
  wasmtime_store_t *store = wasmtime_store_new(engine, NULL, NULL);
  wasmtime_context_t *ctx = wasmtime_store_context(store);
  wasmtime_val_t seed = {.kind = WASMTIME_EXTERNREF}, empty = {.kind = WASMTIME_EXTERNREF};
  if (!wasmtime_externref_new(ctx, path, NULL, &seed.of.externref))
    fail(path, "cannot allocate host reference");
  wasmtime_externref_set_null(&empty.of.externref);
  wasm_importtype_vec_t imports;
  wasmtime_module_imports(module, &imports);
  size_t count = indexed ? 2 : 1;
  if (imports.size != count) fail(path, "unexpected import count");
  wasmtime_extern_t bindings[2];
  // Recovery can put the table before the seed, whose exact reference type must be preserved.
  for (size_t i = 0; i < imports.size; ++i) {
    const wasm_externtype_t *type = wasm_importtype_type(imports.data[i]);
    if (wasm_externtype_kind(type) == WASM_EXTERN_GLOBAL) {
      bindings[i].kind = WASMTIME_EXTERN_GLOBAL;
      check(path, wasmtime_global_new(ctx, wasm_externtype_as_globaltype_const(type),
                                     &seed, &bindings[i].of.global), NULL);
    } else if (wasm_externtype_kind(type) == WASM_EXTERN_TABLE) {
      bindings[i].kind = WASMTIME_EXTERN_TABLE;
      check(path, wasmtime_table_new(ctx, wasm_externtype_as_tabletype_const(type),
                                    &empty, &bindings[i].of.table), NULL);
    } else fail(path, "unexpected import");
  }
  wasm_importtype_vec_delete(&imports);
  wasmtime_instance_t instance;
  wasm_trap_t *trap = NULL;
  wasmtime_error_t *error = wasmtime_instance_new(ctx, module, bindings, count, &instance, &trap);
  check(path, error, trap);
  wasmtime_extern_t read = field(ctx, &instance, full ? "read" : entry);
  wasmtime_val_t index = {.kind = WASMTIME_I32, .of.i32 = 1}, result;
  if (read.kind != WASMTIME_EXTERN_FUNC) fail(path, "expected a getter");
  error = wasmtime_func_call(ctx, &read.of.func, indexed ? &index : NULL, indexed ? 1 : 0, &result, 1, &trap);
  check(path, error, trap);
  expect_seed(ctx, path, &result);
  if (full) {
    wasmtime_extern_t local = field(ctx, &instance, "local");
    if (local.kind != WASMTIME_EXTERN_TABLE) fail(path, "expected local table");
    for (int i = 0; i < 2; ++i) {
      wasmtime_extern_t op = field(ctx, &instance, i ? "reset" : "copy");
      if (op.kind != WASMTIME_EXTERN_FUNC) fail(path, "expected a table operation");
      // The preceding copy also wrote slot one, so clear it before testing the passive segment.
      if (i) check(path, wasmtime_table_set(ctx, &local.of.table, 1, &empty), NULL);
      error = wasmtime_func_call(ctx, &op.of.func, NULL, 0, NULL, 0, &trap);
      check(path, error, trap);
      if (!wasmtime_table_get(ctx, &local.of.table, i, &result)) fail(path, "missing entry");
      expect_seed(ctx, path, &result);
    }
  }
  wasmtime_val_unroot(&seed);
  wasmtime_store_delete(store);
  wasmtime_module_delete(module);
}

int main(int argc, char **argv) {
  if (argc < 3) fail(argv[0], "expected an export or local table check and at least one module");
  wasm_config_t *config = wasm_config_new();
  wasmtime_config_wasm_function_references_set(config, true);
  wasmtime_config_wasm_gc_set(config, true);
  wasm_engine_t *engine = wasm_engine_new_with_config(config);
  for (int i = 2; i < argc; ++i) verify(engine, argv[i], argv[1]);
  wasm_engine_delete(engine);
  return 0;
}
