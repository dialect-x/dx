// Executes an import-free dX test table and streams JSON results to the dX reporter.
#include "command-engine.h"
#include <inttypes.h>
#include <string.h>

static void require(bool valid) {
  if (!valid) {
    fputs("Invalid dX test ABI\n", stderr);
    exit(1);
  }
}

static const char *reason(wasm_trap_t *trap) {
  wasmtime_trap_code_t code;
  if (!wasmtime_trap_code(trap, &code)) return "WebAssembly trap";
  switch (code) {
    case WASMTIME_TRAP_CODE_UNREACHABLE_CODE_REACHED: return "unreachable";
    case WASMTIME_TRAP_CODE_STACK_OVERFLOW: return "Maximum call stack size exceeded";
    case WASMTIME_TRAP_CODE_INTEGER_DIVISION_BY_ZERO: return "divide by zero";
    case WASMTIME_TRAP_CODE_INTEGER_OVERFLOW: return "divide result unrepresentable";
    case WASMTIME_TRAP_CODE_BAD_CONVERSION_TO_INTEGER: return "float unrepresentable in integer range";
    case WASMTIME_TRAP_CODE_MEMORY_OUT_OF_BOUNDS: return "memory access out of bounds";
    case WASMTIME_TRAP_CODE_ARRAY_OUT_OF_BOUNDS: return "array element access out of bounds";
    case WASMTIME_TRAP_CODE_TABLE_OUT_OF_BOUNDS: return "table index is out of bounds";
    case WASMTIME_TRAP_CODE_NULL_REFERENCE: return "dereferencing a null pointer";
    case WASMTIME_TRAP_CODE_CAST_FAILURE: return "illegal cast";
    default: return "WebAssembly trap";
  }
}

// Four hex digits per UTF-16 unit preserve unpaired surrogates through strict JSON readers.
static void text(wasmtime_context_t *ctx, wasmtime_val_t *value) {
  wasmtime_arrayref_t array;
  require(value->kind == WASMTIME_ANYREF && !wasmtime_anyref_is_null(&value->of.anyref) &&
          wasmtime_anyref_as_array(ctx, &value->of.anyref, &array));
  uint32_t length;
  check(wasmtime_arrayref_len(ctx, &array, &length), NULL);
  for (uint32_t i = 0; i < length; i++) {
    wasmtime_val_t unit;
    check(wasmtime_arrayref_get(ctx, &array, i, &unit), NULL);
    require(unit.kind == WASMTIME_I32);
    printf("%04x", (unsigned)(uint16_t)unit.of.i32);
  }
  wasmtime_arrayref_unroot(&array);
}

// Send signed bit patterns so the reporter can format floats independently of the host locale.
static void operand(wasmtime_context_t *ctx, const char *kind, wasmtime_val_t *value) {
  int32_t word;
  int64_t wide;
  if (!strcmp(kind, "text") || !strcmp(kind, "validation")) {
    text(ctx, value);
  } else if (!strcmp(kind, "bool")) {
    require(value->kind == WASMTIME_I32);
    fputs(value->of.i32 ? "true" : "false", stdout);
  } else if (!strcmp(kind, "f32")) {
    require(value->kind == WASMTIME_F32);
    memcpy(&word, &value->of.f32, sizeof word);
    printf("%" PRId32, word);
  } else if (!strcmp(kind, "f64")) {
    require(value->kind == WASMTIME_F64);
    memcpy(&wide, &value->of.f64, sizeof wide);
    printf("%" PRId64, wide);
  } else if (value->kind == WASMTIME_I32) {
    printf("%" PRId32, value->of.i32);
  } else {
    require(value->kind == WASMTIME_I64);
    printf("%" PRId64, value->of.i64);
  }
}

static bool comparison(wasmtime_context_t *ctx, wasmtime_instance_t *instance) {
  const char *names[] = {"i32", "i64", "f32", "f64", "bool", "text"};
  for (size_t i = 0; i < sizeof names / sizeof *names; i++) {
    char name[32];
    snprintf(name, sizeof name, "dx.failure:%s", names[i]);
    wasmtime_extern_t reader;
    if (!wasmtime_instance_export_get(ctx, instance, name, strlen(name), &reader)) continue;
    require(reader.kind == WASMTIME_EXTERN_FUNC);
    wasmtime_val_t values[3];
    wasm_trap_t *trap = NULL;
    wasmtime_error_t *error = wasmtime_func_call(ctx, &reader.of.func, NULL, 0, values, 3, &trap);
    check(error, trap);
    wasmtime_extern_delete(&reader);
    require(values[0].kind == WASMTIME_I32);
    int tag = values[0].of.i32;
    if (tag) {
      bool validation = tag == 2 && !strcmp(names[i], "text");
      const char *kind = validation ? "validation" : names[i];
      printf("\"%s\",\"", kind);
      operand(ctx, kind, &values[1]);
      fputs("\",\"", stdout);
      if (!validation) operand(ctx, kind, &values[2]);
      putchar('"');
    }
    for (int j = 0; j < 3; j++) wasmtime_val_unroot(&values[j]);
    if (tag) return true;
  }
  return false;
}

