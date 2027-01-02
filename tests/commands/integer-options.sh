#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-integer-options.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"

# Compose typed arguments without looking up option names in the handler.
cat > typed.dx <<'DX'
(import std/cli)
(import std/command)
(import std/option)
(import std/text)

(fn show [(prefix (option/T text/T)) (copies i32/T)
  (first (option/T text/T)) (others (array/T text/T))] unit/T
  (cli/println (text/format (option/value-or prefix "none") ":" copies ":"
    (option/value-or first "empty") ":" (text/join others ","))))

(fn main [] unit/T
  (cli/parse-as "typed" "Show parsed words."
    (command/combine4
      (command/option "prefix" "p")
      (command/integer-or "copies" 2 "n" :min 1)
      (command/optional "word")
      (command/rest "more")
      show)))
DX
"$repo/dx" run typed.dx -h > help
"$repo/dx" run typed.dx --help | cmp help -
grep -Fq 'Show parsed words.' help
[[ $("$repo/dx" run typed.dx) == "none:2:empty:" ]] || false
[[ $("$repo/dx" run typed.dx --prefix=one -n3 a -- -b c) == "one:3:a:-b,c" ]] || false
status=0
"$repo/dx" run typed.dx -n0 > out 2> err || status=$?
[[ $status == 2 && ! -s out ]] || false
grep -Fq 'invalid' err

cat > limit.dx <<'DX'
(import std/cli)
(import std/command)
(import std/option)

(fn main [] unit/T
  (match (cli/parse-as "limit" "Limit output." (command/integer "lines" "n" :min 0 :max 50))
    ((None) (cli/println "all"))
    ((Some n) (cli/println n))))
DX
"$repo/dx" build limit.dx -o limit.wasm
limit() { wasmtime run limit.wasm "$@"; }
[[ $(limit) == all ]] || false
[[ $(limit --lines=0) == 0 ]] || false
[[ $(limit -n0 --lines 50) == 50 ]] || false
limit --help > help
grep -Fq -- '-n, --lines <N> (range: 0..50)' help
for value in -1 51 abc; do
  status=0
  limit -n "$value" > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || false
  grep -Fxq "limit: invalid --lines '$value', expected an integer in 0..50" err
done

"$repo/dx" build "$repo/tests/fixtures/cli/repeat.dx" -o repeat.wasm
run_repeat() { wasmtime run repeat.wasm "$@"; }
run_repeat -h > help
run_repeat --help | cmp help -
grep -Fxq 'Usage: repeat [OPTIONS] --count <N> <message>' help
grep -Fq -- '-n, --count <N> (required)' help
grep -Fq 'Number of lines. (range: 1..100)' help
[[ $(run_repeat -n2 hello) == $'hello\nhello' ]] || false
[[ $(run_repeat --count=1 -- -h) == '-h' ]] || false
status=0
run_repeat hello > out 2> err || status=$?
[[ $status == 2 && ! -s out ]] || false
grep -Fxq 'repeat: missing required option --count' err
status=0
run_repeat --count 101 hello > out 2> err || status=$?
[[ $status == 2 && ! -s out ]] || false
grep -Fxq "repeat: invalid --count '101', expected an integer in 1..100" err

cat > offsets.dx <<'DX'
(import std/array)
(import std/cli)
(import std/command)

(fn show [(base i32/T) (offsets (array/T i32/T))] unit/T
  (cli/println (array/fold offsets base (lambda [sum offset] (+ sum offset)))))

(fn main [] unit/T
  (cli/parse-as "offsets" "Add offsets."
    (command/combine
      (command/required-integer "base" :min 0)
      (command/integers "offset" "o" :min -5 :max 5)
      show)))
DX
"$repo/dx" build offsets.dx -o offsets.wasm
offsets() { wasmtime run offsets.wasm "$@"; }
offsets -h > help
grep -Fxq 'Usage: offsets [OPTIONS] <base>' help
grep -Fq -- '-o, --offset <N> (repeatable) (range: -5..5)' help
[[ $(offsets 42) == 42 ]] || false
[[ $(offsets -o5 37 --offset=-5 -o 5) == 42 ]] || false
status=0
offsets -o0 bad > out 2> err || status=$?
[[ $status == 2 && ! -s out ]] || false
grep -Fxq "offsets: invalid base 'bad', expected an integer in 0..2147483647" err
status=0
offsets 1 -o0 -o6 -o5 > out 2> err || status=$?
[[ $status == 2 && ! -s out ]] || false
grep -Fxq "offsets: invalid --offset '6', expected an integer in -5..5" err

cat > offset.dx <<'DX'
(import std/cli)
(import std/command)
(import std/option)

(fn main [] unit/T
  (match (cli/parse-as "offset" "Show an offset." (command/optional-integer "offset"))
    ((None) (cli/println "auto"))
    ((Some n) (cli/println n))))
DX
[[ $("$repo/dx" run offset.dx) == auto ]] || false
[[ $("$repo/dx" run offset.dx -- -5) == -5 ]] || false

decode_source="$repo/tests/fixtures/cli/utf8-decode.dx"
[[ $("$repo/dx" run "$decode_source" 240 159 153 130) == '🙂' ]] || false
check_decode() {
  local status=0
  "$@" -h > help
  "$@" --help | cmp - help
  grep -Fxq 'Usage: utf8-decode [OPTIONS] <byte...>' help
  grep -Fq 'Decimal byte. (range: 0..255)' help
  [[ $("$@" 72 101 108 108 111) == Hello ]] || false
  "$@" --dx-complete 65 --he > out
  printf '%s\0' --help | cmp - out
  "$@" > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || false
  grep -Fxq 'utf8-decode: missing argument <byte>' err
  status=0
  "$@" 255 256 bad > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || false
  grep -Fxq "utf8-decode: invalid byte '256', expected an integer in 0..255" err
  status=0
  "$@" 65 255 > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || false
  grep -Fxq 'Invalid UTF-8 at byte 1' err
}
"$repo/dx" build "$decode_source" -o decode.wasm
check_decode wasmtime run decode.wasm
if [[ ${1-} == --native ]]; then
  "$repo/dx" build "$decode_source" --format native -o decode
  check_decode env -i PATH=/nonexistent ./decode
fi
