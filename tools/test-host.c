// Executes a dX test table and streams JSON results to the dX reporter.
#define _GNU_SOURCE
#include "compiler-worker.h"
#include <endian.h>
#include <errno.h>
#include <inttypes.h>
#include <poll.h>
#include <pthread.h>
#include <sched.h>
#include <stdatomic.h>
#include <sys/mman.h>
#include <time.h>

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
static void text(FILE *out, wasmtime_context_t *ctx, wasmtime_val_t *value) {
  wasmtime_arrayref_t array;
  require(value->kind == WASMTIME_ANYREF && !wasmtime_anyref_is_null(&value->of.anyref) &&
          wasmtime_anyref_as_array(ctx, &value->of.anyref, &array));
  uint32_t length;
  check(wasmtime_arrayref_len(ctx, &array, &length), NULL);
  for (uint32_t i = 0; i < length; i++) {
    wasmtime_val_t unit;
    check(wasmtime_arrayref_get(ctx, &array, i, &unit), NULL);
    require(unit.kind == WASMTIME_I32);
    fprintf(out, "%04x", (unsigned)(uint16_t)unit.of.i32);
  }
  wasmtime_arrayref_unroot(&array);
}

// Send signed bit patterns so the reporter can format floats independently of the host locale.
static void operand(FILE *out, wasmtime_context_t *ctx, const char *kind, wasmtime_val_t *value) {
  int32_t word;
  int64_t wide;
  if (!strcmp(kind, "text") || !strcmp(kind, "validation")) {
    text(out, ctx, value);
  } else if (!strcmp(kind, "bool")) {
    require(value->kind == WASMTIME_I32);
    fputs(value->of.i32 ? "true" : "false", out);
  } else if (!strcmp(kind, "f32")) {
    require(value->kind == WASMTIME_F32);
    memcpy(&word, &value->of.f32, sizeof word);
    fprintf(out, "%" PRId32, word);
  } else if (!strcmp(kind, "f64")) {
    require(value->kind == WASMTIME_F64);
    memcpy(&wide, &value->of.f64, sizeof wide);
    fprintf(out, "%" PRId64, wide);
  } else if (value->kind == WASMTIME_I32) {
    fprintf(out, "%" PRId32, value->of.i32);
  } else {
    require(value->kind == WASMTIME_I64);
    fprintf(out, "%" PRId64, value->of.i64);
  }
}

static bool comparison(FILE *out, wasmtime_context_t *ctx, wasmtime_instance_t *instance) {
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
      fprintf(out, "\"%s\",\"", kind);
      operand(out, ctx, kind, &values[1]);
      fputs("\",\"", out);
      if (!validation) operand(out, ctx, kind, &values[2]);
      fputc('"', out);
    }
    for (int j = 0; j < 3; j++) wasmtime_val_unroot(&values[j]);
    if (tag) return true;
  }
  return false;
}

// Each native suite may supply its own literal data.
struct pool {
  uint8_t *bytes;
  size_t size;
};

// Each test and evaluation owns fresh pages, even when the compiled code is reused.
static wasmtime_error_t *instantiate(wasmtime_context_t *ctx, wasmtime_module_t *module,
                                     struct pool pool, wasmtime_instance_t *instance, wasm_trap_t **trap) {
  wasmtime_extern_t memory = {.kind = WASMTIME_EXTERN_MEMORY};
  if (pool.size) {
    uint64_t pages = (pool.size + 65535) / 65536;
    wasm_memorytype_t *type;
    check(wasmtime_memorytype_new(pages, true, pages, false, false, 16, &type), NULL);
    check(wasmtime_memory_new(ctx, type, &memory.of.memory), NULL);
    wasm_memorytype_delete(type);
    memcpy(wasmtime_memory_data(ctx, &memory.of.memory), pool.bytes, pool.size);
  }
  return wasmtime_instance_new(ctx, module, &memory, pool.size ? 1 : 0, instance, trap);
}

struct batch {
  wasm_engine_t *engine;
  wasmtime_module_t *module;
  int32_t seed, cases;
  uint64_t count;
  atomic_uint_fast64_t next;
  char **rows;
  int status, open_error;
  char *listing, *rejection;
  struct pool pool;
  wasmtime_instance_pre_t *wasi;
};

static ptrdiff_t stream_write(void *file, const unsigned char *bytes, size_t size) {
  return fwrite(bytes, 1, size, file) == size ? (ptrdiff_t)size : -EIO;
}

// A property retains its output across seeds while each case receives fresh WASI state.
struct capture {
  FILE *stream;
  char *bytes;
  size_t size;
};

static void append_bytes(FILE *out, const char *bytes, size_t size) {
  static const char digits[] = "0123456789abcdef";
  fputs(",\"", out);
  for (size_t i = 0; i < size; i++) {
    unsigned char byte = bytes[i];
    fputc(digits[byte >> 4], out);
    fputc(digits[byte & 15], out);
  }
  fputc('"', out);
}

static void start_test(wasmtime_context_t *ctx, struct batch *b, struct capture streams[2],
                       wasmtime_instance_t *instance) {
  wasm_trap_t *trap = NULL;
  wasmtime_error_t *error;
  if (b->wasi) {
    wasi_config_t *wasi = wasi_config_new();
    const char *args[] = {"dx-test"};
    require(wasi_config_set_argv(wasi, 1, args));
    // The guest has empty stdin and no preopens, inherited environment or protocol descriptors.
    wasi_config_set_stdout_custom(wasi, stream_write, streams[0].stream, NULL);
    wasi_config_set_stderr_custom(wasi, stream_write, streams[1].stream, NULL);
    check(wasmtime_context_set_wasi(ctx, wasi), NULL);
    error = wasmtime_instance_pre_instantiate(b->wasi, ctx, instance, &trap);
    // An exit in a start function is an invalid suite, never a request to retry.
    int status;
    if (error && wasmtime_error_exit_status(error, &status)) require(false);
  } else {
    error = instantiate(ctx, b->module, b->pool, instance, &trap);
  }
  check(error, trap);
}

// A new store for every case also resets globals, tables and linear memory.
static bool run(FILE *out, struct batch *b, uint64_t index, uint64_t *count, int32_t step,
                struct capture streams[2]) {
  wasmtime_store_t *store = wasmtime_store_new(b->engine, NULL, NULL);
  wasmtime_context_t *ctx = wasmtime_store_context(store);
  wasmtime_instance_t instance;
  start_test(ctx, b, streams, &instance);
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
  wasmtime_val_t argument = {.kind = WASMTIME_I32, .of.i32 = (int32_t)((uint32_t)b->seed + (uint32_t)step)};
  wasmtime_val_t result;
  wasm_trap_t *trap = NULL;
  wasmtime_error_t *error = wasmtime_func_call(ctx, &fn.of.funcref, &argument, arity, &result, 1, &trap);
  char message[32];
  const char *failure = trap ? reason(trap) : NULL;
  if (error) {
    int status;
    if (wasmtime_error_exit_status(error, &status)) {
      snprintf(message, sizeof message, "exit %d", status);
      failure = message;
    } else failure = "WebAssembly error";
    wasmtime_error_delete(error);
  }
  require(failure || result.kind == WASMTIME_I32);
  bool passed = !failure && result.of.i32 == 1;
  bool more = passed && arity && step + 1 < b->cases;
  if (!more) {
    fprintf(out, "%s[%s,%" PRId32 ",\"%s\",", index ? "," : "", arity ? "true" : "false",
           passed ? 0 : step, failure ? failure : passed ? "" : "returned false");
    if (passed || failure || !comparison(out, ctx, &instance)) fputs("\"\",\"\",\"\"", out);
  }
  if (trap) wasm_trap_delete(trap);
  wasmtime_store_delete(store);
  return more;
}

// Only complete test rows reach the reporter, including a guest's output before a trap.
static void run_test(FILE *out, struct batch *b, uint64_t index, uint64_t *count) {
  struct capture streams[2] = {0};
  if (b->wasi) {
    for (int i = 0; i < 2; i++) {
      streams[i].stream = open_memstream(&streams[i].bytes, &streams[i].size);
      require(streams[i].stream != NULL);
    }
  }
  for (int32_t step = 0; run(out, b, index, count, step, streams); step++) {}
  if (b->wasi) {
    for (int i = 0; i < 2; i++) require(!fclose(streams[i].stream));
    if (*count && (streams[0].size || streams[1].size)) {
      append_bytes(out, streams[0].bytes, streams[0].size);
      append_bytes(out, streams[1].bytes, streams[1].size);
    }
    for (int i = 0; i < 2; i++) free(streams[i].bytes);
  }
  if (*count) fputc(']', out);
}

