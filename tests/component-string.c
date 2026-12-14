// Checks repeated canonical ABI calls against a single component instance.
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wasmtime.h>
#include <wasmtime/component.h>

static void check(wasmtime_error_t *error) {
  if (!error) return;
  wasm_name_t message;
  wasmtime_error_message(error, &message);
  fprintf(stderr, "%.*s\n", (int)message.size, message.data);
  wasm_name_delete(&message);
  wasmtime_error_delete(error);
  exit(1);
}

static void expect(wasmtime_component_func_t *measure, wasmtime_context_t *context,
    const char *text, size_t length, int expected) {
  wasmtime_component_val_t input = {.kind = WASMTIME_COMPONENT_STRING};
  wasm_name_new(&input.of.string, length, text);
  wasmtime_component_val_t output;
  wasmtime_error_t *error = wasmtime_component_func_call(measure, context, &input, 1, &output, 1);
  wasmtime_component_val_delete(&input);
  if (expected < 0) {
    assert(error);
    wasm_name_t message;
    wasmtime_error_message(error, &message);
    fprintf(stderr, "%.*s\n", (int)message.size, message.data);
    wasm_name_delete(&message);
    wasmtime_error_delete(error);
    return;
  }
  check(error);
  assert(output.kind == WASMTIME_COMPONENT_U32 && output.of.u32 == (uint32_t)expected);
  wasmtime_component_val_delete(&output);
}

int main(void) {
  static uint8_t bytes[1024 * 1024];
  size_t length = fread(bytes, 1, sizeof bytes, stdin);
  assert(feof(stdin) && !ferror(stdin));
  wasm_config_t *config = wasm_config_new();
  wasmtime_config_wasm_component_model_set(config, true);
  wasmtime_config_wasm_gc_set(config, true);
  wasmtime_config_wasm_function_references_set(config, true);
  wasmtime_config_wasm_tail_call_set(config, true);
  wasm_engine_t *engine = wasm_engine_new_with_config(config);
  wasmtime_component_t *component;
  check(wasmtime_component_new(engine, bytes, length, &component));
  wasmtime_store_t *store = wasmtime_store_new(engine, NULL, NULL);
  wasmtime_context_t *context = wasmtime_store_context(store);
  wasmtime_component_linker_t *linker = wasmtime_component_linker_new(engine);
  wasmtime_component_instance_t instance;
  check(wasmtime_component_linker_instantiate(linker, context, component, &instance));
  wasmtime_component_export_index_t *index =
    wasmtime_component_instance_get_export_index(&instance, context, NULL, "measure", 7);
  wasmtime_component_func_t measure;
  assert(index && wasmtime_component_instance_get_func(&instance, context, index, &measure));
  wasmtime_component_export_index_delete(index);

  char label[65537];
  memset(label, 'x', sizeof label);
  memcpy(label + 65532, "🙂", 4);
  const char mixed[] = "a\0é木🙂e\xcc\x81";
  for (int i = 0; i < 3; ++i) {
    expect(&measure, context, label, 65536, 65533);
    expect(&measure, context, "", 0, 0);
    expect(&measure, context, mixed, sizeof mixed - 1, 7);
  }
  // A trap ends the usable lifetime of this instance.
  expect(&measure, context, label, sizeof label, -1);
  wasmtime_component_linker_delete(linker);
  wasmtime_store_delete(store);
  wasmtime_component_delete(component);
  wasm_engine_delete(engine);
}
