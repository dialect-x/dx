#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-repeated.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"

cat > repeated.dx <<'DX'
(import std/array)
(import std/cli)
(import std/command)
(import std/text)

(enum Mode (Read) (Write))

(fn spelling [(mode Mode)] text/T
  (match mode ((Read) "read") ((Write) "write")))

(fn header [(count i32/T) (dirs (array/T text/T))] text/T
  (text/format count ":" (array/length dirs) ":" (text/join dirs ",")))

(fn body [(modes (array/T Mode)) (rest (array/T text/T))] text/T
  (text/format (text/join (array/map modes spelling) ",") ":" (text/join rest ",")))

(fn run [(prefix text/T) (suffix text/T)] unit/T
  (cli/println (text/format prefix ":" suffix)))

(fn main [] unit/T
  (cli/run-with "demo" "Repeatable arguments."
    (command/combine (command/counted-flag "verbose" "v") (command/options "include" "I" "DIR") header)
    (array/literal _
      (command/subcommand "run" "Run."
        (command/combine
          (command/choices "mode" (array/literal Mode (variant Mode Read) (variant Mode Write)) spelling "m")
          (command/rest "word")
          body)
        run))))
DX

check_repeated() {
  local status=0
  [[ $("$@" run) == '0:0:::' ]] || false
  [[ $("$@" -vvIa --include= run -v -I a -mread --mode=write -mread -- -vv -Ib) == '3:3:a,,a:read,write,read:-vv,-Ib' ]] || false
  [[ $("$@" --verbose -Irun run -vvv --include 'a b') == '4:2:run,a b::' ]] || false
  "$@" run -h > out
  grep -Fq -- '-v, --verbose (repeatable)' out
  grep -Fq -- '-I, --include <DIR> (repeatable)' out
  grep -Fq -- '-m, --mode <VALUE> (repeatable)' out
  "$@" --dx-complete run -mread --mode=w > out
  printf '%s\0' --mode=write | cmp - out
  "$@" run -mread -mbad -mwrite > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || false
  grep -Fq "invalid --mode 'bad'" err
}
check_repeated "$repo/dx" run repeated.dx
"$repo/dx" build repeated.dx -o repeated.wasm
check_repeated wasmtime run repeated.wasm
