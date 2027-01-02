#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-choice-options.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"

check_greet() {
  local status=0
  "$@" -h > out
  "$@" --help | cmp - out
  grep -Fq 'Greeting language. (default: en) (choices: en, fr)' out
  "$@" --dx-complete --language= > out
  printf '%s\0' --language=en --language=fr | cmp - out
  [[ $("$@") == Hello ]] || false
  [[ $("$@" -lLfr) == BONJOUR ]] || false
  [[ $("$@" --language=fr -L en) == Hello ]] || false
  "$@" --language=es > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || false
  grep -Fxq "greet: invalid --language 'es', expected one of en, fr" err
}
check_greet "$repo/dx" run "$repo/tests/fixtures/cli/greet.dx"
"$repo/dx" build "$repo/tests/fixtures/cli/greet.dx" -o greet.wasm
check_greet wasmtime run greet.wasm

cat > translate.dx <<'DX'
(import std/cli)
(import std/command)
(import std/enum)
(import std/equal)
(import std/option)
(import std/text)

(export/enum Language (French) (English) (Spanish) :derive [enum/Values equal/Eq])

(export/fn code [(language Language)] text/T
  (match language ((English) "en") ((French) "fr") ((Spanish) "es")))

(export/fn show [(target Language) (source (option/T Language))] unit/T
  (cli/println (text/format (option/value-or (option/map source code) "auto") "->" (code target))))

(fn main [] unit/T
  (cli/parse-as "translate" "Choose languages."
    (command/combine
      (let fallback (variant Language English)
        (command/optional-choice-or "target" fallback (enum/alternatives fallback) code "Output language."))
      (command/optional-choice "source"
        (array/literal _ (variant Language French) (variant Language English)) code "Input language.")
      show)))
DX
"$repo/dx" build translate.dx -o translate.wasm
translate() { wasmtime run translate.wasm "$@"; }
translate -h > out
translate --help | cmp - out
grep -Fq '[target] [source]' out
grep -Fq 'Output language. (default: en) (choices: en, fr, es)' out
grep -Fq 'Input language. (choices: fr, en)' out
[[ $(translate) == 'auto->en' ]] || false
[[ $(translate fr) == 'auto->fr' ]] || false
[[ $(translate -- en fr) == 'fr->en' ]] || false
[[ $(translate es) == 'auto->es' ]] || false
translate --dx-complete '' > out
printf 'en\0fr\0es\0' | cmp - out
translate --dx-complete -- f > out
printf 'fr\0' | cmp - out
translate --dx-complete en '' > out
printf 'fr\0en\0' | cmp - out
status=0
translate fr es > out 2> err || status=$?
[[ $status == 2 && ! -s out ]] || false
grep -Fq "invalid source 'es', expected one of fr, en" err

check_measure() {
  local status=0
  "$@" -h > out
  "$@" --help | cmp - out
  grep -Fxq 'Usage: measure [OPTIONS] --unit <UNIT> <text>' out
  grep -Fq -- '-u, --unit <UNIT> (required)' out
  grep -Fq 'Count UTF-8 bytes or UTF-16 code units. (choices: bytes, utf16)' out
  "$@" --dx-complete --unit=u > out
  printf '%s\0' --unit=utf16 | cmp - out
  [[ $("$@" -ubytes '🍐') == 4 ]] || false
  [[ $("$@" --unit=utf16 '🍐') == 2 ]] || false
  [[ $("$@" -u bytes -- -h) == 2 ]] || false
  "$@" pear > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || false
  grep -Fxq 'measure: missing required option --unit' err
  status=0
  "$@" --unit=unknown pear > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || false
  grep -Fxq "measure: invalid --unit 'unknown', expected one of bytes, utf16" err
}
check_measure "$repo/dx" run "$repo/tests/fixtures/cli/measure.dx"
"$repo/dx" build "$repo/tests/fixtures/cli/measure.dx" -o measure.wasm
check_measure wasmtime run measure.wasm
