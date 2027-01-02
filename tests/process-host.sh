#!/usr/bin/env bash
set -euo pipefail
unset CDPATH
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
bash "$repo/tests/pipeline.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-process-host.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
timed=(timeout 10)
if [[ $OSTYPE == darwin* ]]; then
  timed=(perl -e 'alarm 10; exec { $ARGV[0] } @ARGV; exit 125')
fi
cat >child.dx <<'DX'
(import std/process)
(import std/cli)
(fn main [] unit/T
  (let args (cli/args)
    (match (process/run (array/get args 0)
      (array/literal text/T (array/get args 1) (array/get args 2)))
      ((Ok (Exited code)) (cli/println code))
      ((Ok (Signaled signal)) (cli/println (+ 128 signal)))
      ((Err (Denied)) (cli/println "denied"))
      ((Err (Host n)) (cli/println (+ 256 n)))
      (_ (cli/exit 1)))))
DX
"$repo/dx" build --allow-run /bin/sh --allow-run /usr/bin/printf --allow-run "$work/missing" \
  --env DX_GRANTED child.dx --format native -o child
export DX_GRANTED=visible DX_HIDDEN=secret
report_env='printf "%s %s " "$DX_GRANTED" "${DX_HIDDEN-unset}"; exit 37'
./child /bin/sh -c "$report_env" >native
"$repo/dx" run --read-dir "$work" --allow-run /bin/sh --env DX_GRANTED child.dx /bin/sh -c "$report_env" >script
printf 'visible unset 37\n' | cmp - native
cmp native script
[[ $(./child /usr/bin/printf '%s ' 'a; echo $(false) 🙂') == 'a; echo $(false) 🙂 0' ]] || exit 1
[[ $(./child /bin/sh -c 'kill -TERM $$') == 143 ]] || exit 1
[[ $(./child /bin/echo arg arg) == denied ]] || exit 1
[[ $(./child /bin/../bin/sh -c 'exit 9') == denied ]] || exit 1
[[ $(./child "$work/missing" a b) == 258 ]] || exit 1
if "$repo/dx" run "$repo/tests/fixtures/cli/shell.dx" arg 2>err; then exit 1; fi
grep -Fxq 'requires --allow-run /bin/sh' err
[[ $("$repo/dx" run --allow-run /bin/sh "$repo/tests/fixtures/cli/shell.dx" '$(false)' 'a b') == $'$(false)\na b' ]] || exit 1
if "$repo/dx" run --allow-run sh child.dx 2>err; then exit 1; fi
grep -q 'absolute executable path' err
if "$repo/dx" build --allow-run /bin/sh child.dx 2>err; then exit 1; fi
grep -q 'Configure grants' err

# A prebuilt ARM64 runner must read fresh grants without an SDK or C compiler.
check_script_host() (
  local copy="$work/runner copy" tool dir runner other status=0
  mkdir -p "$copy/lib"
  cp -- "${DX_COMPILER:-$repo/lib/dx.wasm}" "$copy/lib/dx.wasm"
  cp -R -- "$repo"/{dx,compiler,std,tools} "$copy/"
  tool=$copy/dx
  dir=$copy/lib/${OSTYPE%%[-0-9]*}-arm64
  bash "$copy/tools/build-host.sh"
  for runner in process-host clock-process-host write-host; do
    [[ $dir/read-host -ef $dir/$runner ]] || exit 1
  done
  export CC=false WASMTIME_C_API="$work/missing-sdk" DX_CACHE_DIR="$work/script cache"
  DX_GRANTED=fresh "$tool" run --env DX_GRANTED --allow-run /bin/sh child.dx /bin/sh -c "$report_env" >out
  printf 'fresh unset 37\n' | cmp - out
  "$tool" run child.dx /bin/sh -c "$report_env" >out
  printf 'denied\n' | cmp - out
  "$tool" run --source-map --allow-clock --allow-run /bin/sh "$repo/tests/fixtures/cli/time.dx" -- /bin/sh -c 'echo timed' >out 2>err
  printf 'timed\n' | cmp - out
  mkdir destination
  "$tool" run --write-dir destination "$repo/tests/fixtures/cli/copy.dx" saved <native
  cmp native destination/saved
  if "$tool" run --read-dir destination "$repo/tests/fixtures/cli/copy.dx" other <native; then exit 1; fi
  [[ ! -e destination/other ]] || exit 1
  "$tool" run --read-dir destination --allow-run /bin/sh --env DX_GRANTED child.dx /bin/sh -c "$report_env" >out
  cmp native out
  # A copied tree can still contain a runner from the other ARM64 platform.
  if [[ $OSTYPE == darwin* ]]; then other=linux; else other=darwin; fi
  mv "$dir" "$copy/lib/$other-arm64"
  "$tool" run --allow-run /bin/sh child.dx /bin/sh -c "$report_env" >out 2>err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  grep -Fq 'Set WASMTIME_C_API' err
)
if [[ $HOSTTYPE == aarch64 || $HOSTTYPE == arm64 ]]; then check_script_host; fi

