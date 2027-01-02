// Advance only the process host's monotonic clock after a successful stage launch.
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include <spawn.h>
#include <time.h>
#include <unistd.h>

static int launched;

static int stage_clock(clockid_t id, struct timespec *time) {
  if (id != CLOCK_MONOTONIC) return clock_gettime(id, time);
  *time = (struct timespec){.tv_sec = 1 + 6 * launched};
  return 0;
}

static int stage_spawn(pid_t *pid, const char *path, const posix_spawn_file_actions_t *actions,
    const posix_spawnattr_t *attributes, char *const argv[], char *const env[]) {
  int error = posix_spawn(pid, path, actions, attributes, argv, env);
  if (!error) {
    launched++;
    if (write(STDERR_FILENO, "+", 1) != 1) _exit(1);
  }
  return error;
}

#define clock_gettime stage_clock
#define posix_spawn stage_spawn
