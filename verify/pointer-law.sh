#!/usr/bin/env bash
set -Ceuo pipefail
cd -- "$(dirname -- "$0")/.."
check=false
if [[ ${1-} == --check ]]; then check=true; shift; fi
if (( $# )); then echo 'Usage: bash verify/pointer-law.sh [--check]' >&2; exit 2; fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-pointer-law.XXXXXXXX")
trap 'rm -r -- "$work"' EXIT
DX_COMPILER=${DX_COMPILER:-$(node tools/local-compiler.mjs)}
export DX_COMPILER DX_CACHE_DIR="$work/cache"
runtime=(wasmtime run -W gc=y,function-references=y,tail-call=y)
client=verify/pointer-law.test.dx

./dx test "$client"
./dx build verify/pointer-law.dx -o "$work/checker.wasm"

compile_query() {
  local wasm="$work/$2.wasm"
  ./dx build --module "$1" -o "$wasm"
  wasm-tools validate "$wasm"
  "${runtime[@]}" "$work/checker.wasm" < "$wasm" > "$work/$2.smt2"
  grep -Fx '(check-sat)' "$work/$2.smt2" > /dev/null
}

reject_change() {
  local wasm="$work/$1.wasm" status=0
  sed "$2" "$work/original.wat" | wasm-tools parse - -o "$wasm"
  wasm-tools validate "$wasm"
  "${runtime[@]}" "$work/checker.wasm" < "$wasm" > "$wasm.out" 2> "$wasm.err" || status=$?
  [[ $status == 1 && ! -s $wasm.out ]]
  cmp "$wasm.err" <(printf 'unsupported JSON Pointer writer\n')
  printf 'Rejected %s\n' "$1"
}

prove() {
  if $check; then return; fi
  local answer
  answer=$(z3 -T:10 -in < "$work/$1.smt2")
  [[ $answer == unsat ]] || { printf 'Expected unsat, got %s\n' "$answer" >&2; exit 1; }
  printf 'Verified JSON Pointer writer (%s)\n' "$1"
}

compile_query "$client" original
wasm-tools print "$work/original.wasm" -o "$work/original.wat"
reject_change narrow-array 's/(mut i16)/(mut i8)/'
reject_change nullable-input 's/(param (ref 2) (ref 2) i32 i32)/(param (ref 2) (ref null 2) i32 i32)/g'
reject_change signed-read 's/array.get_u 2/array.get_s 2/'
reject_change lost-position '/^  (func .* (param (ref 2) (ref 2) i32 i32)/,/^  )$/s/local.set 3$/local.set 2/'
reject_change wrong-source '/^  (func .* (param (ref [0-9]*) i32 (ref 2))/,/array.copy 2 2$/s/local.get 2$/local.get 3/'
prove original
./dx select --source '(replace (atom std/json-pointer) json-pointer :expect 1)' "$client" > "$work/client.dx"

replay() {
  local err="$work/$1/$2.err"
  "${runtime[@]}" --invoke check "$work/$2.wasm" "$3" 2> "$err" || { cat "$err" >&2; exit 1; }
}

# Replay solver witnesses in the middle token of ["", u, ""] through both public clients.
mutate() {
  local name=$1 condition=$3 unit=47 expected=0 answer before after
  mkdir "$work/$name"
  ./dx select --check --source "$2" std/json-pointer.dx > "$work/$name/json-pointer.dx"
  cat "$work/client.dx" > "$work/$name/client.dx"
  compile_query "$work/$name/client.dx" "$name"

  if [[ $condition == malformed ]]; then
    cmp "$work/original.smt2" "$work/$name.smt2"
    unit=55296
  elif cmp -s "$work/original.smt2" "$work/$name.smt2"; then
    echo "Missing change in $name" >&2
    exit 1
  elif [[ $condition == equivalent ]]; then
    prove "$name"
    expected=1
  elif $check; then
    if [[ $condition == plain ]]; then unit=65; fi
  else
    answer=$({
      sed '/^(check-sat)$/d' "$work/$name.smt2"
      echo '(assert (= n #x00000001))'
      if [[ $condition == plain ]]; then
        echo '(assert (and (= at #x00000001) (= limit #x00000004) (not special) (bvult u #xd800)))'
      else
        echo '(assert (and (= at #x00000002) (= limit #x00000005) special))'
      fi
      echo '(check-sat)'
      echo '(get-value (u))'
    } | z3 -T:10 -in)
    local witness='^sat[[:space:]]+\(\(u #x([[:xdigit:]]{4})\)\)$'
    [[ $answer =~ $witness ]] || { printf 'Expected a witness, got %s\n' "$answer" >&2; exit 1; }
    unit=$((16#${BASH_REMATCH[1]}))
  fi
  before=$(replay "$name" original "$unit")
  after=$(replay "$name" "$name" "$unit")
  printf '%s [%d] returned %s then %s\n' "$name" "$unit" "$before" "$after"
  [[ $before == 1 && $after == "$expected" ]]
}

mutate packed-digit '(replace (inside (form fn/private escape) (atom 49)) 65585 :expect 1)' equivalent
mutate wrong-digit '(replace (inside (form fn/private escape) (atom 49)) 48 :expect 1)' escaped
mutate short-advance '(replace (inside (form fn/private escape) (atom 2)) 1 :expect 1)' escaped
mutate wrong-separator '(replace (inside (form fn/private finish) (atom 47)) 126 :expect 1)' plain
mutate overwritten-slash '(replace (inside (form fn/private finish) (form u16-array/copy) (exact (+ at 1))) (+ at 0) :expect 1)' plain
mutate token-offset '(replace (inside (form fn/private measure) (exact (raise offset))) (raise at) :expect 1)' malformed