// Send rejected imports in declaration order for the dX reporter to classify.
static char *import_report(const wasm_importtype_vec_t *imports) {
  size_t size;
  char *row = NULL;
  FILE *out = open_memstream(&row, &size);
  if (!out) return NULL;
  fputs("{\"imports\":[", out);
  for (size_t i = 0; i < imports->size; i++) {
    const wasm_importtype_t *item = imports->data[i];
    const wasm_name_t *owner = wasm_importtype_module(item), *field = wasm_importtype_name(item);
    const char *kind;
    switch (wasm_externtype_kind(wasm_importtype_type(item))) {
      case WASM_EXTERN_FUNC: kind = "function"; break;
      case WASM_EXTERN_TABLE: kind = "table"; break;
      case WASM_EXTERN_MEMORY: kind = "memory"; break;
      case WASM_EXTERN_GLOBAL: kind = "global"; break;
      case WASM_EXTERN_TAG: kind = "tag"; break;
      default: fclose(out); free(row); return NULL;
    }
    fprintf(out, "%s[\"%s\"", i ? "," : "", kind);
    append_bytes(out, owner->data, owner->size);
    append_bytes(out, field->data, field->size);
    fputc(']', out);
  }
  fputs("]}\n", out);
  if (!fclose(out)) return row;
  free(row);
  return NULL;
}

static bool preview_imports(const wasm_importtype_vec_t *imports) {
  static const char preview[] = "wasi_snapshot_preview1";
  for (size_t i = 0; i < imports->size; i++) {
    const wasm_name_t *owner = wasm_importtype_module(imports->data[i]);
    if (owner->size != sizeof preview - 1 || memcmp(owner->data, preview, sizeof preview - 1))
      return false;
  }
  return true;
}

static bool prepare_imports(wasmtime_module_t *module, bool pooled, wasm_engine_t *engine,
                              wasmtime_instance_pre_t **wasi, char **rejection) {
  wasm_importtype_vec_t imports;
  wasmtime_module_imports(module, &imports);
  bool supported = !pooled && !imports.size;
  if (pooled && imports.size == 1) {
    const wasm_importtype_t *item = imports.data[0];
    const wasm_name_t *owner = wasm_importtype_module(item), *name = wasm_importtype_name(item);
    supported = owner->size == 2 && !memcmp(owner->data, "dx", 2) &&
        name->size == 4 && !memcmp(name->data, "text", 4) &&
        wasm_externtype_as_memorytype_const(wasm_importtype_type(item));
  }
  // Check names and signatures before starting any guest in a batch.
  if (!pooled && imports.size && wasi) {
    if (preview_imports(&imports)) {
      wasmtime_linker_t *linker = wasmtime_linker_new(engine);
      wasmtime_error_t *error = wasmtime_linker_define_wasi(linker);
      if (!error) error = wasmtime_linker_instantiate_pre(linker, module, wasi);
      wasmtime_linker_delete(linker);
      if (error) wasmtime_error_delete(error);
      else supported = true;
    }
    if (!supported) {
      *rejection = import_report(&imports);
      supported = *rejection != NULL;
    }
  }
  wasm_importtype_vec_delete(&imports);
  return supported;
}

// The compiler emits a fixed-size table with one slot per selected test.
static uint32_t slots(wasmtime_module_t *module) {
  wasm_exporttype_vec_t exports;
  wasmtime_module_exports(module, &exports);
  uint32_t count = 0;
  for (size_t i = 0; i < exports.size; ++i) {
    const wasm_name_t *name = wasm_exporttype_name(exports.data[i]);
    if (name->size < 8 || memcmp(name->data, "dx.test:", 8)) continue;
    const wasm_tabletype_t *table =
        wasm_externtype_as_tabletype_const(wasm_exporttype_type(exports.data[i]));
    if (table) {
      count = wasm_tabletype_limits(table)->min;
      break;
    }
  }
  wasm_exporttype_vec_delete(&exports);
  return count;
}

// A worker owns every seed of one test up to its first failure.
static void *checks(void *data) {
  struct batch *b = data;
  for (;;) {
    uint64_t i = atomic_fetch_add_explicit(&b->next, 1, memory_order_relaxed);
    if (i >= b->count) return NULL;
    size_t length;
    FILE *out = open_memstream(&b->rows[i], &length);
    if (!out) continue;
    uint64_t count;
    run_test(out, b, i, &count);
    require(count == b->count && !ferror(out) && !fclose(out));
  }
}

struct queue {
  struct batch *suites;
  int count;
};

static void *drain(void *data) {
  struct queue *q = data;
  for (int i = 0; i < q->count; i++) {
    if (q->suites[i].rows) checks(&q->suites[i]);
  }
  return NULL;
}

// Include the calling thread in both the requested limit and the affinity mask.
static int worker_count(int limit, uint64_t total) {
  if (limit < 2 || total < 2) return 1;
  cpu_set_t mask;
  if (sched_getaffinity(0, sizeof mask, &mask)) return 1;
  int cpus = CPU_COUNT(&mask);
  if (limit > cpus) limit = cpus;
  return (uint64_t)limit > total ? (int)total : limit;
}

// The caller drains any remaining work even if the host cannot create threads.
static void parallel(int limit, void *(*work)(void *), void *queue) {
  pthread_t *workers = limit > 1 ? calloc(limit - 1, sizeof *workers) : NULL;
  int started = 0;
  while (workers && started + 1 < limit && !pthread_create(&workers[started], NULL, work, queue)) started++;
  work(queue);
  while (started) require(!pthread_join(workers[--started], NULL));
  free(workers);
}

// Move on as soon as every test has an owner, even if earlier tests are still running.
static void schedule(struct batch *suites, int count, int limit) {
  uint64_t total = 0;
  for (int i = 0; i < count; i++) total += suites[i].count;
  limit = worker_count(limit, total);
  if (limit < 2) return;
  for (int i = 0; i < count; i++)
    suites[i].rows = calloc(suites[i].count, sizeof *suites[i].rows);
  struct queue queue = {suites, count};
  parallel(limit, drain, &queue);
}

static void release_rows(struct batch *b) {
  if (!b->rows) return;
  for (uint64_t i = 0; i < b->count; i++) free(b->rows[i]);
  free(b->rows);
}

static bool report(FILE *out, struct batch *b) {
  uint64_t count = b->count ? b->count : 1;
  fputc('[', out);
  for (uint64_t i = 0; i < count; ++i) {
    // Missing buffers identify tests that never started, so no test is replayed.
    if (b->rows && b->rows[i]) fputs(b->rows[i], out);
    else run_test(out, b, i, &count);
  }
  return fputs("]\n", out) >= 0 && !fflush(out);
}

static bool execute(FILE *out, wasm_engine_t *engine, wasmtime_module_t *module, int32_t seed,
                    int32_t cases, struct pool pool, wasmtime_instance_pre_t *wasi) {
  // Even a small module can contain several expensive tests.
  struct batch batch = {.engine = engine, .module = module, .seed = seed, .cases = cases,
                        .count = slots(module), .pool = pool, .wasi = wasi};
  schedule(&batch, 1, 12);
  bool ok = report(out, &batch);
  release_rows(&batch);
  return ok;
}

struct compiled {
  char *rejection;
  wasm_engine_t *engine;
  wasmtime_instance_pre_t *wasi;
  wasmtime_module_t *module;
  uint8_t *bytes;
  // The saved image can include a literal pool after the executable prefix.
  size_t size, stored, saved_pool;
  bool pooled;
};

struct session {
  wasm_engine_t *engine, *edits;
  struct compiled active, previous;
  struct pool pool;
  bool focused, quick;
  int32_t seed, cases;
  const char *tools, *compiler;
  char *path, identity[65];
  bool attempted;
  char **dirs;
  struct grants grants;
  struct stat image;
};

static bool current(struct session *s) {
  struct stat info;
  if (s->compiler && (stat(s->compiler, &info) || !same(&s->image, &info) ||
      s->image.st_size != info.st_size || s->image.st_ctim.tv_sec != info.st_ctim.tv_sec ||
      s->image.st_ctim.tv_nsec != info.st_ctim.tv_nsec)) return false;
  return unchanged(s->dirs, &s->grants);
}

static void release_module(struct compiled *m) {
  if (m->wasi) wasmtime_instance_pre_delete(m->wasi);
  if (m->module) wasmtime_module_delete(m->module);
  free(m->rejection);
  free(m->bytes);
  *m = (struct compiled){0};
}

static void clear(struct session *s) {
  free(s->pool.bytes);
  s->pool = (struct pool){0};
  release_module(&s->active);
  release_module(&s->previous);
}

// Hash stdin and optionally a compiler image with the launcher's existing checksum tool.
static bool digest(struct worker hash, bool ok, char sum[64], char *compiler) {
  if (fclose(hash.send)) ok = false;
  char rows[132];
  size_t length = compiler ? sizeof rows : 68;
  if (fread(rows, 1, length, hash.receive) != length || memcmp(rows + 64, "  -", 4)) ok = false;
  while (getc(hash.receive) != EOF) {}
  fclose(hash.receive);
  int status;
  pid_t pid;
  do pid = waitpid(hash.pid, &status, 0); while (pid < 0 && errno == EINTR);
  if (!ok || pid < 0 || status) return false;
  memcpy(sum, rows, 64);
  if (compiler) memcpy(compiler, rows + 68, 64);
  return true;
}

