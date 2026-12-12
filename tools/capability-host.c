// Strict core Wasm host. No WASI context or ambient linker definitions.
#include <dlfcn.h>
#include <errno.h>
#include <string.h>
#include <sys/random.h>
#include "command-engine.h"
#include "clock-host.h"

static int (*sqlite_version)(void);

static wasm_trap_t *scalar(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *out, size_t nresults) {
  (void)caller; (void)args; (void)nargs; (void)nresults;
  if (data == &sqlite_version) {
    out->kind = WASMTIME_I32;
    out->of.i32 = sqlite_version();
  } else {
    out->kind = WASMTIME_I64;
    ssize_t count;
    do {
      count = getrandom(&out->of.i64, sizeof out->of.i64, 0);
    } while (count < 0 && errno == EINTR);
    if (count != sizeof out->of.i64) {
      const char *message = "getrandom failed";
      return wasmtime_trap_new(message, strlen(message));
    }
  }
  return NULL;
}

typedef struct {
  const char *module, *name;
  wasmtime_func_callback_t callback;
  bool ffi, allow, deny, required;
} Binding;

static Binding registry[] = {
  {.module = "wasi:random/random@0.2.0", .name = "get-random-u64", .callback = scalar},
  {.module = DX_CLOCK_MODULE, .name = DX_CLOCK_NAME, .callback = clock_now},
  {.module = "ffi:sqlite3", .name = "sqlite3_libversion_number", .callback = scalar, .ffi = true},
};
#define COUNT (sizeof registry / sizeof *registry)

static bool matches(Binding *b, const char *id) {
  if (!b->ffi) return !strcmp(id, b->module);
  const char *library = b->module + strlen("ffi:");
  size_t n = strlen(library);
  return !strncmp(id, library, n) &&
    (!id[n] || (id[n] == ':' && !strcmp(id + n + 1, b->name)));
}

static void configure(const char *flag, const char *id) {
  bool deny = !strcmp(flag, "--deny-wasi") || !strcmp(flag, "--deny-ffi");
  bool ffi = !strcmp(flag, "--allow-ffi") || !strcmp(flag, "--deny-ffi");
  bool valid = deny || !strcmp(flag, "--allow-wasi") || !strcmp(flag, "--allow-ffi");
  bool found = false;
  for (size_t i = 0; valid && i < COUNT; ++i) {
    Binding *b = &registry[i];
    if (b->ffi == ffi && matches(b, id)) {
      found = true;
      if (deny) b->deny = true;
      else b->allow = true;
    }
  }
  if (!found) {
    fprintf(stderr, "Unknown capability or option: %s %s\n", flag, id);
    exit(2);
  }
}

static bool equals(const wasm_name_t *name, const char *s) {
  return name->size == strlen(s) && !memcmp(name->data, s, name->size);
}

// Print guest names without allowing control characters or embedded NULs
// to obscure the next decision.
static void print_name(FILE *stream, const wasm_name_t *name) {
  for (size_t i = 0; i < name->size; i++) {
    unsigned char c = name->data[i];
    if (c > 32 && c < 127 && c != '\\') fputc(c, stream);
    else fprintf(stream, "\\x%02x", c);
  }
}

