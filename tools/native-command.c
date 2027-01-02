#define _GNU_SOURCE
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wasmtime.h>
#include <wasi.h>
#ifndef DX_SCRIPT
#include "program.h"
#endif
#ifdef DX_INSTALLED_HOST
#define DX_TRACE
#else
#include "directory.h"
#endif

#include "command-engine.h"
#if defined(DX_TCP_PORT) || defined(DX_INSTALLED_HOST)
#define DX_WITH_TCP
#include "tcp-host.h"
#endif
#ifdef DX_CLOCK
#include "clock-host.h"
#endif

#ifdef DX_PROCESS
#include "process-host.h"
#endif

// The embedded command owns its process and can return the full Unix status byte.
static wasm_trap_t *command_exit(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *results, size_t nresults) {
  (void)data; (void)caller; (void)nargs; (void)results; (void)nresults;
  int32_t status = args[0].of.i32;
  if (status < 0 || status > 255) {
    static const char message[] = "exit status must be between 0 and 255";
    return wasmtime_trap_new(message, sizeof message - 1);
  }
  // Run the exit handlers that stop and reap scoped children.
  exit(status);
}

static void link_command_exit(wasmtime_linker_t *linker) {
  wasm_functype_t *type = wasm_functype_new_1_0(wasm_valtype_new_i32());
  wasmtime_linker_allow_shadowing(linker, true);
  check(wasmtime_linker_define_func(linker, "wasi_snapshot_preview1", 22, "proc_exit", 9,
    type, command_exit, NULL, NULL), NULL);
  wasmtime_linker_allow_shadowing(linker, false);
  wasm_functype_delete(type);
}

static bool use_cache(void) {
#ifdef DX_SCRIPT
  return true;
#else
  return native_cache_enabled();
#endif
}

// Snapshot the current grants once for WASI and every child of this invocation.
static char **grant_environment(wasi_config_t *wasi, const char *allowed, bool children) {
  size_t capacity = 0;
  for (const char *p = allowed; *p; p += strlen(p) + 1) capacity++;
  if (!capacity && !children) return NULL;
  const char **names = calloc(capacity + 1, sizeof *names);
  const char **values = calloc(capacity + 1, sizeof *values);
  char **env = children ? calloc(capacity + 1, sizeof *env) : NULL;
  if (!names || !values || (children && !env)) exit(1);
  size_t count = 0;
  for (const char *name = allowed; *name; name += strlen(name) + 1) {
    const char *value = getenv(name);
    if (value) {
      if (env && asprintf(&env[count], "%s=%s", name, value) < 0) exit(1);
      names[count] = name;
      values[count++] = value;
    }
  }
  if (!wasi_config_set_env(wasi, count, names, values)) {
    fputs("Granted environment must be valid UTF-8\n", stderr);
    exit(1);
  }
  free(names);
  free(values);
  return env;
}

