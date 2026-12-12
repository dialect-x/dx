#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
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
[[ $(./child /bin/sh -c 'printf "%s %s " "$DX_GRANTED" "${DX_HIDDEN-unset}"; exit 37') == 'visible unset 37' ]]
[[ $(./child /usr/bin/printf '%s ' 'a; echo $(false) 🙂') == 'a; echo $(false) 🙂 0' ]]
[[ $(./child /bin/sh -c 'kill -TERM $$') == 143 ]]
[[ $(./child /bin/echo arg arg) == denied ]]
[[ $(./child /bin/../bin/sh -c 'exit 9') == denied ]]
[[ $(./child "$work/missing" a b) == 258 ]]
if "$repo/dx" run "$repo/examples/shell.dx" arg 2>err; then exit 1; fi
grep -Fxq 'requires --allow-run /bin/sh' err
[[ $("$repo/dx" run --allow-run /bin/sh "$repo/examples/shell.dx" '$(false)' 'a b') == $'$(false)\na b' ]]
if "$repo/dx" run --allow-run sh child.dx 2>err; then exit 1; fi
grep -q 'absolute executable path' err
if "$repo/dx" build --allow-run /bin/sh child.dx 2>err; then exit 1; fi
grep -q 'Configure grants' err

"$repo/dx" build --allow-run /bin/sh --allow-run /usr/bin/printf "$repo/examples/capture.dx" --format native -o capture
./capture --help >help
./capture -h | cmp help -
./capture -- /usr/bin/printf default >out
printf default | cmp - out
status=0
./capture --limit=-1 -- /usr/bin/printf unwanted >out 2>err || status=$?
[[ $status == 2 && ! -s out ]]
grep -q -- '--limit' err
grep -Fq -- '-l, --limit <BYTES>' help
./capture -l0 -- /usr/bin/printf '' >out
[[ ! -s out ]]
./capture --limit=3 -- /usr/bin/printf '\000\377\n' >out
printf '\000\377\n' >expected
cmp out expected
status=0
timeout 10 ./capture -l 262144 -- /bin/sh -c 'head -c 262144 /dev/zero; echo notice >&2; exit 37' >out 2>err || status=$?
[[ $status == 37 ]]
head -c 262144 /dev/zero >expected
cmp out expected
grep -Fxq notice err
for n in 0 8 65536; do
  status=0
  timeout 10 ./capture -l "$n" -- /bin/sh -c 'while :; do printf 123456789; done' >out 2>err || status=$?
  [[ $status == 2 && ! -s out ]]
  grep -Fxq 'stdout exceeds --limit' err
done
cat >repeat.dx <<'DX'
(import std/cli)
(import std/process)
(fn/private repeat [(n i32/T)] unit/T
  (if (= n 0) ()
    (do
      (match (process/capture-shell "printf abc" (array/literal text/T) 2)
        ((Err (OutputLimit)) ())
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
[[ $(ulimit -n 32; timeout 10 ./repeat) == ok ]]