"$repo/dx" build --allow-run /bin/sh --allow-run /usr/bin/printf "$repo/tests/fixtures/cli/capture.dx" --format native -o capture
# Exercise proc_exit independently of process grants and forward real child statuses.
cat >status.dx <<'DX'
(import std/array)
(import std/cli)
(import std/text)
(fn main [] unit/T
  (match (text/parse-i32 (array/get (cli/args) 0))
    ((Some code) (cli/exit code))
    (_ (trap))))
DX
"$repo/dx" build status.dx --format native -o status-byte
"$repo/dx" build status.dx -o status.wasm
expect_status() {
  local expected=$1 code=0
  shift
  "$@" >out 2>err || code=$?
  if [[ $code != "$expected" || -s out ]]; then
    printf 'Expected status %s and empty stdout, received %s from %s\n' "$expected" "$code" "$*" >&2
    cat err >&2
    exit 1
  fi
}
for n in 0 125 126 127 143 255; do
  expect_status "$n" ./status-byte "$n"
  [[ ! -s err ]] || exit 1
  expect_status "$n" ./capture -- /bin/sh -c "exit $n"
  [[ ! -s err ]] || exit 1
  if (( n < 126 )); then
    expect_status "$n" wasmtime run status.wasm "$n"
    [[ ! -s err ]] || exit 1
  else
    expect_status 1 wasmtime run status.wasm "$n"
    grep -Fq 'invalid exit status' err
  fi
done
expect_status 143 "$repo/dx" run --allow-run /bin/sh "$repo/tests/fixtures/cli/capture.dx" -- /bin/sh -c 'kill -TERM $$'
[[ ! -s err ]] || exit 1
for n in -1 256; do
  expect_status 1 ./status-byte "$n"
  grep -Fq 'exit status must be between 0 and 255' err
done
./capture --help >help
./capture -h | cmp help -
./capture -- /usr/bin/printf default >out
printf default | cmp - out
status=0
./capture --limit=-1 -- /usr/bin/printf unwanted >out 2>err || status=$?
[[ $status == 2 && ! -s out ]] || exit 1
grep -q -- '--limit' err
grep -Fq -- '-l, --limit <BYTES>' help
./capture -l0 -- /usr/bin/printf '' >out
[[ ! -s out ]] || exit 1
./capture --limit=3 -- /usr/bin/printf '\000\377\n' >capture-bytes.out
printf '\000\377\n' >expected
cmp capture-bytes.out expected
status=0
"${timed[@]}" ./capture -l 262144 -- /bin/sh -c 'head -c 262144 /dev/zero; echo notice >&2; exit 37' >capture-large.out 2>err || status=$?
[[ $status == 37 ]] || exit 1
head -c 262144 /dev/zero >expected
cmp capture-large.out expected
grep -Fxq notice err
for n in 0 8 65536; do
  status=0
  "${timed[@]}" ./capture -l "$n" -- /bin/sh -c 'while :; do printf 123456789; done' >out 2>err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  grep -Fxq 'stdout exceeds --limit' err