// Overlap compiler verification with worker startup and still check its identity on each request.
static void selection(struct session *s, const char *entry, const char *filter) {
  const char *cache = getenv("DX_TEST_CACHE");
  if (!cache || !*cache || !s->compiler) return;
  char key[65] = {0};
  char *args[] = {"sha256sum", "-z", "-", "--", (char *)s->compiler, NULL};
  struct worker hash = start(args, true);
  bool ok = fprintf(hash.send, "%s%c%s%c%s%c%s", s->dirs[0], 0, s->dirs[1], 0, entry, 0, filter) > 0;
  if (digest(hash, ok, key, s->identity) && current(s) &&
      asprintf(&s->path, "%s/%s", cache, key) < 0) s->path = NULL;
}

// The compiler independently verifies the source hashes in the input report.
static bool proof(struct session *s, const char *record, char sum[64]) {
  char *args[] = {"sha256sum", "-z", NULL};
  struct worker hash = start(args, true);
  bool ok = fprintf(hash.send, "%s%s\n%s", s->identity, s->path, record) > 0 &&
            fwrite(s->active.bytes, 1, s->active.stored, hash.send) == s->active.stored;
  return digest(hash, ok, sum, NULL) && current(s);
}

static void save(struct session *s, const char *record) {
  char sum[64], *stage;
  if (s->active.stored + strlen(record) + sizeof sum > 64 * 1024 * 1024 ||
      !proof(s, record, sum) || asprintf(&stage, "%s.XXXXXX", s->path) < 0) return;
  int fd = mkstemp(stage);
  if (fd >= 0) {
    FILE *out = fdopen(fd, "wb");
    if (out) {
      bool ok = fwrite(sum, 1, sizeof sum, out) == sizeof sum && fputs(record, out) >= 0 &&
                fwrite(s->active.bytes, 1, s->active.stored, out) == s->active.stored;
      if (!fclose(out) && ok) rename(stage, s->path);
    } else close(fd);
    unlink(stage);
  }
  free(stage);
}

static char *restore(struct session *s) {
  int fd = open(s->path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK);
  if (fd < 0) return NULL;
  struct stat st;
  char stored[64], sum[64], *record = NULL;
  size_t cap = 0;
  FILE *in = fdopen(fd, "rb");
  if (!in) { close(fd); return NULL; }
  if (!fstat(fd, &st) && S_ISREG(st.st_mode) && st.st_size <= 64 * 1024 * 1024 &&
      fread(stored, 1, sizeof stored, in) == sizeof stored) {
    ssize_t n = getline(&record, &cap, in);
    if (n > 0 && record[n-1] == '\n' && strlen(record) == (size_t)n && st.st_size > 64 + n) {
      s->active.stored = st.st_size - 64 - n;
      s->active.bytes = malloc(s->active.stored);
      if (s->active.bytes && fread(s->active.bytes, 1, s->active.stored, in) == s->active.stored &&
          proof(s, record, sum) && !memcmp(sum, stored, sizeof sum)) {
        fclose(in);
        return record;
      }
      clear(s);
    }
  }
  fclose(in);
  free(record);
  return NULL;
}

enum engine_mode { SUITE, TRANSIENT, DISPLAY, TIMED };

static wasm_engine_t *test_engine(enum engine_mode mode) {
  wasm_config_t *config = command_config(mode == SUITE);
  if (mode == TIMED) wasmtime_config_epoch_interruption_set(config, true);
  if (mode == DISPLAY && !enable_command_cache(config)) {
    wasm_config_delete(config);
    return NULL;
  }
  wasmtime_config_wasm_exceptions_set(config, true);
  if (mode != SUITE) {
    wasmtime_config_cranelift_opt_level_set(config, WASMTIME_OPT_LEVEL_NONE);
    wasmtime_config_cranelift_regalloc_algorithm_set(config, WASMTIME_REGALLOC_SINGLE_PASS);
  }
  return wasm_engine_new_with_config(config);
}

// Bound the extra module kept for undo in both directions.
static bool edit_size(size_t size) {
  return size > 256 * 1024 && size <= 2 * 1024 * 1024;
}

static bool matches_module(struct compiled *m, const uint8_t *bytes, size_t size, bool pooled) {
  return m->module && m->pooled == pooled && size == m->size && !memcmp(bytes, m->bytes, size);
}

// Wasmtime uses the same code for division and remainder by zero.
static const char *eval_trap(wasm_trap_t *trap, struct compiled *m) {
  wasmtime_trap_code_t code;
  if (!wasmtime_trap_code(trap, &code)) return "WebAssembly trap";
  switch (code) {
    case WASMTIME_TRAP_CODE_INTEGER_DIVISION_BY_ZERO: {
      wasm_frame_vec_t frames;
      wasm_trap_trace(trap, &frames);
      size_t offset = frames.size ? wasm_frame_module_offset(frames.data[0]) : m->size;
      wasm_frame_vec_delete(&frames);
      uint8_t op = offset < m->size ? m->bytes[offset] : 0;
      if (op == 0x6f || op == 0x70 || op == 0x81 || op == 0x82) return "remainder by zero";
      return "divide by zero";
    }
    case WASMTIME_TRAP_CODE_INTEGER_OVERFLOW: return "divide result unrepresentable";
    case WASMTIME_TRAP_CODE_UNREACHABLE_CODE_REACHED: return "unreachable";
    case WASMTIME_TRAP_CODE_ARRAY_OUT_OF_BOUNDS: return "array element access out of bounds";
    case WASMTIME_TRAP_CODE_MEMORY_OUT_OF_BOUNDS: return "memory access out of bounds";
    case WASMTIME_TRAP_CODE_BAD_CONVERSION_TO_INTEGER: return "float unrepresentable in integer range";
    case WASMTIME_TRAP_CODE_STACK_OVERFLOW: return "Maximum call stack size exceeded";
    case WASMTIME_TRAP_CODE_NULL_REFERENCE: return "dereferencing a null pointer";
    case WASMTIME_TRAP_CODE_CAST_FAILURE: return "illegal cast";
    default: return "WebAssembly trap";
  }
}

// A timed or interactive evaluator shares one watchdog across fresh stores.
struct deadline {
  wasm_engine_t *engine;
  int ms;
  char diagnostic[64];
  pthread_t thread;
  pthread_mutex_t lock;
  pthread_cond_t changed;
  struct timespec expires;
  bool armed, stop, terminal, interrupted;
};

// The terminal editor sends only cancellation while a request is outstanding.
static bool cancellation_pending(void) {
  struct pollfd input = {.fd = STDIN_FILENO, .events = POLLIN};
  return poll(&input, 1, 0) > 0;
}

static struct timespec after_ms(int ms) {
  struct timespec at;
  clock_gettime(CLOCK_MONOTONIC, &at);
  at.tv_nsec += (ms % 1000) * 1000000L;
  at.tv_sec += ms / 1000 + at.tv_nsec / 1000000000;
  at.tv_nsec %= 1000000000;
  return at;
}

static void *watch_deadline(void *data) {
  struct deadline *d = data;
  pthread_mutex_lock(&d->lock);
  while (!d->stop) {
    if (!d->armed) {
      pthread_cond_wait(&d->changed, &d->lock);
      continue;
    }
    // A new request may have armed a different deadline before this thread reacquires the lock.
    struct timespec at = d->expires;
    bool expires = d->ms != 0;
    if (d->terminal) {
      struct timespec check = after_ms(10);
      if (!expires || check.tv_sec < at.tv_sec || (check.tv_sec == at.tv_sec && check.tv_nsec < at.tv_nsec)) {
        at = check;
        expires = false;
      }
    }
    int rc = pthread_cond_timedwait(&d->changed, &d->lock, &at);
    if (rc == ETIMEDOUT && d->armed) {
      bool timeout = expires && at.tv_sec == d->expires.tv_sec && at.tv_nsec == d->expires.tv_nsec;
      d->interrupted = d->terminal && cancellation_pending();
      if (!timeout && !d->interrupted) continue;
      d->armed = false;
      wasmtime_engine_increment_epoch(d->engine);
    }
  }
  pthread_mutex_unlock(&d->lock);
  return NULL;
}

static bool start_deadline(struct deadline *d, wasm_engine_t *engine, int ms) {
  d->engine = engine;
  d->ms = ms;
  snprintf(d->diagnostic, sizeof d->diagnostic, "execution timed out after %d ms", ms);
  pthread_condattr_t attr;
  if (pthread_condattr_init(&attr)) return false;
  bool ok = !pthread_condattr_setclock(&attr, CLOCK_MONOTONIC) &&
            !pthread_cond_init(&d->changed, &attr) && !pthread_mutex_init(&d->lock, NULL);
  pthread_condattr_destroy(&attr);
  return ok && !pthread_create(&d->thread, NULL, watch_deadline, d);
}

static void stop_deadline(struct deadline *d) {
  pthread_mutex_lock(&d->lock);
  d->stop = true;
  pthread_cond_signal(&d->changed);
  pthread_mutex_unlock(&d->lock);
  pthread_join(d->thread, NULL);
  pthread_cond_destroy(&d->changed);
  pthread_mutex_destroy(&d->lock);
}

