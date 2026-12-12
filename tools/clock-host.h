// Scalar core-Wasm adapter for the WASI monotonic clock.
#include <stdint.h>
#include <time.h>

#define DX_CLOCK_MODULE "wasi:clocks/monotonic-clock@0.2.0"
#define DX_CLOCK_NAME "now"

static wasm_trap_t *clock_now(void *data, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *out, size_t nresults) {
  (void)data; (void)caller; (void)args; (void)nargs; (void)nresults;
  struct timespec ts;
  if (clock_gettime(CLOCK_MONOTONIC, &ts) != 0) {
    const char message[] = "monotonic clock read failed";
    return wasmtime_trap_new(message, sizeof message - 1);
  }
  out->kind = WASMTIME_I64;
  out->of.i64 = (uint64_t)ts.tv_sec * UINT64_C(1000000000) + ts.tv_nsec;
  return NULL;
}