#ifndef DX_INSTALLED_HOST
#include "env-names.h"
int main(void) {
  const char *allowed = (const char *)dx_env_names;
#ifdef DX_PROCESS
  const char *paths = (const char *)dx_paths;
#ifdef DX_TERMINAL
  const bool terminal = true;
#else
  const bool terminal = false;
#endif
#else
  const char *paths = NULL;
#endif
  const char *directory = (const char *)dx_directory;
  const bool writable = dx_writable;
#ifdef DX_TCP_PORT
  const uint16_t *ports = (const uint16_t[]){DX_TCP_PORT, DX_LISTEN_PORT};
#endif
#ifdef DX_CLOCK
  const bool clock_enabled = true;
#endif
#else
// The launcher supplies the grant names afresh for this invocation.
int installed_script(const char *directory, bool writable, const char *paths, bool clock_enabled,
                     const char *allowed, const uint16_t *ports, bool terminal) {
#endif
#ifdef DX_PROCESS
  if (paths) {
    int error = reserve_closed_streams();
    if (error) {
      fprintf(stderr, "Cannot reserve standard streams: %s\n", strerror(error));
      return 1;
    }
  }
#endif
  wasm_engine_t *engine = command_engine(use_cache());
  wasmtime_store_t *store = wasmtime_store_new(engine, NULL, NULL);
  wasmtime_context_t *context = wasmtime_store_context(store);
  wasmtime_linker_t *linker = wasmtime_linker_new(engine);
  wasi_config_t *wasi = wasi_config_new();
  char **env = grant_environment(wasi, allowed, paths != NULL);
  if (directory && *directory && !wasi_config_preopen_dir(wasi, directory, ".", writable)) {
    fprintf(stderr, "Could not preopen granted directory: %s\n", directory);
    return 1;
  }
  wasi_config_inherit_argv(wasi);
  wasi_config_inherit_stdin(wasi);
  wasi_config_inherit_stdout(wasi);
  wasi_config_inherit_stderr(wasi);
  check(wasmtime_context_set_wasi(context, wasi), NULL);
  check(wasmtime_linker_define_wasi(linker), NULL);
  link_command_exit(linker);

#ifdef DX_PROCESS
  struct process_grants grants = {
    .paths = paths, .env = env, .directory = -1, .writable = writable, .terminal = terminal
  };
  if (paths && directory && *directory) {
    grants.directory = open(directory, O_RDONLY | O_DIRECTORY | O_CLOEXEC);
    if (grants.directory < 0 || pipeline_descriptor(&grants.directory)) {
      perror("Cannot open the process directory grant");
      return 1;
    }
  }
  if (paths) link_process(linker, &grants);
#endif
#ifdef DX_WITH_TCP
  tcp_server_t server = {.listener = -1, .peer = -1};
  if (ports) {
    server.connect_port = ports[0];
    server.listen_port = ports[1];
    link_tcp(linker, &server);
  }
#endif
#ifdef DX_CLOCK
  if (clock_enabled) {
    wasm_functype_t *clock_type = wasm_functype_new_0_1(wasm_valtype_new_i64());
    check(wasmtime_linker_define_func(linker, DX_CLOCK_MODULE, sizeof DX_CLOCK_MODULE - 1,
      DX_CLOCK_NAME, sizeof DX_CLOCK_NAME - 1, clock_type, clock_now, NULL, NULL), NULL);
    wasm_functype_delete(clock_type);
  }
#endif
#ifdef DX_SCRIPT
  // The launcher passes the validated private module separately from stdin.
  FILE *file = fdopen(3, "rb");
  if (!file) { perror("Cannot open Wasm command"); return 1; }
  wasmtime_module_t *module = read_command(engine, file);
#else
  wasmtime_module_t *module;
  check(wasmtime_module_new(engine, dx_program, dx_program_len, &module), NULL);
#endif
  wasmtime_instance_t instance;
  wasm_trap_t *trap = NULL;
  wasmtime_error_t *error = wasmtime_linker_instantiate(linker, context, module, &instance, &trap);
  check(error, trap);
  run_start(context, &instance);
#ifdef DX_WITH_TCP
  tcp_close(&server);
#endif
#ifdef DX_PROCESS
  while (grants.depth) stream_restore(&grants.streams[--grants.depth]);
  if (grants.directory >= 0) close(grants.directory);
#endif
  wasmtime_module_delete(module);
  wasmtime_linker_delete(linker);
  wasmtime_store_delete(store);
  wasm_engine_delete(engine);
  if (env) {
    for (size_t i = 0; env[i]; i++) free(env[i]);
    free(env);
  }
  return 0;
}

#ifdef DX_SCRIPT_ONLY
#include "script-host.h"

int main(int argc, char **argv) {
  if (!argc) return 2;
  const char *slash = strrchr(argv[0], '/');
  return script(slash ? slash + 1 : argv[0]);
}
#endif