// Instantiation and formatting run outside the deadline.
static wasmtime_error_t *invoke_value(struct deadline *d, wasmtime_context_t *ctx,
                                      const wasmtime_func_t *value, wasmtime_val_t *results,
                                      size_t count, wasm_trap_t **trap) {
  if (!d) return wasmtime_func_call(ctx, value, NULL, 0, results, count, trap);
  if (d->terminal && cancellation_pending()) {
    *trap = wasmtime_trap_new("interrupted", 11);
    return NULL;
  }
  pthread_mutex_lock(&d->lock);
  wasmtime_context_set_epoch_deadline(ctx, 1);
  d->expires = after_ms(d->ms);
  d->interrupted = false;
  d->armed = true;
  pthread_cond_signal(&d->changed);
  pthread_mutex_unlock(&d->lock);
  wasmtime_error_t *error = wasmtime_func_call(ctx, value, NULL, 0, results, count, trap);
  pthread_mutex_lock(&d->lock);
  d->armed = false;
  wasmtime_context_set_epoch_deadline(ctx, INT64_MAX);
  pthread_cond_signal(&d->changed);
  pthread_mutex_unlock(&d->lock);
  return error;
}

static const char *value_failure(struct deadline *d, wasm_trap_t *trap, struct compiled *expression) {
  wasmtime_trap_code_t code;
  if (d && wasmtime_trap_code(trap, &code) && code == WASMTIME_TRAP_CODE_INTERRUPT)
    return d->interrupted ? "interrupted" : d->diagnostic;
  return eval_trap(trap, expression);
}

struct timed_call {
  wasmtime_func_t value;
  struct deadline *timer;
  struct compiled *expression;
  const char *failure;
};

// Retain the guest diagnostic before Wasmtime wraps the trap at the helper boundary.
static wasm_trap_t *timed_value(void *data, wasmtime_caller_t *caller, const wasmtime_val_t *args,
                                size_t nargs, wasmtime_val_t *results, size_t nresults) {
  (void)args;
  (void)nargs;
  struct timed_call *call = data;
  wasm_trap_t *trap = NULL;
  wasmtime_error_t *error = invoke_value(call->timer, wasmtime_caller_context(caller), &call->value,
                                         results, nresults, &trap);
  if (error) {
    wasmtime_error_delete(error);
    return wasmtime_trap_new("invalid expression call", 23);
  }
  if (trap) call->failure = value_failure(call->timer, trap, call->expression);
  return trap;
}

struct display_command {
  struct timed_call *deadline;
  wasmtime_module_t *module;
  int argc;
  const char *argv[5];
};

// The checked type can contain spaces, so only tabs separate helper arguments.
static bool display_args(struct display_command *command, char *line, ssize_t *size) {
  if (*size <= 0 || line[*size-1] != '\n' || memchr(line, 0, *size)) return false;
  char *tab = strchr(line, '\t');
  if (!tab) return true;
  line[*size-1] = 0;
  *size = tab - line + 1;
  *tab = '\n';
  command->argv[command->argc++] = "eval";
  char *rest = tab + 1;
  while (rest) {
    if ((size_t)command->argc == sizeof command->argv / sizeof *command->argv) return false;
    const char *arg = strsep(&rest, "\t");
    if (!*arg) return false;
    command->argv[command->argc++] = arg;
  }
  return true;
}

// The expression has already been instantiated with at most a private literal pool.
// Only the trusted display command receives WASI and its stdout is private to this request.
static bool eval_display(struct worker w, wasm_engine_t *engine, wasmtime_context_t *context,
                         wasmtime_instance_t *instance, struct display_command *command, wasm_trap_t **trap) {
  char *data = NULL;
  size_t size = 0;
  FILE *file = open_memstream(&data, &size);
  if (!file) return false;
  wasmtime_linker_t *linker = wasmtime_linker_new(engine);
  wasi_config_t *wasi = wasi_config_new();
  if (command->argc && !wasi_config_set_argv(wasi, command->argc, command->argv)) {
    wasi_config_delete(wasi);
    wasmtime_linker_delete(linker);
    fclose(file);
    free(data);
    return false;
  }
  wasi_config_set_stdout_custom(wasi, stream_write, file, NULL);
  wasmtime_error_t *error = wasmtime_context_set_wasi(context, wasi);
  if (!error) error = wasmtime_linker_define_wasi(linker);
  if (!error && command->deadline) {
    wasm_functype_t *type = wasmtime_func_type(context, &command->deadline->value);
    error = wasmtime_linker_define_func(linker, "expr", 4, "value", 5, type, timed_value, command->deadline, NULL);
    wasm_functype_delete(type);
  } else if (!error) {
    error = wasmtime_linker_define_instance(linker, context, "expr", 4, instance);
  }
  wasmtime_instance_t display;
  if (!error) error = wasmtime_linker_instantiate(linker, context, command->module, &display, trap);
  if (!error && !*trap) error = call_start(context, &display, trap);
  wasmtime_linker_delete(linker);
  int status;
  bool ok = !error || (wasmtime_error_exit_status(error, &status) && !status);
  if (error) wasmtime_error_delete(error);
  if (fclose(file) || *trap || !size || data[size-1] != '\n' || memchr(data, '\n', size-1)) ok = false;
  if (ok && w.send != stdout) ok = fputs("display ", w.send) >= 0;
  if (ok) ok = fwrite(data, 1, size, w.send) == size;
  free(data);
  return ok;
}

// Wasmtime CLI deadlines can interrupt a preload before the value function starts.
static int timed_display(int argc, char **argv) {
  char *end;
  long ms = strtol(argv[0], &end, 10);
  if (argc > 6 || *end || ms < 1 || ms > INT32_MAX) return 2;
  struct deadline timer = {0};
  struct compiled expression = {0};
  struct timed_call call = {.timer = &timer, .expression = &expression};
  wasm_engine_t *engine = test_engine(TIMED);
  if (!engine || !start_deadline(&timer, engine, ms)) return 1;
  wasmtime_store_t *store = wasmtime_store_new(engine, NULL, NULL);
  wasmtime_context_t *context = wasmtime_store_context(store);
  wasmtime_context_set_epoch_deadline(context, INT64_MAX);
  expression.bytes = read_command_bytes(stdin, &expression.size);
  check(wasmtime_module_new(engine, expression.bytes, expression.size, &expression.module), NULL);
  wasmtime_instance_t instance;
  wasm_trap_t *trap = NULL;
  wasmtime_error_t *error = instantiate(context, expression.module, (struct pool){0}, &instance, &trap);
  check(error, trap);
  wasmtime_extern_t value;
  if (!wasmtime_instance_export_get(context, &instance, "value", 5, &value) ||
      value.kind != WASMTIME_EXTERN_FUNC) return 1;
  call.value = value.of.func;
  FILE *file = fopen(argv[1], "rb");
  if (!file) return 1;
  struct display_command command = {.deadline = &call, .module = read_command(engine, file), .argc = argc - 1};
  for (int i = 1; i < argc; i++) command.argv[i-1] = argv[i];
  bool ok = eval_display((struct worker){.send = stdout}, engine, context, &instance, &command, &trap);
  stop_deadline(&timer);
  if (call.failure) {
    if (trap) wasm_trap_delete(trap);
    if (call.failure != timer.diagnostic) fprintf(stderr, "%s\n", call.failure);
  } else check(NULL, trap);
  wasmtime_extern_delete(&value);
  wasmtime_module_delete(command.module);
  wasmtime_module_delete(expression.module);
  free(expression.bytes);
  wasmtime_store_delete(store);
  wasm_engine_delete(engine);
  return call.failure == timer.diagnostic ? 124 : ok ? 0 : 1;
}

static bool valid_pool_size(size_t size) {
  return size && size <= 2 * 1024 * 1024 && !(size % 2);
}

static bool read_pool(FILE *input, size_t size, struct pool *pool) {
  if (!valid_pool_size(size)) return false;
  free(pool->bytes);
  *pool = (struct pool){malloc(size), size};
  return pool->bytes && fread(pool->bytes, 1, size, input) == size;
}

enum { eval_entries = 16, eval_small = 16 * 1024 };

struct eval_cache {
  struct compiled recent[eval_entries], large;
};

// Keep small modules in recency order and reuse larger ones only on consecutive requests.
static struct compiled *eval_slot(struct eval_cache *cache, const uint8_t *bytes, size_t size, bool pooled) {
  if (size > eval_small) {
    if (!matches_module(&cache->large, bytes, size, pooled)) release_module(&cache->large);
    return &cache->large;
  }
  if (cache->large.module) release_module(&cache->large);
  struct compiled *recent = cache->recent;
  size_t i = 0;
  while (i < eval_entries && recent[i].module && !matches_module(&recent[i], bytes, size, pooled)) i++;
  if (i == eval_entries) release_module(&recent[--i]);
  if (i) {
    struct compiled selected = recent[i];
    memmove(recent + 1, recent, i * sizeof *recent);
    recent[0] = selected;
  }
  return recent;
}

