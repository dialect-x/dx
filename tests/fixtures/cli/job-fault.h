// Injects launch and terminal errors only in the test build of the native host.
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include <errno.h>
#include <signal.h>
#include <spawn.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static unsigned launches, handoffs, reclaims;

static int fault(const char *name) {
  const char *mode = getenv("DX_TEST_JOB_FAULT");
  return mode && !strcmp(mode, name);
}

#ifdef __APPLE__
static int test_spawn(pid_t *child, const char *program, const posix_spawn_file_actions_t *actions,
    const posix_spawnattr_t *attributes, char *const argv[], char *const env[]) {
  if (++launches % 2 == 0 && fault("fork")) return EAGAIN;
  return posix_spawn(child, program, actions, attributes, argv, env);
}
#define posix_spawn test_spawn
#else
static int reject_group;

static pid_t test_fork(void) {
  reject_group = ++launches % 2 == 0 && fault("join");
  if (launches % 2 == 0 && fault("fork")) { errno = EAGAIN; return -1; }
  return fork();
}

static int test_group(pid_t child, pid_t group) {
  if (reject_group) { errno = EPERM; return -1; }
  return setpgid(child, group);
}
#define fork test_fork
#define setpgid test_group
#endif

static int test_terminal(int fd, pid_t group) {
  if (group == getpgrp()) {
    if (++reclaims == 1 && (fault("restore") || fault("restore-capture"))) { errno = EIO; return -1; }
  } else {
    handoffs++;
    if (launches % 2 == 0 && fault("handoff")) { errno = EPERM; return -1; }
  }
  return tcsetpgrp(fd, group);
}

static int test_signal(pid_t pid, int number) {
  if (number == SIGCONT && handoffs == 2 && fault("continue")) { errno = EIO; return -1; }
  return kill(pid, number);
}

#define tcsetpgrp test_terminal
#define kill test_signal
