// Sends real interrupts at guest entry points without racing a wall clock.
#define _POSIX_C_SOURCE 200809L
#include <signal.h>
#include <stdlib.h>
#include <wasmtime.h>

static unsigned document;

static void before_start(void) {
  if (++document == 2 && raise(SIGUSR1)) abort();
}

static void before_transform(void) {
  if (document == 4 && raise(SIGUSR1)) abort();
}

#define wasmtime_instance_new(...) (before_start(), wasmtime_instance_new(__VA_ARGS__))
#define wasmtime_func_call(...) (before_transform(), wasmtime_func_call(__VA_ARGS__))
#include "../../support/app/extension-host.c"