// Only compiled code survives a request, even when consecutive expressions are identical.
static bool eval_value(struct worker w, wasm_engine_t *engine, struct eval_cache *cache, size_t size,
                       struct display_command *command, struct pool pool, struct deadline *timer) {
  uint8_t *bytes = malloc(size);
  if (!bytes || fread(bytes, 1, size, w.receive) != size) {
    free(bytes);
    return false;
  }
  // A cancelled compilation still owes the compiler a reply for its complete frame.
  if (timer && timer->terminal && cancellation_pending()) {
    free(bytes);
    return fputs("trap interrupted\n", w.send) >= 0 && !fflush(w.send);
  }
  struct compiled *m = eval_slot(cache, bytes, size, pool.size != 0);
  if (m->module) {
    free(bytes);
  } else {
    *m = (struct compiled){.engine = engine, .bytes = bytes, .size = size, .pooled = pool.size != 0};
    wasmtime_error_t *error = wasmtime_module_new(engine, bytes, size, &m->module);
    if (error) {
      wasmtime_error_delete(error);
      return false;
    }
    if (!prepare_imports(m->module, m->pooled, NULL, NULL, NULL)) return false;
  }
  wasmtime_store_t *store = wasmtime_store_new(engine, NULL, NULL);
  wasmtime_context_t *context = wasmtime_store_context(store);
  wasmtime_instance_t instance;
  wasm_trap_t *trap = NULL;
  if (timer) wasmtime_context_set_epoch_deadline(context, INT64_MAX);
  wasmtime_error_t *error = instantiate(context, m->module, pool, &instance, &trap);
  bool ok = false;
  if (error) goto done;
  wasmtime_val_t result;
  if (!trap && command->module) {
    struct timed_call call = {.timer = timer, .expression = m};
    wasmtime_extern_t value;
    if (timer) {
      if (!wasmtime_instance_export_get(context, &instance, "value", 5, &value) ||
          value.kind != WASMTIME_EXTERN_FUNC) goto done;
      call.value = value.of.func;
      command->deadline = &call;
    }
    ok = eval_display(w, engine, context, &instance, command, &trap);
    if (timer) wasmtime_extern_delete(&value);
    if (call.failure) {
      if (trap) wasm_trap_delete(trap);
      ok = fprintf(w.send, "trap %s\n", call.failure) > 0;
      goto done;
    }
    if (!trap) goto done;
  }
  if (!trap) {
    wasmtime_extern_t value;
    if (!wasmtime_instance_export_get(context, &instance, "value", 5, &value)) goto done;
    if (value.kind != WASMTIME_EXTERN_FUNC) {
      wasmtime_extern_delete(&value);
      goto done;
    }
    error = invoke_value(timer, context, &value.of.func, &result, 1, &trap);
    wasmtime_extern_delete(&value);
    if (error) goto done;
  }
  if (trap) {
    ok = fprintf(w.send, "trap %s\n", value_failure(timer, trap, m)) > 0;
    wasm_trap_delete(trap);
  } else if (result.kind == WASMTIME_I32 || result.kind == WASMTIME_I64) {
    int64_t n = result.kind == WASMTIME_I32 ? result.of.i32 : result.of.i64;
    ok = fprintf(w.send, "value %" PRId64 "\n", n) > 0;
  }
done:
  if (error) wasmtime_error_delete(error);
  wasmtime_store_delete(store);
  return ok && !fflush(w.send);
}

struct eval_helper {
  const char *name, *path;
  wasmtime_module_t *module;
};

// Only helper modules enter the persistent cache.
// The helper and expression must share an engine to exchange WasmGC references.
static wasmtime_module_t *display_module(wasm_engine_t *engine, wasm_engine_t *displays, FILE *file) {
  if (!displays) return read_command(engine, file);
  size_t size;
  unsigned char *bytes = read_command_bytes(file, &size);
  wasmtime_module_t *compiled, *module;
  wasmtime_error_t *error = wasmtime_module_new(displays, bytes, size, &compiled);
  if (!error) {
    wasm_byte_vec_t image;
    error = wasmtime_module_serialize(compiled, &image);
    wasmtime_module_delete(compiled);
    if (!error) {
      // Only deserialize the image returned directly by Wasmtime in this process.
      error = wasmtime_module_deserialize(engine, (const uint8_t *)image.data, image.size, &module);
      wasm_byte_vec_delete(&image);
    }
  }
  if (error) {
    wasmtime_error_delete(error);
    check(wasmtime_module_new(engine, bytes, size, &module), NULL);
  }
  free(bytes);
  return module;
}

// Forward exactly one expression before switching the compiler pipe to runtime replies.
// A CR completes a request immediately even if the optional LF arrives later.
static int eval_request(FILE *send, bool *after_cr) {
  int c = getchar_unlocked();
  if (*after_cr && c == '\n') c = getchar_unlocked();
  if (c == EOF) return ferror(stdin) ? -1 : 0;
  while (c != EOF && c != '\n' && c != '\r') {
    if (putc_unlocked(c, send) == EOF) return -1;
    c = getchar_unlocked();
  }
  *after_cr = c == '\r';
  if (ferror(stdin) || putc('\n', send) == EOF || fflush(send)) return -1;
  return 1;
}

static bool finish_eval(struct worker w) {
  fclose(w.send);
  fclose(w.receive);
  int child;
  while (waitpid(w.pid, &child, 0) < 0) if (errno != EINTR) return false;
  return WIFEXITED(child) && !WEXITSTATUS(child);
}

// Only the caller supplies paths and the dX compiler selects among available names.
static int eval_stream(char **args) {
  signal(SIGPIPE, SIG_IGN);
  bool terminal = !strcmp(args[0], "--terminal");
  bool plain = terminal || !strcmp(args[0], "--lines");
  if (plain) {
    if (!args[1]) return 2;
    args++;
  }
  long ms = 0;
  if (!strcmp(args[0], "--timeout")) {
    if (!args[1] || !args[2]) return 2;
    char *end;
    ms = strtol(args[1], &end, 10);
    if (*end || ms < 1 || ms > INT32_MAX) return 2;
    args += 2;
  }
  char **runner = args;
  while (!strcmp(*runner, "--helper")) {
    if (!runner[1] || !runner[2] || !runner[3]) return 2;
    const char *name = runner[1];
    if (!*name || name[strspn(name, "abcdefghijklmnopqrstuvwxyz0123456789-")] ||
        !strcmp(name, "scalar") || !strcmp(name, "preview")) return 2;
    for (char **p = args; p < runner; p += 3) if (!strcmp(name, p[1])) return 2;
    runner += 3;
  }
  struct eval_helper *helpers = calloc((runner - args) / 3, sizeof *helpers);
  if (runner != args && !helpers) return 1;
  char *names = NULL;
  size_t length = 0;
  FILE *list = open_memstream(&names, &length);
  if (!list) return 1;
  if (fputs("@pool @native ", list) < 0) return 1;
  size_t available = 0;
  for (; args < runner; args += 3) {
    const char *name = args[1], *path = args[2];
    struct stat info;
    if (stat(path, &info) || !S_ISREG(info.st_mode) || access(path, R_OK)) continue;
    if (fprintf(list, "%s%s", available ? " " : "", name) < 0) return 1;
    helpers[available++] = (struct eval_helper){.name = name, .path = path};
  }
  if (fclose(list) || setenv("DX_EVAL_HELPERS", names, 1)) return 1;
  free(names);
  struct worker w = start(runner, false);
  struct deadline timer = {.terminal = terminal};
  bool interruptible = ms || terminal;
  wasm_engine_t *engine = test_engine(interruptible ? TIMED : TRANSIENT);
  wasm_engine_t *displays = NULL;
  bool tried_displays = false;
  struct eval_cache cache = {0};
  struct pool pool = {0};
  char *line = NULL;
  size_t cap = 0, size;
  ssize_t n;
  int status = 1;
  bool watching = engine && interruptible && start_deadline(&timer, engine, ms);
  if (!engine || (interruptible && !watching)) goto done;
  if (terminal) {
    // Leave a queued cancellation in the pipe where the watchdog can see it.
    if (setvbuf(stdin, NULL, _IONBF, 0)) goto done;
    if (getline(&line, &cap, w.receive) != 9 || strcmp(line, "DXVALUE1\n")) goto done;
    if (fputs(line, stdout) < 0 || fflush(stdout)) goto done;
  }
  bool after_cr = false;
  int request;
  while ((request = eval_request(w.send, &after_cr)) > 0) {
    n = getline(&line, &cap, w.receive);
    if (frame_size("DXPOOL1 ", line, n, &size)) {
      if (!read_pool(w.receive, size, &pool)) goto done;
      n = getline(&line, &cap, w.receive);
    }
    struct display_command command = {0};
    for (size_t i = 0; i < available; i++) {
      struct eval_helper *item = &helpers[i];
      size_t prefix = strlen(item->name);
      if (n <= (ssize_t)prefix || line[prefix] != ' ' || memcmp(line, item->name, prefix)) continue;
      if (!display_args(&command, line, &n) || !frame_size(" ", line + prefix, n - prefix, &size)) goto done;
      if (!item->module) {
        FILE *file = fopen(item->path, "rb");
        if (!file) goto done;
        if (!tried_displays) {
          tried_displays = true;
          // Untimed cached helpers lack epoch checks and cannot share the timed engine.
          if (!interruptible && native_cache_enabled()) displays = test_engine(DISPLAY);
        }
        item->module = display_module(engine, displays, file);
      }
      command.module = item->module;
      break;
    }
    if (command.module || frame_size("scalar ", line, n, &size)) {
      if (size < 8 || !eval_value(w, engine, &cache, size, &command, pool, watching ? &timer : NULL)) goto done;
      free(pool.bytes);
      pool = (struct pool){0};
      n = getline(&line, &cap, w.receive);
    }
    if (pool.size || n < 2 || line[n-1] != '\n') goto done;
    if (terminal) {
      if (strcmp(line, "reply\n")) goto done;
      n = getdelim(&line, &cap, 0, w.receive);
      if (n < 1 || line[n-1] || fwrite(line, 1, n, stdout) != (size_t)n || fflush(stdout)) goto done;
      // Do not forward a queued cancellation after the compiler has acknowledged :quit.
      if (n == 2 && line[0] == '!') {
        status = 0;
        break;
      }
      continue;
    }
    // Older compiler streams can still send a general preview for an unavailable helper.
    if (!strncmp(line, "preview {", 9)) {
      FILE *out = plain ? stderr : stdout;
      const char *message = plain ? "missing native display helper\n"
        : "{\"ok\":false,\"diagnostic\":\"missing native display helper\"}\n";
      if (fputs(message, out) < 0 || fflush(out)) goto done;
      continue;
    }
    size_t offset = 0;
    if (plain) {
      if (n == 5 && !memcmp(line, "skip\n", 5)) continue;
      if (strncmp(line, "print ", 6)) goto done;
      offset = 6;
    } else if (line[0] != '{') goto done;
    size_t bytes = (size_t)n - offset;
    if (fwrite(line + offset, 1, bytes, stdout) != bytes || fflush(stdout)) goto done;
  }
  if (!request) status = 0;
done:
  if (watching) stop_deadline(&timer);
  free(pool.bytes);
  free(line);
  release_module(&cache.large);
  for (size_t i = 0; i < eval_entries; i++) release_module(&cache.recent[i]);
  for (size_t i = 0; i < available; i++)
    if (helpers[i].module) wasmtime_module_delete(helpers[i].module);
  free(helpers);
  if (displays) wasm_engine_delete(displays);
  if (engine) wasm_engine_delete(engine);
  if (!finish_eval(w)) status = 1;
  return status;
}