done
# Reject malformed host calls before attempting to launch a child.
cat >bounds.dx <<'DX'
(import std/cli)
(import/fn pipeline "dx_process_v1" "pipeline" [i32/T i32/T] i32/T)
(import/fn collect "dx_process_v1" "capture-stages" [i32/T i32/T i32/T] i32/T)
(import/fn record "dx_process_v1" "read-record" [i32/T i32/T] i32/T)
(import/fn stages "dx_process_v1" "pipeline-stages" [i32/T i32/T] i32/T)
(import/fn feed "dx_process_v1" "capture" [i32/T i32/T i32/T] i32/T)
(import/fn streams "dx_process_v1" "capture-streams" [i32/T i32/T i32/T i32/T] i32/T)
(import/fn timed "dx_process_v1" "capture-with-timeout" [i32/T i32/T i32/T i32/T i32/T] i32/T)
(import/fn measure "dx_process_v1" "measure-streams" [i32/T i32/T i32/T i32/T] i32/T)
(memory arguments 1)
(export "dx_process_memory" (memory arguments))
; Points past an empty cwd and the eight bytes of /bin/sh with its terminator.
(data arguments 13 [47 98 105 110 47 115 104 0])
(fn reject [(env i32/T) (end i32/T) (code i32/T) (edit i32/T) (action i32/T)] bool/T
  (do
    (memory/store-i32 arguments 0 21)
    (memory/store-i32 arguments 4 env)
    (memory/store-i32 arguments 8 end)
    (and (= (stages end 1) code)
      (= (memory/load-i32 arguments 0) 0)
      (= (memory/load-i32 arguments 4) edit)
      (= (memory/load-i32 arguments 8) action))))

(fn planned [] bool/T
  (do
    (memory/store-byte arguments 21 65)
    (memory/store-byte arguments 23 49)
    (if (and
      (= (collect 12 1 -1) -2)
      (= (collect 12 33 0) -3)
      (= (collect 12 1 2147483647) -2)
      (= (collect 12 1 65529) -2)
      (= (record -1 0) -2)
      (= (record 256 1) -2)
      (= (record 10 -1) -2)
      (= (record 10 1048577) -3)
      (= (record 10 65537) -2)
      (= (stages 0 0) -2)
      (= (stages 12 33) -3)
      (= (stages -1 1) -3)
      (= (stages 65537 1) -2)
      (= (stages 12 1) -2)
      (reject 20 21 -2 -1 -1)
      (reject 24 22 -2 -1 -1)
      (reject 22 22 -2 0 -1)
      (reject 25 25 -2 1 -1)) () (cli/exit 2))
    (memory/store-byte arguments 21 4)
    (memory/store-byte arguments 22 1)
    (memory/store-byte arguments 23 2)
    (memory/store-byte arguments 24 1)
    (memory/store-byte arguments 26 97)
    (if (and
      (reject 21 23 -2 -1 0)
      (reject 21 27 -2 -1 1)
      (reject 21 28 -1 -1 1)) () (cli/exit 3))
    (memory/store-byte arguments 23 3)
    (if (reject 21 24 -2 -1 0) () (cli/exit 4))
    (memory/store-byte arguments 22 255)
    (memory/store-byte arguments 23 1)
    (if (reject 21 24 -2 -1 0) () (cli/exit 5))
    (memory/store-byte arguments 21 99)
    (memory/store-byte arguments 22 0)
    (reject 21 24 -2 -1 0)))
