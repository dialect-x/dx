// Runs UTF-8 transformations in fresh stores without host imports.
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <pthread.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wasmtime.h>

enum { PAGE = 65536, LIMIT = 1024 * 1024, FUEL = 100000000 };

static void fail(const char *message) {
  fprintf(stderr, "%s\n", message);
  exit(1);
}

// Wasmtime permits this epoch increment in a signal handler.
// Keep SIGUSR1 on the session thread so no handler can outlive the engine.
_Static_assert(ATOMIC_POINTER_LOCK_FREE == 2, "Cancellation needs lock-free pointers");
static _Atomic(wasm_engine_t *) session_engine;

static void interrupt(int signal_number) {
  (void)signal_number;
  int saved = errno;
  wasmtime_engine_increment_epoch(atomic_load(&session_engine));
  errno = saved;
}

static void mask_interrupt(int how) {
  sigset_t signals;
  sigemptyset(&signals);
  sigaddset(&signals, SIGUSR1);
  if (pthread_sigmask(how, &signals, NULL)) fail("Cannot mask extension interrupt");
}

static void enable_interrupt(wasm_engine_t *engine) {
  atomic_store(&session_engine, engine);
  struct sigaction action = {.sa_handler = interrupt, .sa_flags = SA_RESTART};
  sigemptyset(&action.sa_mask);
  if (sigaction(SIGUSR1, &action, NULL)) fail("Cannot install extension interrupt");
  mask_interrupt(SIG_UNBLOCK);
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

// A trap or a runtime error belongs to this document only.
static const char *failure(wasmtime_error_t *error, wasm_trap_t *trap) {
  if (error) {
    wasmtime_error_delete(error);
    return "Extension runtime error";
  }
  if (!trap) return NULL;
  wasmtime_trap_code_t code;
  const char *message = "Extension trapped";
  if (wasmtime_trap_code(trap, &code)) {
    if (code == WASMTIME_TRAP_CODE_OUT_OF_FUEL) message = "Extension exhausted fuel";
    if (code == WASMTIME_TRAP_CODE_INTERRUPT) message = "Extension cancelled";
  }
  wasm_trap_delete(trap);
  return message;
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

// Share the compiled code and discard all mutable guest state after each call.
static const char *transform(wasm_engine_t *engine, wasmtime_module_t *module, uint8_t *bytes, size_t *size) {
  if (*size > PAGE) return "Invalid input length";
  if (!valid_utf8(bytes, *size)) return "Invalid UTF-8 input";

  wasmtime_store_t *store = wasmtime_store_new(engine, NULL, NULL);
  // This limit also applies to the GC heap, independently of the fixed I/O page.
  wasmtime_store_limiter(store, 16 * 1024 * 1024, 0, 1, 0, 1);
  wasmtime_context_t *ctx = wasmtime_store_context(store);
  // Each deadline is relative to the current epoch, including after a cancelled call.
  wasmtime_context_set_epoch_deadline(ctx, 1);
  const char *message = failure(wasmtime_context_set_fuel(ctx, FUEL), NULL);
  if (message) goto done;
  wasmtime_instance_t instance;
  wasm_trap_t *trap = NULL;
  wasmtime_error_t *error = wasmtime_instance_new(ctx, module, NULL, 0, &instance, &trap);
  message = failure(error, trap);
  if (message) goto done;

  wasmtime_extern_t memory, entry;
  message = "Missing extension export";
  if (!wasmtime_instance_export_get(ctx, &instance, "memory", 6, &memory)) goto done;
  if (!wasmtime_instance_export_get(ctx, &instance, "transform", 9, &entry)) goto release;
  uint8_t *data = wasmtime_memory_data(ctx, &memory.of.memory);
  memcpy(data, bytes, *size);
  wasmtime_val_t arg = {.kind = WASMTIME_I32, .of.i32 = (int32_t)*size}, result;
  error = wasmtime_func_call(ctx, &entry.of.func, &arg, 1, &result, 1, &trap);
  message = failure(error, trap);
  if (!message) {
    int32_t length = result.of.i32;
    if (length < 0 || length > PAGE) message = "Invalid output length";
    else if (!valid_utf8(data, length)) message = "Invalid UTF-8 output";
    else {
      *size = (size_t)length;
      memcpy(bytes, data, *size);
    }
  }
  wasmtime_extern_delete(&entry);
release:
  wasmtime_extern_delete(&memory);
done:
  wasmtime_store_delete(store);
  return message;
}

static void output(const uint8_t *bytes, size_t size) {
  if (fwrite(bytes, 1, size, stdout) != size || fflush(stdout)) fail("Output failed");
}

// A decimal byte count and LF delimit even empty documents and embedded newlines.
static bool read_document(uint8_t *bytes, size_t *size, size_t number) {
  int c = getchar();
  if (c == EOF && !ferror(stdin)) return false;
  size_t count = 0, digits = 0;
  while (c >= '0' && c <= '9') {
    if (++digits > 7) break;
    count = count * 10 + (size_t)(c - '0');
    c = getchar();
  }
  // Consume a bounded oversized document so the next request can still succeed.
  if (c != '\n' || !digits || count > LIMIT) {
    fprintf(stderr, "Document %zu: invalid frame length\n", number);
    exit(1);
  }
  if (fread(bytes, 1, count, stdin) != count) {
    fprintf(stderr, "Document %zu: incomplete frame\n", number);
    exit(1);
  }
  *size = count;
  return true;
}

int main(int argc, char **argv) {
  bool session = argc >= 2 && !strcmp(argv[1], "--stdio");
  if (argc != (session ? 3 : 2)) fail("Usage: extension-host [--stdio] FILE.wasm");
  if (session) mask_interrupt(SIG_BLOCK);
  FILE *file = fopen(argv[argc - 1], "rb");
  if (!file) fail("Cannot open extension");
  static uint8_t bytes[LIMIT + 1];
  size_t size = fread(bytes, 1, sizeof bytes, file);
  if (ferror(file) || size > LIMIT) fail("Invalid extension size");
  fclose(file);

  wasm_config_t *config = wasm_config_new();
  wasmtime_config_wasm_gc_set(config, true);
  wasmtime_config_wasm_function_references_set(config, true);
  wasmtime_config_wasm_tail_call_set(config, true);
  wasmtime_config_consume_fuel_set(config, true);
  wasmtime_config_epoch_interruption_set(config, session);
  wasm_engine_t *engine = wasm_engine_new_with_config(config);
  wasmtime_module_t *module;
  wasmtime_error_t *error = wasmtime_module_new(engine, bytes, size, &module);
  if (error) {
    wasmtime_error_delete(error);
    fail("Invalid Wasm module");
  }
  inspect(module);

  size_t count;
  if (session) {
    enable_interrupt(engine);
    for (size_t i = 1; read_document(bytes, &count, i); ++i) {
      const char *message = transform(engine, module, bytes, &count);
      if (message) {
        if (printf("%zu error %s\n", i, message) < 0 || fflush(stdout)) fail("Output failed");
      } else {
        if (printf("%zu ok %zu\n", i, count) < 0) fail("Output failed");
        output(bytes, count);
      }
    }
    mask_interrupt(SIG_BLOCK);
  } else {
    count = fread(bytes, 1, PAGE + 1, stdin);
    if (ferror(stdin)) fail("Invalid input length");
    const char *message = transform(engine, module, bytes, &count);
    if (message) fail(message);
    output(bytes, count);
  }
  wasmtime_module_delete(module);
  wasm_engine_delete(engine);
  return 0;
}