static size_t executable_size(const uint8_t *data, size_t size, struct pool *pool, char **listing);

static size_t pool_offset(const uint8_t *bytes) {
  uint32_t value;
  memcpy(&value, bytes, sizeof value);
  return le32toh(value);
}

// Each edit is relative to the saved image, including undo after a length change.
static bool replace_rows(struct session *s, FILE *input, size_t size) {
  struct compiled *m = &s->active;
  if (!m->module || !m->pooled || m->stored <= m->size || m->saved_pool < 4 ||
      m->saved_pool > m->stored - m->size || size < 4 || !valid_pool_size(size)) return false;
  const uint8_t *base = m->bytes + m->stored - m->saved_pool;
  size_t original = pool_offset(base);
  if (original < 4 || original > m->saved_pool) return false;
  struct pool frame = {0};
  uint8_t *bytes = NULL;
  if (!read_pool(input, size, &frame)) goto fail;
  size_t prefix = pool_offset(frame.bytes);
  if (prefix < 4 || prefix > size || prefix % 4) goto fail;
  size_t total = prefix + m->saved_pool - original;
  size_t count = 0;
  if (prefix < size) {
    if (size - prefix < 4) goto fail;
    count = pool_offset(frame.bytes + prefix);
    if (!count || count >= prefix / 4 || count >= original / 4) goto fail;
    total = pool_offset(frame.bytes + count * 4);
    if (total < prefix || pool_offset(base + count * 4) != m->saved_pool) goto fail;
  }
  if (!valid_pool_size(total) || !(bytes = malloc(total))) goto fail;
  memcpy(bytes, frame.bytes, prefix);
  size_t src = original, dst = prefix;
  // The frame ends with ordered slot numbers and their new UTF-16 bytes.
  for (size_t at = prefix + 4; at < size;) {
    if (size - at < 4) goto fail;
    size_t slot = pool_offset(frame.bytes + at);
    at += 4;
    if (slot >= count) goto fail;
    size_t old = pool_offset(base + slot * 4), next = pool_offset(base + (slot + 1) * 4);
    size_t start = pool_offset(bytes + slot * 4), end = pool_offset(bytes + (slot + 1) * 4);
    if (old < src || old >= next || next > m->saved_pool || start < dst || start >= end ||
        end > total || start - dst != old - src || end - start > size - at ||
        (old | next | start | end) % 2) goto fail;
    memcpy(bytes + dst, base + src, old - src);
    memcpy(bytes + start, frame.bytes + at, end - start);
    at += end - start;
    src = next;
    dst = end;
  }
  if (total - dst != m->saved_pool - src) goto fail;
  memcpy(bytes + dst, base + src, total - dst);
  free(frame.bytes);
  free(s->pool.bytes);
  s->pool = (struct pool){bytes, total};
  return true;
fail:
  free(bytes);
  free(frame.bytes);
  return false;
}

static bool install(struct session *s, FILE *input, const char *header, ssize_t length) {
  size_t size;
  char next[32];
  bool pooled = frame_size("DXPOOL1 ", header, length, &size);
  if (pooled) {
    if (!read_pool(input, size, &s->pool) || !fgets(next, sizeof next, input)) return false;
    header = next;
    length = strlen(next);
  }
  if (!frame_size("DXTEST1 ", header, length, &size) || (pooled && !size)) return false;
  // Reuse frames keep the current pool while a standalone module supersedes it.
  if (size && !pooled) {
    free(s->pool.bytes);
    s->pool = (struct pool){0};
  }
  // A zero frame confirms the worker checked every input of the retained suite.
  uint8_t *bytes;
  if (!size) {
    if (s->active.module || !s->active.bytes) return s->active.module != NULL;
    bytes = s->active.bytes;
    size = s->active.stored;
    s->active.bytes = NULL;
  } else {
    bytes = malloc(size);
    if (!bytes || fread(bytes, 1, size, input) != size) {
      free(bytes);
      return false;
    }
    if (matches_module(&s->active, bytes, size, pooled)) {
      free(bytes);
      return true;
    }
    if (matches_module(&s->previous, bytes, size, pooled)) {
      free(bytes);
      struct compiled previous = s->previous;
      s->previous = s->active;
      s->active = previous;
      return true;
    }
  }
  // Keep the complete saved image for the proof and compare only executable bytes on later edits.
  size_t stored = size;
  if (!s->active.module && !pooled) {
    size = executable_size(bytes, stored, &s->pool, NULL);
    pooled = s->pool.size != 0;
  }
  // A short filtered test can spend almost all its time compiling an edit.
  // Keep one undo step because transient modules bypass the persistent engine cache.
  release_module(&s->previous);
  wasm_engine_t *engine = s->engine;
  if (s->quick && edit_size(size)) {
    if (!s->edits) s->edits = test_engine(TRANSIENT);
    if (s->edits) engine = s->edits;
  }
  if (s->edits && edit_size(size) && edit_size(s->active.size) &&
      (engine == s->edits || s->active.engine == s->edits))
    s->previous = s->active;
  else
    release_module(&s->active);
  s->active = (struct compiled){.engine = engine, .bytes = bytes, .size = size, .stored = stored,
    .saved_pool = stored > size && pooled ? s->pool.size : 0, .pooled = pooled};
  wasmtime_error_t *error = wasmtime_module_new(engine, bytes, size, &s->active.module);
  if (error) {
    wasmtime_error_delete(error);
    return false;
  }
  return prepare_imports(s->active.module, pooled, engine, &s->active.wasi, &s->active.rejection);
}

enum reply { DONE, REDIRECT, FAILED, UNCONFIRMED };

// Both forms require the detailed reporter before the host can run the table.
static bool results_request(const char *request, size_t length) {
  return (length == sizeof "results" - 1 && !strcmp(request, "results")) ||
         !strncmp(request, "results-import ", sizeof "results-import " - 1);
}

static bool needs_draft_ack(const char *request) {
  return !strncmp(request, "test-import ", sizeof "test-import " - 1) ||
         !strncmp(request, "list-import ", sizeof "list-import " - 1);
}