(fn main [] unit/T
  (do
    (if (planned) () (cli/exit 6))
    (memory/store-i32 arguments 0 12)
    (if (and
      (= (pipeline 0 0) -2)
      (= (pipeline 12 33) -3)
      (= (pipeline -1 1) -3)
      (= (pipeline 65537 1) -2)
      (= (pipeline 4 1) -2)
      (= (pipeline 11 1) -2)
      (= (pipeline 12 1) -2)) () (cli/exit 1))
    (memory/store-i32 arguments 0 0)
    (memory/store-byte arguments 0 47)
    (if (and (= (feed 2 -1 0) -2) (= (feed 2 0 -1) -2)
      (= (feed 2 0 65535) -2) (= (feed 2 65533 0) -2)
      (= (feed 2 0 2147483647) -3)
      (= (streams 2 0 0 -1) -2) (= (streams 2 -1 0 0) -2)
      (= (streams 2 0 -1 0) -2) (= (streams 2 0 65535 0) -2)
      (= (streams 2 65528 0 1) -2) (= (streams 2 1 0 65528) -2)
      (= (streams 2 2147483639 0 1) -2)
      (= (timed 2 0 0 0 -1) -2) (= (timed 2 0 0 0 0) -2)
      (= (timed 2 0 0 -1 5) -2) (= (timed 2 0 -1 0 5) -2)
      (= (timed 2 65528 0 1 5) -2) (= (timed 2 1 0 65528 5) -2)
      (= (measure 2 65512 0 1) -2) (= (measure 2 1 0 65512) -2)
      (= (measure 2 0 0 -1) -2) (= (measure 2 0 -1 0) -2)
      (= (measure 2 2147483639 0 1) -2))
      () (cli/exit 1))))
