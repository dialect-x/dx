// Checks repeated canonical ABI calls against a single component instance.
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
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

static wasmtime_component_func_t lookup(wasmtime_component_instance_t *instance,
    wasmtime_context_t *context, const char *name) {
  wasmtime_component_export_index_t *index =
    wasmtime_component_instance_get_export_index(instance, context, NULL, name, strlen(name));
  wasmtime_component_func_t function;
  assert(index && wasmtime_component_instance_get_func(instance, context, index, &function));
  wasmtime_component_export_index_delete(index);
  return function;
}

static void expect(wasmtime_component_func_t *function, wasmtime_context_t *context,
    const char *text, size_t length, const char *prefix, size_t size, int expected) {
  wasmtime_component_val_t inputs[2] = {
    {.kind = WASMTIME_COMPONENT_STRING},
    {.kind = WASMTIME_COMPONENT_STRING}
  };
  wasm_name_new(&inputs[0].of.string, length, text);
  if (prefix) wasm_name_new(&inputs[1].of.string, size, prefix);
  wasmtime_component_val_t output = {0};
  size_t count = prefix ? 2 : 1;
  wasmtime_error_t *error = wasmtime_component_func_call(function, context, inputs, count, &output, 1);
  for (size_t i = 0; i < count; ++i) wasmtime_component_val_delete(&inputs[i]);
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
  if (prefix) {
    assert(output.kind == WASMTIME_COMPONENT_BOOL && output.of.boolean == expected);
  } else {
    assert(output.kind == WASMTIME_COMPONENT_U32 && output.of.u32 == (uint32_t)expected);
  }
  wasmtime_component_val_delete(&output);
}

static wasmtime_component_val_t initial(wasmtime_component_func_t *function,
    wasmtime_context_t *context, const char *text, size_t length) {
  wasmtime_component_val_t input = {.kind = WASMTIME_COMPONENT_STRING};
  wasm_name_new(&input.of.string, length, text);
  wasmtime_component_val_t output = {0};
  check(wasmtime_component_func_call(function, context, &input, 1, &output, 1));
  wasmtime_component_val_delete(&input);
  assert(output.kind == WASMTIME_COMPONENT_STRING);
  return output;
}

static void expect_string(wasmtime_component_val_t *value, const char *bytes, size_t length) {
  assert(value->of.string.size == length);
  if (length) assert(memcmp(value->of.string.data, bytes, length) == 0);
  wasmtime_component_val_delete(value);
}

static void expect_count(wasmtime_component_func_t *function, wasmtime_context_t *context,
    const char *data, size_t length, bool ok, uint32_t expected) {
  wasmtime_component_val_t input = {.kind = WASMTIME_COMPONENT_LIST};
  wasmtime_component_vallist_new_uninit(&input.of.list, length);
  for (size_t i = 0; i < length; ++i) {
    input.of.list.data[i] = (wasmtime_component_val_t){
      .kind = WASMTIME_COMPONENT_U8, .of.u8 = (uint8_t)data[i]
    };
  }
  wasmtime_component_val_t output = {0};
  check(wasmtime_component_func_call(function, context, &input, 1, &output, 1));
  wasmtime_component_val_delete(&input);
  assert(output.kind == WASMTIME_COMPONENT_RESULT && output.of.result.is_ok == ok);
  const wasmtime_component_val_t *value = output.of.result.val;
  assert(value && value->kind == WASMTIME_COMPONENT_U32 && value->of.u32 == expected);
  wasmtime_component_val_delete(&output);
}

int main(void) {
  // Bound the entire test on hosts without the timeout command.
  alarm(10);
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
  wasmtime_component_func_t measure = lookup(&instance, context, "measure");
  wasmtime_component_func_t starts = lookup(&instance, context, "starts-with");

  wasmtime_component_func_t first = lookup(&instance, context, "initial");
  wasmtime_component_func_t inspect = lookup(&instance, context, "inspect");
  char label[65537];
  memset(label, 'x', sizeof label);
  memcpy(label + 65532, "🙂", 4);
  const char mixed[] = "a\0é木🙂e\xcc\x81";
  for (int i = 0; i < 3; ++i) {
    expect_count(&inspect, context, "", 0, true, 0);
    expect_count(&inspect, context, mixed, sizeof mixed - 1, true, 7);
    expect_count(&inspect, context, "\xff", 1, false, 0);
    expect_count(&inspect, context, "a🙂\xe0\x80", 7, false, 5);
    expect_count(&inspect, context, label, 65535, false, 65532);
    expect_count(&inspect, context, label, 65536, true, 65533);
    // Lifted strings must survive a later call overwriting the entire guest page.
    wasmtime_component_val_t saved = initial(&first, context, "🙂abc", 7);
    expect(&measure, context, label, 65536, NULL, 0, 65533);
    expect_string(&saved, "🙂", 4);
    saved = initial(&first, context, label, 65536);
    expect_string(&saved, "x", 1);
    saved = initial(&first, context, "", 0);
    expect_string(&saved, "", 0);
    saved = initial(&first, context, "\0abc", 4);
    expect_string(&saved, "\0", 1);
    saved = initial(&first, context, "e\xcc\x81", 3);
    expect_string(&saved, "e", 1);
    expect(&starts, context, label, 65536, "", 0, 1);
    expect(&starts, context, "", 0, label, 65536, 0);
    expect(&measure, context, "", 0, NULL, 0, 0);
    expect(&starts, context, "", 0, "", 0, 1);
    expect(&starts, context, mixed, sizeof mixed - 1, "a\0é", 4, 1);
    expect(&starts, context, mixed, sizeof mixed - 1, "a\0x", 3, 0);
    expect(&starts, context, "é", 2, "e\xcc\x81", 3, 0);
    expect(&starts, context, label, 65532, "🙂", 4, 0);
    expect(&starts, context, label, 32768, label, 32768, 1);
    expect(&measure, context, mixed, sizeof mixed - 1, NULL, 0, 7);
  }
  // Both strings fit separately but their combined length exceeds the page by one byte.
  // A trap ends the usable lifetime of this instance.
  expect(&starts, context, label, 65532, "🙂x", 5, -1);
  wasmtime_store_delete(store);

  // Isolate the second trap so it must reach the guest allocator as well.
  store = wasmtime_store_new(engine, NULL, NULL);
  context = wasmtime_store_context(store);
  check(wasmtime_component_linker_instantiate(linker, context, component, &instance));
  measure = lookup(&instance, context, "measure");
  expect(&measure, context, label, sizeof label, NULL, 0, -1);
  wasmtime_component_linker_delete(linker);
  wasmtime_store_delete(store);
  wasmtime_component_delete(component);
  wasm_engine_delete(engine);
}