static enum reply test(struct session *s, struct worker w, const char *request, size_t length, FILE *out) {
  if (!current(s)) return REDIRECT;
  bool saved = !strcmp(request, "test");
  bool detailed = results_request(request, length);
  bool run = detailed || !strncmp(request, "test", 4);
  // A draft can install a module before the first saved run.
  // Restore only into an empty host and never save the bytes of a draft.
  bool first = saved && !s->attempted && s->compiler && s->path && *s->path;
  if (run) s->attempted = true;
  char *record = first ? restore(s) : NULL;
  bool edit = saved && !first && s->quick;
  bool sent = record ? fprintf(w.send, "restore %s", record) >= 0 && !fflush(w.send) :
              first ? send_request(w, "save", 4) :
              edit ? send_request(w, "edit", 4) : send_request(w, request, length);
  free(record);
  if (!sent) return REDIRECT;
  // Never run a saved table if an older compiler ignored the request.
  if (needs_draft_ack(request) || detailed) {
    char ack[sizeof "DXRESULTS1\n"];
    const char *expected = detailed ? "DXRESULTS1\n" : "DXDRAFT1\n";
    if (!fgets(ack, sizeof ack, w.receive) || strcmp(ack, expected)) return UNCONFIRMED;
  }
  char *line = NULL, *metadata = NULL;
  ssize_t n = response(w, s->tools, &line);
  enum reply result = REDIRECT;
  if (first && n > 8 && !strncmp(line, "DXSAVE1 ", 8)) {
    metadata = line;
    line = NULL;
    n = response(w, s->tools, &line);
  }
  if (n <= 0 || !current(s)) goto done;
  size_t size;
  // Detailed reports and import drafts can reuse literal data without touching a saved record.
  bool pool = edit || (s->focused && (detailed || needs_draft_ack(request)));
  bool rows = pool && frame_size("DXROWS1 ", line, n, &size);
  if (run && (rows || !strncmp(line, "DXTEST1 ", 8) || (pool && !strncmp(line, "DXPOOL1 ", 8)))) {
    bool loaded = rows ? replace_rows(s, w.receive, size) : install(s, w.receive, line, n);
    if (!loaded || !current(s)) goto done;
    if (metadata) {
      save(s, metadata + 8);
      if (!current(s)) goto done;
    }
    // A missing response after execution must never replay the test.
    result = FAILED;
    struct timespec start, end;
    bool timed = s->focused && edit_size(s->active.size + s->pool.size) && !clock_gettime(CLOCK_MONOTONIC, &start);
    if (s->active.rejection) {
      if (fputs(s->active.rejection, w.send) < 0 || fflush(w.send)) goto done;
    } else if (!execute(w.send, s->active.engine, s->active.module, s->seed, s->cases, s->pool,
                 s->active.wasi)) goto done;
    s->quick = timed && !clock_gettime(CLOCK_MONOTONIC, &end) &&
        (end.tv_sec - start.tv_sec) * 1000000000L + end.tv_nsec - start.tv_nsec < 10000000L;
    free(line);
    line = NULL;
    n = response(w, s->tools, &line);
  }
  // DXFALLBACK and responses from older compilers go to the general runner.
  if (n > 0 && !strncmp(line, "{\"status\":", 10)) {
    result = fputs(line, out) == EOF ? FAILED : DONE;
  }
done:
  free(metadata);
  free(line);
  return result;
}

// A single run can verify saved inputs before starting the compiler.
// A resident session needs the compiler to retain checked bodies for subsequent edits.
static int serve(struct session *s, int argc, char **argv, FILE *out, bool once) {
  enum { ROOT = 4, STANDARD, MANIFEST, WORKSPACE, TOOLS, COUNT, HELPER };
  if (argc <= HELPER) return 2;
  char *end;
  long count = strtol(argv[COUNT], &end, 10);
  if (end == argv[COUNT] || *end || count < 0 || count >= argc - HELPER) return 2;
  char **runner = argv + HELPER + count;
  char **helper = argv + COUNT;
  memmove(helper, argv + HELPER, count * sizeof *helper);
  helper[count] = NULL;
  s->dirs = argv + ROOT;
  s->tools = argv[TOOLS];
  // An explicitly selected compiler may be replaced while the worker is resident.
  struct session_input input = session_input(runner);
  s->compiler = input.compiler;
  bool captured = capture(&s->grants, s->dirs, input, argv[WORKSPACE]) &&
                  (!s->compiler || !stat(s->compiler, &s->image));
  bool redirected = !captured || !current(s);
  if (once && redirected) return 2;
  signal(SIGPIPE, SIG_IGN);
  if (once) {
    if (input.entry) selection(s, input.entry, argv[argc - 3]);
    enum reply result = REDIRECT;
    if (count && s->path && !access(s->path, R_OK)) {
      struct worker verifier = start(helper, true);
      result = test(s, verifier, "test", 4, out);
      stop(verifier);
    }
    if (result == REDIRECT) {
      clear(s);
      s->attempted = false;
      struct worker compiler = start(runner, true);
      result = test(s, compiler, "test", 4, out);
      stop(compiler);
    }
    free(s->path);
    // Only a redirect before execution permits another runner to try this suite.
    return result == DONE ? 0 : result == REDIRECT ? 2 : 1;
  }
  s->focused = *argv[argc - 3] != '\0';
  struct worker w = {0};
  if (!redirected || count) w = start(redirected ? helper : runner, !redirected);
  if (!redirected && input.entry) selection(s, input.entry, argv[argc - 3]);
  struct request_line line = {0};
  int status;
  while ((status = read_request(&line)) > 0) {
    const char *request = line.text;
    bool detailed = results_request(request, line.size);
    bool needs_ack = detailed || needs_draft_ack(request);
    if (!needs_ack && (line.size != 4 || (strcmp(request, "test") && strcmp(request, "list"))))
      puts("{\"status\":2,\"stdout\":\"\",\"stderr\":\"expected test, list, results, test-import, list-import or results-import\\n\"}");
    else {
      // Without a helper, restart only for a new request under the original grants.
      if (redirected && !count && captured && current(s)) {
        w = start(runner, true);
        redirected = false;
      }
      enum reply result = redirected ? REDIRECT : test(s, w, request, line.size, out);
      if (result != DONE && !redirected) {
        stop(w);
        clear(s);
        s->quick = false;
        redirected = result != UNCONFIRMED || !current(s);
        if (!redirected) w = start(runner, true);
        else w = count ? start(helper, false) : (struct worker){0};
      }
      if (result == UNCONFIRMED) {
        puts(detailed ? "{\"status\":1,\"stdout\":\"\",\"stderr\":\"Test worker did not acknowledge the results request.\\n\"}" :
                        "{\"status\":1,\"stdout\":\"\",\"stderr\":\"Test worker did not acknowledge the draft.\\n\"}");
      } else if (result == REDIRECT && (!count || needs_ack)) {
        if (!captured || !current(s))
          puts("{\"status\":1,\"stdout\":\"\",\"stderr\":\"Test session inputs changed. Restart dx test --stdio.\\n\"}");
        else
          puts("{\"status\":1,\"stdout\":\"\",\"stderr\":\"Cannot run this request with the native test host.\\n\"}");
      } else if (result == FAILED || (result == REDIRECT && !forward(w, request)))
        puts("{\"status\":1,\"stdout\":\"\",\"stderr\":\"Test worker failed\\n\"}");
    }
    if (fflush(stdout)) break;
  }
  if (w.pid) stop(w);
  free(line.text);
  free(s->path);
  return status < 0;
}

struct loading {
  struct session *session;
  struct batch *suites;
  char **dirs;
  int count;
  bool page, reporting;
  atomic_int next;
};

// dX emits these short custom section names with a one-byte length.
static bool named_section(const uint8_t *data, size_t size, const char *name) {
  size_t length = strlen(name);
  return size > length && data[0] == length && !memcmp(data + 1, name, length);
}

// Keep reporting metadata and literal data outside Wasmtime's code cache key.
// Only a final pool section can supply the private memory import.
static size_t executable_size(const uint8_t *data, size_t size, struct pool *pool, char **listing) {
  if (size <= 8) return size;
  size_t end = 8;
  for (size_t at = 8; at < size;) {
    uint8_t id = data[at++];
    uint32_t length = 0;
    for (unsigned shift = 0; ; shift += 7) {
      // Leave malformed sections intact for Wasmtime to diagnose.
      if (at == size || (shift == 28 && data[at] > 15)) return size;
      uint8_t byte = data[at++];
      length |= (uint32_t)(byte & 127) << shift;
      if (byte < 128) break;
    }
    if (length > size - at) return size;
    if (!id && length == size - at && named_section(data + at, length, "dx.test-pool")) {
      size_t header = 1 + strlen("dx.test-pool");
      size_t count = length - header;
      if (!valid_pool_size(count)) return size;
      pool->bytes = malloc(count);
      if (!pool->bytes) return size;
      memcpy(pool->bytes, data + at + header, count);
      pool->size = count;
      return end;
    }
    bool tests = !id && named_section(data + at, length, "dx.test-list");
    if (tests && listing && !*listing) {
      // Preserve the first list and keep its JSON on exactly one reporter input line.
      size_t header = 1 + strlen("dx.test-list");
      const uint8_t *json = data + at + header;
      size_t count = length - header;
      if (memchr(json, 0, count) || memchr(json, '\n', count) || memchr(json, '\r', count)) count = 0;
      *listing = strndup((const char *)json, count);
    }
    bool metadata = tests || (!id && named_section(data + at, length, "dx.inputs"));
    at += length;
    if (!metadata) end = at;
  }
  return end;
}