static void preflight(wasmtime_module_t *module, bool inspect) {
  wasm_importtype_vec_t imports;
  wasmtime_module_imports(module, &imports);
  bool denied = false;
  for (size_t i = 0; i < imports.size; ++i) {
    const wasm_name_t *mod = wasm_importtype_module(imports.data[i]);
    const wasm_name_t *name = wasm_importtype_name(imports.data[i]);
    const char *reason = "unregistered import";
    for (size_t j = 0; j < COUNT; ++j) {
      Binding *b = &registry[j];
      if (equals(mod, b->module) && equals(name, b->name)) {
        b->required = true;
        reason = b->deny ? "explicit deny" : b->allow ? NULL : "no grant";
        break;
      }
    }
    if (reason) denied = true;
    if (inspect || reason) {
      FILE *stream = inspect ? stdout : stderr;
      fputs(reason ? "DENY " : "GRANT ", stream);
      print_name(stream, mod);
      fputc(' ', stream);
      print_name(stream, name);
      if (reason) fprintf(stream, " (%s)", reason);
      fputc('\n', stream);
    }
  }
  wasm_importtype_vec_delete(&imports);
  if (denied) exit(1);
  wasm_exporttype_vec_t exports;
  wasmtime_module_exports(module, &exports);
  bool entry = false;
  for (size_t i = 0; i < exports.size; ++i) {
    if (!equals(wasm_exporttype_name(exports.data[i]), "_start")) continue;
    const wasm_functype_t *type = wasm_externtype_as_functype_const(
      wasm_exporttype_type(exports.data[i]));
    entry = type && !wasm_functype_params(type)->size && !wasm_functype_results(type)->size;
  }
  wasm_exporttype_vec_delete(&exports);
  if (!entry) {
    fputs("Expected command export _start of type () -> ()\n", stderr);
    exit(1);
  }
}

int main(int argc, char **argv) {
  bool inspect = argc > 1 && !strcmp(argv[1], "inspect");
  int i = 2;
  while (i < argc && !strncmp(argv[i], "--", 2)) {
    char *flag = argv[i++], *id = strchr(flag, '=');
    if (id) *id++ = 0;
    else if (i < argc) id = argv[i++];
    configure(flag, id ? id : "");
  }
  if (argc != i + 1) {
    fputs("Expected one Wasm command after capability flags\n", stderr);
    return 2;
  }
  FILE *file = fopen(argv[i], "rb");
  if (!file) { perror(argv[i]); return 1; }
  if (fseek(file, 0, SEEK_END)) { perror(argv[i]); return 1; }
  long size = ftell(file);
  rewind(file);
  unsigned char *bytes = size > 0 ? malloc(size) : NULL;
  if (!bytes || fread(bytes, 1, size, file) != (size_t)size) {
    fputs("Cannot read Wasm command\n", stderr);
    return 1;
  }
  fclose(file);
  wasm_engine_t *engine = command_engine();
  wasmtime_module_t *module;
  check(wasmtime_module_new(engine, bytes, size, &module), NULL);
  free(bytes);
  preflight(module, inspect);
  wasmtime_linker_t *linker = wasmtime_linker_new(engine);
  bool need_sqlite = false;
  for (size_t j = 0; j < COUNT; ++j) {
    Binding *b = &registry[j];
    if (!b->required) continue;
    if (b->ffi) need_sqlite = true;
    wasm_functype_t *type = wasm_functype_new_0_1(
      b->ffi ? wasm_valtype_new_i32() : wasm_valtype_new_i64());
    check(wasmtime_linker_define_func(linker, b->module, strlen(b->module),
      b->name, strlen(b->name), type, b->callback, b->ffi ? &sqlite_version : NULL, NULL), NULL);
    wasm_functype_delete(type);
  }
  // Check all import types before loading SQLite or running any Wasm start.
  wasmtime_instance_pre_t *pre;
  check(wasmtime_linker_instantiate_pre(linker, module, &pre), NULL);
  if (inspect) {
    puts("OK command imports and entry point");
    return 0;
  }
  if (need_sqlite) {
    void *lib = dlopen("/usr/lib/libsqlite3.so.0", RTLD_NOW | RTLD_LOCAL);
    if (!lib) lib = dlopen("/usr/lib/x86_64-linux-gnu/libsqlite3.so.0", RTLD_NOW | RTLD_LOCAL);
    if (!lib || !(sqlite_version = dlsym(lib, "sqlite3_libversion_number"))) {
      fprintf(stderr, "SQLite binding unavailable: %s\n", dlerror());
      return 1;
    }
  }
  wasmtime_store_t *store = wasmtime_store_new(engine, NULL, NULL);
  wasmtime_context_t *context = wasmtime_store_context(store);
  wasmtime_instance_t instance;
  wasm_trap_t *trap = NULL;
  wasmtime_error_t *error = wasmtime_instance_pre_instantiate(pre, context, &instance, &trap);
  check(error, trap);
  run_start(context, &instance);
  return 0;
}