DX
"$repo/dx" run --allow-run /bin/sh bounds.dx </dev/null
# Supply arbitrary bytes without inheriting the caller's stdin.
cat >feed.dx <<'DX'
(import std/cli)
(import std/process)
(fn main [] unit/T
  (let/* [
    (args (cli/args))
    (mode (array/get args 0))
    (payload (match mode
      ("empty" (byte-array/literal))
      ("bytes" (byte-array/literal 0 255 10))
      (_ (byte-array/repeat 42 262144))))
    (limit (match mode ("empty" 0) ("bytes" 3) ("overflow" 262143) (_ 524288)))
    (path (match mode ("denied" "/bin/../bin/sh") (_ "/bin/sh")))]
    (match (process/capture-input path (array/literal text/T "-c" (array/get args 1)) payload limit)
      ((Ok out)
        (do (cli/write-bytes (get out stdout))
          (match (get out status)
            ((Exited code) (cli/exit code))
            ((Signaled number) (cli/exit (+ 128 number))))))
      ((Err (Denied)) (cli/println "denied"))
      ((Err (OutputLimit)) (cli/println "overflow"))
      (_ (cli/exit 1)))))
DX
"$repo/dx" build --allow-run /bin/sh feed.dx --format native -o feed
printf ignored | "${timed[@]}" ./feed empty cat >out
[[ ! -s out ]] || exit 1
printf '\000\377\n' >expected
"${timed[@]}" ./feed bytes cat <&- >feed-closed-stdin.out
cmp feed-closed-stdin.out expected
if [[ $OSTYPE == linux* ]]; then
  # Simulate a cache worker releasing descriptor zero between staging stdin and opening the output pipe.
  cat >release.c <<'C'
#include <string.h>
#include <unistd.h>
int __real_memfd_create(const char *, unsigned);
int __wrap_memfd_create(const char *name, unsigned flags) {
  int fd = __real_memfd_create(name, flags);
  if (fd > 0 && !strcmp(name, "dx-stdin")) close(STDIN_FILENO);
  return fd;
}
C
  cat >release-cc <<'SH'
#!/usr/bin/env bash
exec "$REAL_CC" "$@" -Wl,--wrap=memfd_create "$RELEASE_SOURCE"
SH
  chmod +x release-cc
  REAL_CC=${CC:-cc} RELEASE_SOURCE="$work/release.c" CC="$work/release-cc" \
    "$repo/dx" build --allow-run /bin/sh feed.dx --format native -o feed-reuse
  DX_NATIVE_CACHE=0 "${timed[@]}" ./feed-reuse bytes cat </dev/null >feed-reuse.out
  cmp feed-reuse.out expected
fi
"$repo/dx" run --allow-run /bin/sh feed.dx bytes cat >run-feed.out
cmp run-feed.out expected
[[ $("$repo/dx" run feed.dx bytes cat) == denied ]] || exit 1
[[ $(./feed denied 'echo unexpected') == denied ]] || exit 1
[[ $("${timed[@]}" ./feed overflow cat) == overflow ]] || exit 1
status=0
"${timed[@]}" ./feed early 'printf done; exit 37' >out || status=$?
[[ $status == 37 && $(<out) == done ]] || exit 1
# The child writes more than a pipe buffer before consuming any input.
"${timed[@]}" ./feed both 'head -c 262144 /dev/zero; cat' >feed-both.out
head -c 262144 /dev/zero >expected
head -c 262144 /dev/zero | tr '\000' '*' >>expected
cmp feed-both.out expected
printf inherited | ./capture -- /bin/sh -c cat >out
[[ $(<out) == inherited ]] || exit 1
# Capture independent binary streams without forwarding diagnostics to the parent.
fixture=$repo/tests/fixtures/process-streams.dx
"$repo/dx" build --allow-run /bin/sh --allow-run "$work/resident" "$fixture" --format native -o streams
printf 'data\n' | "$repo/dx" run --allow-run /bin/sh "$fixture" 5 8 -- /bin/sh -c \
  'cat; echo warning >&2; exit 3' >out 2>err
printf 'exit 3 5 8\ndata\nwarning\n' | cmp - out
[[ ! -s err ]] || exit 1
[[ $("$repo/dx" run "$fixture" 0 0 -- /bin/sh -c 'exit 3' </dev/null) == denied ]] || exit 1
[[ $(./streams 0 0 -- /bin/echo </dev/null) == denied ]] || exit 1
[[ $(./streams 0 0 -- /bin/sh -c cat </dev/null) == 'exit 0 0 0' ]] || exit 1
# Touch a page at a time and report the kernel's peak in KiB on stdout.
cat >resident.c <<'C'
#include <errno.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>
static void touch(size_t size) {
  volatile char *pages = malloc(size);
  if (!pages) _exit(1);
  for (size_t i = 0; i < size; i += 4096) pages[i] = 1;
}
int main(int argc, char **argv) {
  if (argc != 2) return 1;
  if (!strcmp(argv[1], "hold")) {
    // The group leader exits while its descendant holds stdout and the lock.
    int fd = open("held", O_CREAT | O_EXCL | O_RDWR, 0600);
    if (fd < 0 || flock(fd, LOCK_EX) || write(1, "part", 4) != 4) return 1;
    pid_t pid = fork();
    if (pid < 0) return 1;
    if (pid) return 0;
    close(2);
    sleep(6);
    return 1;
  }
  if (!strcmp(argv[1], "released")) {
    int fd = open("held", O_RDWR);
    if (fd < 0) return 1;
    for (int i = 0; i < 100; ++i) {
      if (!flock(fd, LOCK_EX | LOCK_NB)) return 0;
      if (errno != EWOULDBLOCK) return 1;
      usleep(10000);
    }
    return 1;
  }
  if (!strcmp(argv[1], "descriptors")) {
    // The host must close extra descriptors and stage input without a name.
    if (fcntl(9, F_GETFD) >= 0 || errno != EBADF) return 1;
    struct stat file;
    if (fstat(0, &file) || !S_ISREG(file.st_mode) || file.st_nlink) return 1;
    if (write(0, "x", 1) >= 0 || !ftruncate(0, 0)) return 1;
    char c;
    return read(0, &c, 1) == 1 && c == 'a' ? 0 : 1;
  }
  if (!strcmp(argv[1], "nested")) {
    // Keep a small parent alive while its larger descendant reports its own peak.
    touch(8 * 1024 * 1024);
    pid_t pid = fork();
    if (pid < 0) return 1;
    if (pid) {
      int status;
      if (waitpid(pid, &status, 0) != pid || !WIFEXITED(status)) return 1;
      return WEXITSTATUS(status);
    }
  }
  touch((!strcmp(argv[1], "small") ? 4 : 48) * 1024 * 1024);
  char input[3];
  if (read(0, input, 3) != 3 || write(2, input, 3) != 3) return 1;
  struct rusage usage;
  if (usleep(20000) || getrusage(RUSAGE_SELF, &usage)) return 1;
  int64_t kib = usage.ru_maxrss;
#ifdef __APPLE__
  kib /= 1024;
#endif
  return write(1, &kib, sizeof kib) == sizeof kib ? 37 : 1;
}
C
"${CC:-cc}" -O2 resident.c -o resident
mkdir 'input files'
printf a | TMPDIR="$work/input files" ./streams 0 0 -- "$work/resident" descriptors 9<expected >out 2>err
rmdir 'input files'
printf 'exit 0 0 0\n' | cmp - out
[[ ! -s err ]] || exit 1
"$repo/dx" run --allow-run /usr/bin/printf "$fixture" printf >out 2>err
printf '7/0\n' | cmp - out
[[ ! -s err && $("$repo/dx" run "$fixture" printf) == denied ]] || exit 1
[[ $(./streams printf) == denied ]] || exit 1
"${timed[@]}" ./streams peaks "$work/resident" >out 2>err
printf 'independent peaks\n' | cmp - out
[[ ! -s err ]] || exit 1
# A deadline covers either silent stream, a wait after EOF and descendants holding the pipe.
for redirects in '1>&-' '2>&-' '1>&- 2>&-'; do
  "${timed[@]}" ./streams --timeout 250 4 4 -- /bin/sh -c \
    "echo \$\$ > timed.pid; printf part; printf data >&2; exec /bin/sleep 6 $redirects" </dev/null >out 2>err
  printf 'timeout\n' | cmp - out
  read -r pid <timed.pid
  [[ ! -s err && $pid =~ ^[0-9]+$ ]] || exit 1
  if kill -0 "$pid" 2>/dev/null; then exit 1; fi
done
"${timed[@]}" ./streams --timeout 500 4 0 -- "$work/resident" hold </dev/null >out 2>err
printf 'timeout\n' | cmp - out
[[ ! -s err ]] || exit 1
./resident released
[[ $(./streams --timeout 500 3 3 -- /bin/echo </dev/null) == denied ]] || exit 1
printf '\000\377\n' | "$repo/dx" run --allow-run /bin/sh "$fixture" --timeout 5000 3 1 -- \
  /bin/sh -c 'printf z >&2; cat; exit 23' >out 2>err
printf 'exit 23 3 1\n\000\377\nz' | cmp - out
[[ ! -s err ]] || exit 1
# All adapters must reap the overflowing child without publishing either partial stream.
for channel in 1 2; do
  for variant in streams measure bounded; do
    cmd="echo \$\$ > $variant.pid; printf x; printf y >&2; printf z >&$channel; exec /bin/sleep 30"
    if [[ $variant == streams ]]; then
      "${timed[@]}" ./streams 1 1 -- /bin/sh -c "$cmd" </dev/null >out 2>err
    elif [[ $variant == bounded ]]; then
      "${timed[@]}" ./streams --timeout 5000 1 1 -- /bin/sh -c "$cmd" </dev/null >out 2>err
    else
      "${timed[@]}" ./streams overflow "$cmd" >out 2>err
    fi
    printf 'overflow\n' | cmp - out
    read -r pid <"$variant.pid"
    [[ ! -s err && $pid =~ ^[0-9]+$ ]] || exit 1
    if kill -0 "$pid" 2>/dev/null; then exit 1; fi
  done
done
[[ $(./streams 0 0 -- /bin/sh -c 'kill -TERM $$' </dev/null) == 'signal 15 0 0' ]] || exit 1
[[ $(./streams 3 0 -- /bin/sh -c 'printf %s "$1"' child 'a b' </dev/null) == $'exit 0 3 0\na b' ]] || exit 1
printf '\000\377\n' | ./streams 3 3 -- /bin/sh -c 'printf "\377\0Z" >&2; cat' >out 2>err
printf 'exit 0 3 3\n\000\377\n\377\000Z' | cmp - out
[[ ! -s err ]] || exit 1
# Write to both pipes concurrently before consuming the full binary input.
head -c 262144 /dev/zero | tr '\000' '*' >payload
"${timed[@]}" ./streams 524288 262144 -- /bin/sh -c \
  'head -c 262144 /dev/zero >&2 & head -c 262144 /dev/zero; wait; cat' <payload >out 2>err
{
  printf 'exit 0 524288 262144\n'
  head -c 262144 /dev/zero
  cat payload
  head -c 262144 /dev/zero
} | cmp - out
[[ ! -s err ]] || exit 1
# Fill stderr before the first stdout byte and compare with the same binary frames.
"${timed[@]}" ./streams --timeout 5000 524288 262144 -- /bin/sh -c \
  'head -c 262144 /dev/zero >&2; head -c 262144 /dev/zero; cat' <payload >timed-output 2>err
cmp out timed-output
[[ ! -s err ]] || exit 1
# Either stream can close first or exceed its own bound while its sibling stays open.
[[ $("${timed[@]}" ./streams 0 1 -- /bin/sh -c 'exec 1>&-; printf x >&2' </dev/null) == $'exit 0 0 1\nx' ]] || exit 1
[[ $("${timed[@]}" ./streams 1 0 -- /bin/sh -c 'exec 2>&-; printf y' </dev/null) == $'exit 0 1 0\ny' ]] || exit 1
for channel in 1 2; do
  for n in 0 8 65536; do
    "${timed[@]}" ./streams "$n" "$n" -- /bin/sh -c \
      "if [ $n -gt 0 ]; then head -c $n /dev/zero >&$channel; fi; printf x >&$channel; exec /bin/sleep 30" </dev/null >out 2>err
    printf 'overflow\n' | cmp - out
    [[ ! -s err ]] || exit 1
  done
done
cat >repeat.dx <<'DX'
(import std/cli)
(import std/process)
(fn repeat [(n i32/T)] unit/T
  (if (= n 0) ()
    (do
      (match (process/capture-shell "printf abc" (array/literal text/T) 2)
        ((Err (OutputLimit)) ())
        (_ (cli/exit 1)))
      (match (process/capture-input "/bin/sh" (array/literal text/T "-c" "cat") (byte-array/literal 1) 0)
        ((Err (OutputLimit)) ())
        (_ (cli/exit 1)))
      (match (process/capture-streams "/bin/sh" (array/literal text/T "-c" "echo x >&2") (byte-array/literal) 0 0)
        ((Err (OutputLimit)) ())
        (_ (cli/exit 1)))
      (match (process/capture-streams "/missing" (array/literal text/T) (byte-array/literal) 0 0)
        ((Err (Host _)) ())
        (_ (cli/exit 1)))
      (match (process/capture-input "/missing" (array/literal text/T) (byte-array/literal) 0)
        ((Err (Host _)) ())
        (_ (cli/exit 1)))
      (match (process/capture "/missing" (array/literal text/T) 5)
        ((Err (Host _)) ())
        (_ (cli/exit 1)))
      (repeat (- n 1)))))
(fn main [] unit/T
  (do (repeat 40)
    (match (process/capture-shell "printf ok" (array/literal text/T) 2)
      ((Ok out) (cli/write-bytes (get out stdout)))
      (_ (cli/exit 1)))))
DX
"$repo/dx" build --allow-run /bin/sh --allow-run /missing repeat.dx --format native -o repeat
[[ $(ulimit -n 32; "${timed[@]}" ./repeat) == ok ]] || exit 1

if [[ $OSTYPE == darwin* ]]; then
  # A scoped child needs the Linux lifetime watcher.
  cat >scoped.dx <<'DX'
(import std/cli)
(import std/process)
(import std/result)
(fn main [] unit/T
  (match (process/with-child "/bin/sh" (array/literal _ "-c" "exit 0") 32 1000
    (lambda [_] (result/T unit/T process/Error) (trap)))
    ((Err (Host code)) (cli/println code))
    (_ (cli/exit 1))))
DX
  [[ $("$repo/dx" run --allow-run /bin/sh scoped.dx) == "$(perl -MErrno=ENOTSUP -e 'print ENOTSUP')" ]] || exit 1
  exit 0
fi
fixture=$repo/tests/fixtures/interactive.dx
"$repo/dx" run --allow-run /usr/bin/cat "$fixture" echo >echo.out
printf 'first\n雪\n' | cmp - echo.out
"$repo/dx" build --allow-run /bin/sh --allow-run /usr/bin/cat --allow-run /missing \
  "$fixture" --format native -o live
timeout 12 ./live checks <&-
for mode in capture measure; do
  timeout 8 ./live "$mode" >sibling.pid 2>diagnostics
  [[ ! -s diagnostics ]] || false
  for file in sibling.pid capture.pid; do
    read -r pid <"$file"
    [[ $pid =~ ^[0-9]+$ && ! -e /proc/$pid ]] || false
    rm "$file"
  done
done
pid=$(./live early)
[[ $pid =~ ^[0-9]+$ && ! -e /proc/$pid ]] || false
if ./live trap >pid 2>failure; then exit 1; fi
grep -Fq 'wasm trap' failure
read -r pid <pid
[[ $pid =~ ^[0-9]+$ && ! -e /proc/$pid ]] || false

# Both active scopes must release their direct children on return, exit and trap.
for mode in nested-early nested-exit nested-trap; do
  status=0
  ./live "$mode" >pids 2>diagnostics || status=$?
  if [[ $mode == nested-trap ]]; then
    [[ $status != 0 ]] || false
    grep -Fq 'wasm trap' diagnostics
  elif [[ $mode == nested-exit ]]; then
    [[ $status == 255 && ! -s diagnostics ]] || false
  else
    [[ $status == 0 && ! -s diagnostics ]] || false
  fi
  mapfile -t pair <pids
  [[ ${#pair[@]} == 2 && ${pair[0]} != "${pair[1]}" ]] || false
  for pid in "${pair[@]}"; do
    [[ $pid =~ ^[0-9]+$ && ! -e /proc/$pid ]] || false
  done
done

# Keep the callback blocked outside the process host while the watchdog expires.
mkfifo control
exec 9<>control
for mode in watch death; do
  ./live "$mode" <&9 >"$mode.pid" &
  host=$!
  for ((i=0; i<200; i++)); do
    [[ ! -s $mode.pid ]] || break
    sleep 0.01
  done
  read -r pid <"$mode.pid"
  [[ $pid =~ ^[0-9]+$ && -e /proc/$pid ]] || false
  if [[ $mode == death ]]; then
    kill -KILL "$host"
    wait "$host" 2>/dev/null && exit 1
  fi
  for ((i=0; i<200; i++)); do
    [[ -e /proc/$pid ]] && ! grep -q '^State:.*Z' "/proc/$pid/status" 2>/dev/null || break
    sleep 0.01
  done
  [[ ! -e /proc/$pid ]] || grep -q '^State:.*Z' "/proc/$pid/status"
  if [[ $mode == watch ]]; then
    echo resume >&9
    wait "$host"
    [[ ! -e /proc/$pid ]] || false
  fi
done
exec 9>&-