// A new store for every case also resets globals, tables and linear memory.
static bool run(wasm_engine_t *engine, wasmtime_module_t *module, uint64_t index,
                uint64_t *count, int32_t seed, int32_t step, int32_t cases) {
  wasmtime_store_t *store = wasmtime_store_new(engine, NULL, NULL);
  wasmtime_context_t *ctx = wasmtime_store_context(store);
  wasmtime_instance_t instance;
  wasm_trap_t *trap = NULL;
  wasmtime_error_t *error = wasmtime_instance_new(ctx, module, NULL, 0, &instance, &trap);
  check(error, trap);
  wasmtime_extern_t item;
  char *name;
  size_t length;
  for (size_t i = 0; ; i++) {
    if (!wasmtime_instance_export_nth(ctx, &instance, i, &name, &length, &item)) {
      require(!index && !step);
      *count = 0;
      wasmtime_store_delete(store);
      return false;
    }
    if (item.kind == WASMTIME_EXTERN_TABLE && length >= 8 && !memcmp(name, "dx.test:", 8)) break;
    wasmtime_extern_delete(&item);
  }
  *count = wasmtime_table_size(ctx, &item.of.table);
  wasmtime_val_t fn;
  require(wasmtime_table_get(ctx, &item.of.table, index, &fn) && fn.kind == WASMTIME_FUNCREF &&
          !wasmtime_funcref_is_null(&fn.of.funcref));
  wasmtime_extern_delete(&item);
  wasm_functype_t *type = wasmtime_func_type(ctx, &fn.of.funcref);
  size_t arity = wasm_functype_params(type)->size;
  wasm_functype_delete(type);
  require(arity <= 1);
  wasmtime_val_t argument = {.kind = WASMTIME_I32, .of.i32 = (int32_t)((uint32_t)seed + (uint32_t)step)};
  wasmtime_val_t result;
  error = wasmtime_func_call(ctx, &fn.of.funcref, &argument, arity, &result, 1, &trap);
  check(error, NULL);
  require(trap || result.kind == WASMTIME_I32);
  bool passed = !trap && result.of.i32 == 1;
  bool more = passed && arity && step + 1 < cases;
  if (!more) {
    printf("%s[%s,%" PRId32 ",\"%s\",", index ? "," : "", arity ? "true" : "false",
           passed ? 0 : step, trap ? reason(trap) : passed ? "" : "returned false");
    if (passed || trap || !comparison(ctx, &instance)) fputs("\"\",\"\",\"\"", stdout);
    putchar(']');
  }
  if (trap) wasm_trap_delete(trap);
  wasmtime_store_delete(store);
  return more;
}

/** Runs a compiled suite with the launcher's seed and case count. */
int main(int argc, char **argv) {
  if (argc != 4) return 2;
  int32_t seed = (int32_t)strtol(argv[2], NULL, 10);
  int32_t cases = (int32_t)strtol(argv[3], NULL, 10);
  if (cases <= 0) return 2;
  FILE *input = fopen(argv[1], "rb");
  if (!input) { perror(argv[1]); return 1; }
  wasm_config_t *config = command_config(true);
  wasmtime_config_wasm_exceptions_set(config, true);
  wasm_engine_t *engine = wasm_engine_new_with_config(config);
  if (!engine) return 1;
  wasmtime_module_t *module = read_command(engine, input);
  wasm_importtype_vec_t imports;
  wasmtime_module_imports(module, &imports);
  bool supported = !imports.size;
  wasm_importtype_vec_delete(&imports);
  if (supported) {
    putchar('[');
    uint64_t count = 1;
    for (uint64_t i = 0; i < count; i++)
      for (int32_t step = 0; run(engine, module, i, &count, seed, step, cases); step++) {}
    puts("]");
  }
  wasmtime_module_delete(module);
  wasm_engine_delete(engine);
  return supported ? 0 : 2;
}
