// Runs the sample widget with an explicit viewport grant and no WASI interfaces.
#include <errno.h>
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wasmtime.h>
#include <wasmtime/component.h>

#define METRICS "dx:viewport/metrics@0.1.0"

static void fail(const char *message) {
  fprintf(stderr, "%s\n", message);
  exit(1);
}

static void check(wasmtime_error_t *error) {
  if (!error) return;
  wasm_name_t message;
  wasmtime_error_message(error, &message);
  fprintf(stderr, "%.*s\n", (int)message.size, message.data);
  wasm_name_delete(&message);
  wasmtime_error_delete(error);
  exit(1);
}

static int32_t pixels(const char *text) {
  char *end;
  errno = 0;
  long value = strtol(text, &end, 10);
  if (errno || end == text || *end || value < INT32_MIN || value > INT32_MAX)
    fail("Expected a signed 32-bit pixel count");
  return (int32_t)value;
}

// Pin the exact version even when the linker can substitute a compatible patch release.
// Validate the import before instantiation even if the widget never calls it.
static void check_metrics(wasm_engine_t *engine, wasmtime_component_t *component) {
  wasmtime_component_type_t *type = wasmtime_component_type(component);
  wasmtime_component_item_t provider, field;
  if (wasmtime_component_type_import_count(type, engine) != 1 ||
      !wasmtime_component_type_import_get(type, engine, METRICS, sizeof METRICS - 1, &provider) ||
      provider.kind != WASMTIME_COMPONENT_ITEM_COMPONENT_INSTANCE)
    fail("Expected " METRICS);
  if (!wasmtime_component_instance_type_export_get(provider.of.component_instance, engine, "width", 5, &field) ||
      field.kind != WASMTIME_COMPONENT_ITEM_COMPONENT_FUNC)
    fail("Expected a width function");
  const wasmtime_component_func_type_t *signature = field.of.component_func;
  wasmtime_component_valtype_t result;
  if (wasmtime_component_func_type_async(signature) ||
      wasmtime_component_func_type_param_count(signature) != 0 ||
      !wasmtime_component_func_type_result(signature, &result) ||
      result.kind != WASMTIME_COMPONENT_VALTYPE_S32)
    fail("Expected width() -> s32");
  wasmtime_component_valtype_delete(&result);
  wasmtime_component_item_delete(&field);
  wasmtime_component_item_delete(&provider);
  wasmtime_component_type_delete(type);
}

static wasmtime_error_t *width(void *data, wasmtime_context_t *context,
    const wasmtime_component_func_type_t *type, wasmtime_component_val_t *args,
    size_t nargs, wasmtime_component_val_t *results, size_t nresults) {
  (void)context;
  (void)type;
  (void)args;
  if (nargs != 0 || nresults != 1) return wasmtime_error_new("Expected width() -> s32");
  results[0].kind = WASMTIME_COMPONENT_S32;
  results[0].of.s32 = *(int32_t *)data;
  return NULL;
}

int main(int argc, char **argv) {
  bool granted = argc == 5 && !strcmp(argv[1], "--allow-width");
  if (!granted && argc != 3) fail("Usage: viewport [--allow-width N] FILE.wasm SIZE");
  int32_t available = granted ? pixels(argv[2]) : 0;
  if (available < 0) fail("Viewport width must be nonnegative");
  int32_t size = pixels(argv[argc - 1]);
  FILE *file = fopen(argv[argc - 2], "rb");
  if (!file) fail("Cannot open component");
  static uint8_t bytes[1024 * 1024 + 1];
  size_t length = fread(bytes, 1, sizeof bytes, file);
  if (ferror(file) || length == sizeof bytes) fail("Cannot read component up to 1 MiB");
  fclose(file);

  wasm_config_t *config = wasm_config_new();
  wasmtime_config_wasm_component_model_set(config, true);
  wasmtime_config_consume_fuel_set(config, true);
  wasm_engine_t *engine = wasm_engine_new_with_config(config);
  wasmtime_component_t *component;
  check(wasmtime_component_new(engine, bytes, length, &component));
  check_metrics(engine, component);
  wasmtime_store_t *store = wasmtime_store_new(engine, NULL, NULL);
  wasmtime_context_t *context = wasmtime_store_context(store);
  check(wasmtime_context_set_fuel(context, 1000000));
  wasmtime_component_linker_t *linker = wasmtime_component_linker_new(engine);
  if (granted) {
    wasmtime_component_linker_instance_t *root = wasmtime_component_linker_root(linker);
    wasmtime_component_linker_instance_t *provider;
    check(wasmtime_component_linker_instance_add_instance(root, METRICS, sizeof METRICS - 1, &provider));
    check(wasmtime_component_linker_instance_add_func(provider, "width", 5, width, &available, NULL));
    wasmtime_component_linker_instance_delete(provider);
    wasmtime_component_linker_instance_delete(root);
  }
  wasmtime_component_instance_t instance;
  check(wasmtime_component_linker_instantiate(linker, context, component, &instance));
  wasmtime_component_export_index_t *index =
    wasmtime_component_instance_get_export_index(&instance, context, NULL, "center", 6);
  wasmtime_component_func_t center;
  if (!index || !wasmtime_component_instance_get_func(&instance, context, index, &center))
    fail("Expected a center function");
  wasmtime_component_export_index_delete(index);
  wasmtime_component_val_t input = {.kind = WASMTIME_COMPONENT_S32, .of.s32 = size};
  wasmtime_component_val_t output = {0};
  check(wasmtime_component_func_call(&center, context, &input, 1, &output, 1));
  if (output.kind != WASMTIME_COMPONENT_S32) fail("Expected center to return s32");
  printf("%" PRId32 "\n", output.of.s32);
  wasmtime_component_val_delete(&output);
  wasmtime_component_linker_delete(linker);
  wasmtime_store_delete(store);
  wasmtime_component_delete(component);
  wasm_engine_delete(engine);
}