// Compile from the same private snapshot for single suites and batches.
static int compile_suite(wasm_engine_t *engine, FILE *in, wasmtime_module_t **module,
                         struct pool *pool, char **listing, wasmtime_error_t **error) {
  struct stat info;
  if (fstat(fileno(in), &info) || info.st_size <= 0) {
    fclose(in);
    return 1;
  }
  size_t size = info.st_size;
  void *data = mmap(NULL, size, PROT_READ, MAP_PRIVATE, fileno(in), 0);
  fclose(in);
  if (data == MAP_FAILED) return 1;
  *error = wasmtime_module_new(engine, data, executable_size(data, size, pool, listing), module);
  munmap(data, size);
  return 0;
}

static int load_suite(struct session *s, struct batch *suite, const char *dir, bool page, bool reporting) {
  char *path;
  if (asprintf(&path, "%s/suite.wasm", dir) < 0) return 1;
  FILE *in = fopen(path, "rb");
  if (!in) suite->open_error = errno;
  free(path);
  if (!in) return 1;
  wasmtime_error_t *error;
  if (compile_suite(s->engine, in, &suite->module, &suite->pool,
                    reporting ? &suite->listing : NULL, &error)) return 1;
  suite->engine = s->engine;
  suite->seed = s->seed;
  suite->cases = s->cases;
  atomic_init(&suite->next, 0);
  // A name filter can leave some Markdown blocks with no test table.
  if (!error) suite->count = slots(suite->module);
  if (!error && reporting && !suite->count && suite->listing && !strcmp(suite->listing, "[]")) return 0;
  if (error || (!page && !suite->count) ||
      !prepare_imports(suite->module, suite->pool.size != 0, s->engine, reporting ? &suite->wasi : NULL,
                         &suite->rejection)) {
    if (error) wasmtime_error_delete(error);
    return 2;
  }
  if (suite->rejection) suite->count = 0;
  return 0;
}

// Each worker owns its module and status until the main thread joins the pool.
static void *load_suites(void *data) {
  struct loading *q = data;
  for (;;) {
    int i = atomic_fetch_add_explicit(&q->next, 1, memory_order_relaxed);
    if (i >= q->count) return NULL;
    q->suites[i].status = load_suite(q->session, &q->suites[i], q->dirs[i], q->page, q->reporting);
    if (q->suites[i].status) {
      // Earlier slots already have owners and still take precedence.
      atomic_store_explicit(&q->next, q->count, memory_order_relaxed);
      return NULL;
    }
  }
}

// Raw host requests still return just the results.
static bool write_listing(FILE *out, const char *listing) {
  return listing && *listing && fprintf(out, "%s\n", listing) >= 0;
}

// Hold the checked modules until every suite can run without fallback.
static int run_batch(FILE *out, struct session *s, int limit, int count, char **dirs, bool page, bool reporting) {
  if (limit < 1) return 2;
  if (!count) return 0;
  struct batch *suites = calloc(count, sizeof *suites);
  if (!suites) return 1;
  int status = 1;
  struct loading queue = {s, suites, dirs, count, page, reporting, 0};
  parallel(worker_count(limit, count), load_suites, &queue);
  // Preserve the first error in input order regardless of completion order.
  for (int i = 0; i < count; i++) {
    if (suites[i].status) {
      if (suites[i].open_error)
        fprintf(stderr, "%s/suite.wasm: %s\n", dirs[i], strerror(suites[i].open_error));
      status = suites[i].status;
      goto done;
    }
  }
  // After execution starts an error must never replay earlier suites.
  schedule(suites, count, limit);
  for (int i = 0; i < count; i++) {
    if (reporting && !write_listing(out, suites[i].listing)) goto done;
    if (suites[i].count) {
      if (!report(out, &suites[i])) goto done;
    } else if (fputs(suites[i].rejection ? suites[i].rejection : "[]\n", out) < 0) goto done;
  }
  status = 0;
done:
  for (int i = 0; i < count; i++) {
    release_rows(&suites[i]);
    free(suites[i].listing);
    free(suites[i].rejection);
    free(suites[i].pool.bytes);
    if (suites[i].wasi) wasmtime_instance_pre_delete(suites[i].wasi);
    if (suites[i].module) wasmtime_module_delete(suites[i].module);
  }
  free(suites);
  return status;
}

// Give only the reporter a fresh WASI store with the private suite directory and ordered results.
static void output(wasm_engine_t *engine, const char *stage, int argc, char **argv, char *data, size_t size) {
  FILE *file = fopen(argv[0], "rb");
  if (!file) { perror(argv[0]); exit(1); }
  wasmtime_module_t *module = read_command(engine, file);
  wasmtime_store_t *store = wasmtime_store_new(engine, NULL, NULL);
  wasmtime_context_t *context = wasmtime_store_context(store);
  wasmtime_linker_t *linker = wasmtime_linker_new(engine);
  wasi_config_t *wasi = wasi_config_new();
  require(wasi_config_set_argv(wasi, argc, (const char **)argv));
  if (*stage) require(wasi_config_preopen_dir(wasi, stage, ".", false));
  wasm_byte_vec_t input;
  wasm_byte_vec_new(&input, size, (const wasm_byte_t *)data);
  free(data);
  wasi_config_set_stdin_bytes(wasi, &input);
  wasi_config_inherit_stdout(wasi);
  wasi_config_inherit_stderr(wasi);
  check(wasmtime_context_set_wasi(context, wasi), NULL);
  check(wasmtime_linker_define_wasi(linker), NULL);
  wasmtime_instance_t instance;
  wasm_trap_t *trap = NULL;
  wasmtime_error_t *error = wasmtime_linker_instantiate(linker, context, module, &instance, &trap);
  if (!error && !trap) error = call_start(context, &instance, &trap);
  // Only preflight can request fallback, even when the reporter exits with status 2.
  int code;
  if (error && wasmtime_error_exit_status(error, &code)) exit(code ? 1 : 0);
  check(error, trap);
  wasmtime_linker_delete(linker);
  wasmtime_store_delete(store);
  wasmtime_module_delete(module);
}

/** Runs compiled suites or retains a module between test requests. */
int main(int argc, char **argv) {
  if (argc >= 5 && !strcmp(argv[1], "--timed-display")) return timed_display(argc - 2, argv + 2);
  if (argc >= 3 && !strcmp(argv[1], "--eval-stream")) return eval_stream(argv + 2);
  if (argc < 4) return 2;
  if (!strcmp(argv[1], "--prepare")) return prepare("DXTEST1 ", argv[2], argv + 3);
  // A length separates arbitrary reporter labels from the native execution arguments.
  char **reporter = NULL, *stage = NULL, *data = NULL;
  int length = 0;
  size_t size = 0;
  FILE *out = stdout;
  if (!strcmp(argv[1], "--report")) {
    stage = argv[2];
    long n = strtol(argv[3], NULL, 10);
    if (n < 1 || n > argc - 7) return 2;
    length = (int)n;
    reporter = argv + 4;
    argv += 3 + length;
    argc -= 3 + length;
    out = open_memstream(&data, &size);
    if (!out) return 1;
  }
  struct session s = {.seed = (int32_t)strtol(argv[2], NULL, 10),
                      .cases = (int32_t)strtol(argv[3], NULL, 10)};
  if (s.cases <= 0) return 2;
  s.engine = test_engine(SUITE);
  if (!s.engine) return 1;
  int status = 2;
  if (!reporter && !strcmp(argv[1], "--stdio")) status = serve(&s, argc, argv, out, false);
  else if (reporter && !strcmp(argv[1], "--once")) status = serve(&s, argc, argv, out, true);
  else if (argc >= 5 && (!strcmp(argv[1], "--batch") || !strcmp(argv[1], "--page")))
    status = run_batch(out, &s, atoi(argv[4]), argc - 5, argv + 5, !strcmp(argv[1], "--page"), reporter != NULL);
  else if (argc == 4) {
    FILE *input = fopen(argv[1], "rb");
    if (!input) { perror(argv[1]); return 1; }
    wasmtime_error_t *error;
    char *listing = NULL;
    if (compile_suite(s.engine, input, &s.active.module, &s.pool, reporter ? &listing : NULL, &error)) return 1;
    check(error, NULL);
    if (reporter && listing && !strcmp(listing, "[]") && !slots(s.active.module)) {
      status = write_listing(out, listing) && fputs("[]\n", out) >= 0 ? 0 : 1;
    } else if (prepare_imports(s.active.module, s.pool.size != 0, s.engine, reporter ? &s.active.wasi : NULL,
                          &s.active.rejection)) {
      if (reporter && !write_listing(out, listing)) status = 1;
      else if (s.active.rejection) status = fputs(s.active.rejection, out) < 0;
      else status = execute(out, s.engine, s.active.module, s.seed, s.cases, s.pool, s.active.wasi) ? 0 : 1;
    }
    free(listing);
  }
  clear(&s);
  if (reporter) {
    if (fclose(out)) status = 1;
    if (!status) output(s.engine, stage, length, reporter, data, size);
    else free(data);
  }
  if (s.edits) wasm_engine_delete(s.edits);
  wasm_engine_delete(s.engine);
  return status;
}
