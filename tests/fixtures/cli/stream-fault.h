// Inject a single stream failure in the native test build.
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include <errno.h>
#include <pthread.h>
#include <stdlib.h>
#include <unistd.h>

static int capture_dup(int source, int target) {
  static unsigned calls;
  const char *at = getenv("FAIL_DUP");
  if (target == STDOUT_FILENO && at && ++calls == strtoul(at, NULL, 10)) {
    errno = getenv("RETRY_DUP") ? EINTR : EIO;
    return -1;
  }
  return dup2(source, target);
}

static int capture_thread(pthread_t *id, const pthread_attr_t *attr, void *(*fn)(void *), void *arg) {
  if (getenv("FAIL_THREAD")) return EAGAIN;
  return pthread_create(id, attr, fn, arg);
}

#define dup2 capture_dup
#define pthread_create capture_thread
