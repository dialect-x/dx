// Replaces a project input after each selection reply, before the next entry is read.
#define _GNU_SOURCE
#include "../../tools/command-engine.h"
#include <errno.h>
#include <wasi.h>

static ptrdiff_t next_revision(void *data, const unsigned char *bytes, size_t count) {
  unsigned *index = data;
  if (count != 1 || (*bytes != '+' && *bytes != '-')) return -1;
  char path[40];
  snprintf(path, sizeof path, "revisions/%u", ++*index);
  // The last reply has no successor.
  if (rename(path, "shared.dx") && errno != ENOENT) {
    perror(path);
    return -1;
  }
  return fwrite(bytes, 1, count, stdout);
}

int main(int argc, char **argv) {
  if (argc < 4) return 2;
  unsigned index = 0;
  wasm_engine_t *engine = command_engine(true);
  wasmtime_store_t *store = wasmtime_store_new(engine, NULL, NULL);
  wasmtime_context_t *context = wasmtime_store_context(store);
  wasmtime_linker_t *linker = wasmtime_linker_new(engine);
  wasi_config_t *wasi = wasi_config_new();
  if (!wasi_config_preopen_dir(wasi, ".", ".", false) ||
      !wasi_config_preopen_dir(wasi, argv[1], "std", false) ||
      !wasi_config_set_argv(wasi, argc - 2, (const char **)argv + 2)) return 1;
  wasi_config_inherit_stdin(wasi);
  wasi_config_set_stdout_custom(wasi, next_revision, &index, NULL);
  wasi_config_inherit_stderr(wasi);
  check(wasmtime_context_set_wasi(context, wasi), NULL);
  check(wasmtime_linker_define_wasi(linker), NULL);
  FILE *file = fopen(argv[2], "rb");
  if (!file) { perror(argv[2]); return 1; }
  wasmtime_module_t *module = read_command(engine, file);
  wasmtime_instance_t instance;
  wasm_trap_t *trap = NULL;
  wasmtime_error_t *error = wasmtime_linker_instantiate(linker, context, module, &instance, &trap);
  check(error, trap);
  run_start(context, &instance);
  wasmtime_module_delete(module);
  wasmtime_linker_delete(linker);
  wasmtime_store_delete(store);
  wasm_engine_delete(engine);
  return ferror(stdout) ? 1 : 0;
}
