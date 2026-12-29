#!/usr/bin/env bash
# Checks mapped traps, guest output and source edits across execution hosts.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
if [[ -n ${TMPDIR-} && $TMPDIR != /* ]]; then export TMPDIR=$PWD/$TMPDIR; fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-run-map-XXXXXX")
trap 'rm -rf -- "$work"' EXIT
if [[ -n ${DX_COMPILER-} && $DX_COMPILER != /* ]]; then export DX_COMPILER=$PWD/$DX_COMPILER; fi
mkdir "$work/guest"
cd -P "$work/guest"
entry='entry🙂 #.dx'
label='entry%F0%9F%99%82%20%23.dx'
mode=${1-}
on_hosts() {
  "$@"
  if [[ $mode == --native ]]; then "$@" --read-dir "$PWD"; fi
}

run() {
  local wanted=$1 input=$2
  shift 2
  # Capture all three pipes and distinguish a real exit 134 from signal termination.
  status=$(python3 -I -S - "$input" "$repo/dx" run "$@" <<'PYTHON'
from pathlib import Path
import subprocess
import sys

result = subprocess.run(sys.argv[2:], input=Path(sys.argv[1]).read_bytes(), capture_output=True)
if result.returncode < 0:
    raise SystemExit(f"dx terminated by signal {-result.returncode}")
Path('../out').write_bytes(result.stdout)
Path('../err').write_bytes(result.stderr)
print(result.returncode)
PYTHON
  ) || exit 1
  if [[ $wanted == failure && $status != 0 ]]; then return; fi
  if [[ $status != "$wanted" ]]; then
    printf 'Expected %s, got %s for run %s\n' "$wanted" "$status" "$*" >&2
    tail -c 500 ../err >&2
    exit 1
  fi
}

locations() {
  printf 'dX source locations\n  0: %s\n' "$1" >../expected
  if [[ $# == 2 ]]; then printf '  1: %s:%s\n' "$label" "$2" >>../expected; fi
  tail -c "$(wc -c <../expected)" ../err | cmp ../expected -
}

printf %s '(export/fn divide [(n i32/T)] i32/T
  (+ 1
    (i32// 42 n)))
(export/fn make [(n i32/T)] (-> i32/T i32/T)
  (lambda [x]
    (i32// n x)))' >../math
cp ../math math.dx
printf %s '(import math)
(import std/cli)
(fn main [] unit/T
  (let arg (array/get (cli/args) 0)
    (do
      (match (cli/read-stdin-text)
        ((Ok data) (do (cli/print data) (cli/eprint data)))
        ((Err _) (cli/exit 9)))
      (match arg
        ("trap" (cli/println (math/divide 0)))
        ("other" (cli/println (math/divide 0)))
        ("closure" (let f (math/make 42)
          (cli/println (+ (f 2) (apply f 0)))))
        ("dispatch" (cli/println
          (table/call slots 0 [i32/T] i32/T 0)))
        ("empty" (cli/println (missing)))
        ("exit" (cli/exit 37))
        (_ (cli/println arg))))))
(table slots funcref 2)
(elements slots 0 [math/divide])
(fn missing [] i32/T
  (do 0 (table/call slots 1 [i32/T] i32/T 2)))' >"$entry"
printf 'bytes 🙂\n' >../input
# Guest text can resemble a Wasm backtrace beyond the diagnostic suffix limit.
{
  printf '%160000s' '' | tr ' ' x
  printf '\0error while executing at wasm backtrace:\n'
  printf '    0:    0x2c0 - <unknown>!<wasm function 2>\n    2: wasm trap: unreachable\n'
} >../message

check_traps() {
  local trapped
  local -a mapped=("$@" --source-map "$entry")
  run 0 ../input --source-map "$@" "$entry" --source-map
  { cat ../input; printf '%s\n' --source-map; } | cmp - ../out
  cmp ../input ../err

  run 37 ../message "${mapped[@]}" exit
  cmp ../message ../out
  cmp ../message ../err

  run failure ../input "$@" "$entry" trap
  trapped=$status
  grep -Fq 'integer divide by zero' ../err
  if grep -Fq 'dX source locations' ../err; then exit 1; fi
  run "$trapped" ../message "${mapped[@]}" trap
  cmp ../message ../out
  head -c "$(wc -c <../message)" ../err | cmp ../message -
  grep -Fq 'integer divide by zero' ../err
  locations math.dx:3:5 10:30
  run "$trapped" ../input "${mapped[@]}" other
  locations math.dx:3:5 11:31
  run "$trapped" ../input "${mapped[@]}" closure
  locations math.dx:6:5 13:33
  run "$trapped" ../input "${mapped[@]}" dispatch
  locations math.dx:3:5 15:11
  run "$trapped" ../input "${mapped[@]}" empty
  locations "$label:22:9" 16:31
}
on_hosts check_traps

{ printf '\n\n'; cat ../math; } >math.dx
run failure ../input --source-map "$entry" trap
locations math.dx:5:5 10:30

check_bounds() {
  local column=$1
  shift
  run failure ../input "$@" --source-map "$entry" bounds
  locations "$label:2:$column"
}
# The emoji before the expression counts as two UTF-16 code units.
bounds() {
  printf '(fn main [] unit/T\n  (do "🙂" %s ()))\n(memory heap 1)' "$2" >"$entry"
  on_hosts check_bounds "$1"
}
bounds 12 '(array/get (array/literal _ 42) (byte-array/get (byte-array/literal 1) 0))'
bounds 37 '(memory/store-i32 heap 0 (memory/load-i32 heap :offset 130 65535))'
bounds 12 '(memory/store-i32 heap 65535 (memory/load-i32 heap :offset 130 0))'

# The mapped reader must mirror arbitrary guest bytes without decoding them.
printf %s '(import std/cli)
(fn main [] unit/T
  (do
    (memory/store-i32 cli/scratch 0 16)
    (memory/store-i32 cli/scratch 4 2)
    (memory/store-i32 cli/scratch 16 255)
    (cli/fd-write 2 0 1 8)
    (cli/exit 13)))' >"$entry"
run 13 /dev/null --source-map "$entry"
cmp /dev/null ../out
printf '\377\0' | cmp - ../err

if [[ $mode == --native ]]; then
  printf %s '(import std/clock) (import std/cli) (import math)
(fn main [] unit/T (do (clock/now) (match (cli/read-stdin-text) ((Ok data) (cli/eprint data)) (_ (trap))) (cli/println (math/divide 0))))' >"$entry"
  printf 'guest\0' >../guest-input
  # On ARM64 the clock adapter uses the CLI until a directory requires the embedded runner.
  if [[ $OSTYPE != linux* || $HOSTTYPE != x86_64 ]]; then
    run failure ../guest-input --allow-clock "$entry" trap
    trapped=$status
  else
    trapped=1
  fi
  run "$trapped" ../guest-input --allow-clock --source-map "$entry" trap
  head -c 6 ../err | cmp ../guest-input -
  locations math.dx:5:5 2:120
  mv ../err ../direct
  run 1 ../guest-input --allow-clock --source-map --read-dir "$PWD" "$entry" trap
  head -c 6 ../err | cmp ../guest-input -
  locations math.dx:5:5 2:120
  if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then cmp ../direct ../err; fi
  run 1 ../input --source-map "$entry" trap
  printf 'Monotonic clock access requires --allow-clock\n' | cmp - ../err
fi

shopt -s dotglob
files=(*)
[[ ${#files[@]} == 2 && -f $entry && -f math.dx ]] || exit 1

# The compiler must receive the script name even when it spells the option terminator.
if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then
  printf '%s\n' '#!/usr/bin/env dx' '(fn main [] unit/T (trap))' >./--
  run failure /dev/null --source-map ./--
  locations --:2:20
  "$repo/dx" build --source-map ./-- -o ../script.wasm
  grep -Fq '"sources":["guest/--"]' ../script.wasm.map
fi
