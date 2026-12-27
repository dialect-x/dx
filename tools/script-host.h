// Reads the grants supplied by the launcher before running one script.
#include <errno.h>
#include <sys/stat.h>
#include <unistd.h>

static bool read_source(int fd, char *bytes, size_t size) {
  while (size) {
    ssize_t n = read(fd, bytes, size);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) return false;
    bytes += n;
    size -= n;
  }
  char extra;
  return read(fd, &extra, 1) == 0;
}

// Runs a script with the grants selected by its installed entry point.
int installed_script(const char *directory, bool writable, const char *paths, bool clock_enabled,
                     const char *allowed, const uint16_t *ports);

// Accept only the environment name grammar understood by the launcher.
static bool environment_name(const char *name) {
  return *name && (*name < '0' || *name > '9') &&
    !name[strspn(name, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789")];
}

// Each TCP port is a canonical decimal number, with zero denying that operation.
static bool port_grant(const char *field, uint16_t *port) {
  if (!*field || (*field == '0' && field[1])) return false;
  unsigned value = 0;
  for (; *field; field++) {
    if (*field < '0' || *field > '9') return false;
    value = value * 10 + (*field - '0');
    if (value > UINT16_MAX) return false;
  }
  *port = value;
  return true;
}

// Directory runners receive a preopen path and the retained import set before the grant lists.
static int run_script(const char *host, const char *data, size_t size) {
  const bool writable = !strcmp(host, "write-host");
  const char *directory = NULL;
  size_t at = 0;
  if (writable || !strcmp(host, "read-host")) {
    directory = data;
    at = strlen(directory) + 1;
    if (!*directory || at >= size) return 2;
    host = data + at;
    at += strlen(host) + 1;
  }
  uint16_t ports[2];
#ifdef DX_SCRIPT_ONLY
  const bool tcp = false;
#else
  const bool tcp = !strcmp(host, "tcp-host");
#endif
  if (tcp) {
    for (size_t i = 0; i < 2; i++) {
      if (at >= size || !port_grant(data + at, &ports[i])) return 2;
      at += strlen(data + at) + 1;
    }
    if (at >= size) return 2;
    host = data + at;
    at += strlen(host) + 1;
  }
  const bool both = !strcmp(host, "clock-process-host");
  const bool process = both || !strcmp(host, "process-host");
  const bool clock = both || !strcmp(host, "clock-host");
  if (!process && !clock && strcmp(host, "wasi")) return 2;
  const char *paths = process ? data + at : NULL;
  while (process && at < size && data[at]) {
    if (data[at] != '/') return 2;
    at += strlen(data + at) + 1;
  }
  if (at >= size || data[at]) return 2;
  if (at < size - 1) at++;
  const char *names = data + at;
  while (at < size && environment_name(data + at)) at += strlen(data + at) + 1;
  if (at != size - 1) return 2;
  return installed_script(directory, writable, paths, clock, names, tcp ? ports : NULL);
}

// Read the private descriptor once and close it before starting the guest.
static int script(const char *host) {
  struct stat info;
  if (fstat(5, &info) || !S_ISREG(info.st_mode) || info.st_size < 1) return 2;
  size_t size = info.st_size;
  char *data = malloc(size);
  if (!data) return 2;
  bool valid = read_source(5, data, size) && data[size - 1] == 0;
  close(5);
  int status = valid ? run_script(host, data, size) : 2;
  free(data);
  return status;
}
