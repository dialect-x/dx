// Runs one UTF-8 transformation in a fresh process with no host imports.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wasmtime.h>

enum { PAGE = 65536, MODULE_LIMIT = 1024 * 1024, FUEL = 100000000 };

static void fail(const char *message) {
  fprintf(stderr, "%s\n", message);
  exit(1);
}

static bool named(const wasm_name_t *name, const char *s) {
  return name->size == strlen(s) && !memcmp(name->data, s, name->size);
}

static bool one_i32(const wasm_valtype_vec_t *types) {
  if (types->size != 1) return false;
  wasmtime_valtype_t type;
  wasmtime_valtype_new(types->data[0], &type);
  bool ok = type.kind == WASMTIME_VALTYPE_KIND_I32;
  wasmtime_valtype_delete(&type);
  return ok;
}

// Instantiation can already execute a start function.
static void inspect(wasmtime_module_t *module) {
  wasm_importtype_vec_t imports;
  wasmtime_module_imports(module, &imports);
  if (imports.size) fail("Extension imports denied");
  wasm_importtype_vec_delete(&imports);

  wasm_exporttype_vec_t exports;
  wasmtime_module_exports(module, &exports);
  bool entry = false, buffer = false;
  for (size_t i = 0; i < exports.size; ++i) {
    const wasm_name_t *name = wasm_exporttype_name(exports.data[i]);
    const wasm_externtype_t *type = wasm_exporttype_type(exports.data[i]);
    if (named(name, "transform")) {
      const wasm_functype_t *fn = wasm_externtype_as_functype_const(type);
      entry = fn && one_i32(wasm_functype_params(fn)) && one_i32(wasm_functype_results(fn));
    } else if (named(name, "memory")) {
      const wasm_memorytype_t *mem = wasm_externtype_as_memorytype_const(type);
      uint64_t max;
      buffer = mem && !wasmtime_memorytype_is64(mem) && !wasmtime_memorytype_isshared(mem)
        && wasmtime_memorytype_page_size(mem) == PAGE && wasmtime_memorytype_minimum(mem) == 1
        && wasmtime_memorytype_maximum(mem, &max) && max == 1;
    } else fail("Unexpected extension export");
  }
  wasm_exporttype_vec_delete(&exports);
  if (!entry) fail("Expected transform(i32) -> i32");
  if (!buffer) fail("Expected one fixed memory page");
}

static void check(wasmtime_error_t *error, wasm_trap_t *trap) {
  if (error) fail("Extension runtime error");
  if (trap) {
    wasmtime_trap_code_t code;
    if (wasmtime_trap_code(trap, &code) && code == WASMTIME_TRAP_CODE_OUT_OF_FUEL)
      fail("Extension exhausted fuel");
    fail("Extension trapped");
  }
}

// Check the input and output bytes directly because some decoders replace malformed sequences.
static bool valid_utf8(const uint8_t *bytes, size_t length) {
  for (size_t i = 0; i < length;) {
    uint8_t lead = bytes[i++];
    if (lead < 0x80) continue;
    size_t tails = lead < 0xe0 ? 1 : lead < 0xf0 ? 2 : 3;
    if (lead < 0xc2 || lead > 0xf4 || tails > length - i) return false;
    // The second byte rules exclude overlong encodings, surrogates and values above U+10FFFF.
    uint8_t second = bytes[i];
    if ((lead == 0xe0 && second < 0xa0) || (lead == 0xed && second >= 0xa0) ||
        (lead == 0xf0 && second < 0x90) || (lead == 0xf4 && second >= 0x90)) return false;
    for (size_t j = 0; j < tails; ++j) {
      if ((bytes[i++] & 0xc0) != 0x80) return false;
    }
  }
  return true;
}

int main(int argc, char **argv) {
  if (argc != 2) fail("Usage: extension-host FILE.wasm");
  FILE *file = fopen(argv[1], "rb");
  if (!file) fail("Cannot open extension");
  static uint8_t bytes[MODULE_LIMIT + 1];
  size_t size = fread(bytes, 1, sizeof bytes, file);
  if (ferror(file) || size > MODULE_LIMIT) fail("Invalid extension size");
  fclose(file);

  wasm_config_t *config = wasm_config_new();
  wasmtime_config_wasm_gc_set(config, true);
  wasmtime_config_wasm_function_references_set(config, true);
  wasmtime_config_wasm_tail_call_set(config, true);
  wasmtime_config_consume_fuel_set(config, true);
  wasm_engine_t *engine = wasm_engine_new_with_config(config);
  wasmtime_module_t *module;
  if (wasmtime_module_new(engine, bytes, size, &module)) fail("Invalid Wasm module");
  inspect(module);

  size_t count = fread(bytes, 1, PAGE + 1, stdin);
  if (ferror(stdin) || count > PAGE) fail("Invalid input length");
  if (!valid_utf8(bytes, count)) fail("Invalid UTF-8 input");

  wasmtime_store_t *store = wasmtime_store_new(engine, NULL, NULL);
  // This limit also applies to the GC heap, independently of the fixed I/O page.
  wasmtime_store_limiter(store, 16 * 1024 * 1024, 0, 1, 0, 1);
  wasmtime_context_t *ctx = wasmtime_store_context(store);
  check(wasmtime_context_set_fuel(ctx, FUEL), NULL);
  wasmtime_instance_t instance;
  wasm_trap_t *trap = NULL;
  wasmtime_error_t *error = wasmtime_instance_new(ctx, module, NULL, 0, &instance, &trap);
  check(error, trap);
  wasmtime_extern_t memory, transform;
  if (!wasmtime_instance_export_get(ctx, &instance, "memory", 6, &memory)
      || !wasmtime_instance_export_get(ctx, &instance, "transform", 9, &transform))
    fail("Missing extension export");
  uint8_t *data = wasmtime_memory_data(ctx, &memory.of.memory);
  memcpy(data, bytes, count);
  wasmtime_val_t arg = {.kind = WASMTIME_I32, .of.i32 = (int32_t)count}, result;
  error = wasmtime_func_call(ctx, &transform.of.func, &arg, 1, &result, 1, &trap);
  check(error, trap);
  int32_t length = result.of.i32;
  if (length < 0 || length > PAGE) fail("Invalid output length");
  if (!valid_utf8(data, length)) fail("Invalid UTF-8 output");
  if (fwrite(data, 1, length, stdout) != (size_t)length || fflush(stdout)) fail("Output failed");
  wasmtime_extern_delete(&transform);
  wasmtime_extern_delete(&memory);
  wasmtime_store_delete(store);
  wasmtime_module_delete(module);
  wasm_engine_delete(engine);
  return 0;
}
