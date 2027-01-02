#!/usr/bin/env bash
set -Ceuo pipefail
cd -- "$(dirname -- "$0")/.."
check=false
if [[ ${1-} == --check ]]; then check=true; shift; fi
if (( $# )); then echo 'Usage: bash verify/search-window.sh [--check]' >&2; exit 2; fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-search-window.XXXXXXXX")
trap 'rm -r -- "$work"' EXIT
source verify/compiler.sh
runtime=(wasmtime run -W gc=y,function-references=y,tail-call=y)
client=verify/search-window.test.dx

./dx test "$client"
./dx build verify/search-window.dx -o "$work/checker.wasm"

compile_query() {
  local wasm="$work/$2.wasm"
  ./dx build --module "$1" -o "$wasm"
  wasm-tools validate "$wasm"
  wasm-tools print "$wasm" -o "$work/$2.wat"
  "${runtime[@]}" "$work/checker.wasm" < "$wasm" > "$work/$2.smt2"
  grep -Fx '(check-sat)' "$work/$2.smt2" > /dev/null
}

reject_change() {
  local wasm="$work/$1.wasm" status=0
  sed "$2" "$work/original.wat" | wasm-tools parse - -o "$wasm"
  wasm-tools validate "$wasm"
  "${runtime[@]}" "$work/checker.wasm" < "$wasm" > "$wasm.out" 2> "$wasm.err" || status=$?
  [[ $status == 1 && ! -s $wasm.out ]] || false
  cmp "$wasm.err" <(printf 'unsupported search window\n')
  printf 'Rejected %s\n' "$1"
}

compile_query "$client" original
reject_change nonzero-start '1,/i32.const 0$/s/i32.const 0$/i32.const 1/'
reject_change narrow 's/(mut i16)/(mut i8)/'
reject_change nullable 's/(ref 0)/(ref null 0)/g'
reject_change signed 's/array.get_u/array.get_s/'
reject_change clear 's/i64.or$/i64.and/'
reject_change shift 's/i64.shl$/i64.shr_u/'
reject_change bound 's/i32.gt_u$/i32.gt_s/'

# The pattern [42 u 42] occurs only at position two when u differs from 42.
# Supply raw units so isolated surrogates also reach the original Wasm unchanged.
replay() {
  local wat="$work/$1.wat" wasm="$work/$2/$1-replay.wasm" entry
  entry=$(sed -n 's/^  (export "check" (func \([0-9][0-9]*\)))$/\1/p' "$wat")
  [[ $entry =~ ^[0-9]+$ ]] || false
  {
    sed '$d' "$wat"
    printf '  (func (export "witness") (result i32)\n'
    printf '    i32.const 33 i32.const 42 i32.const 42 i32.const %d i32.const 42 array.new_fixed 0 5\n' "$3"
    printf '    i32.const 42 i32.const %d i32.const 42 array.new_fixed 0 3 call %d)\n)\n' "$3" "$entry"
  } | wasm-tools parse - -o "$wasm"
  wasm-tools validate "$wasm"
  "${runtime[@]}" --invoke witness "$wasm" 2> "$wasm.err" || { cat "$wasm.err" >&2; exit 1; }
}

prove() {
  local answer
  answer=$(z3 -T:10 -in < "$work/$1.smt2")
  [[ $answer == unsat ]] || { printf 'Expected unsat for %s, got %s\n' "$1" "$answer" >&2; exit 1; }
  printf 'Verified %s\n' "$1"
}

mutate() {
  local name=$1 answer unit before after prior=#x0000040000000000
  mkdir "$work/$name"
  ./dx select --check --source "(replace (inside (form fn $2) (exact $3)) $4 :expect 1)" \
    std/text.dx > "$work/$name/literal.dx"
  ./dx select --source '(replace (exact (import std/text)) (import literal :as text) :expect 1)' \
    "$client" > "$work/$name/client.dx"
  compile_query "$work/$name/client.dx" "$name"
  if cmp -s "$work/original.smt2" "$work/$name.smt2"; then echo "Missing change in $name" >&2; exit 1; fi
  if $check; then return; fi
  if [[ $name == extra-bit ]]; then prove "$name"; return; fi

  # The other marked unit is 42 unless the mutation turned off every mark.
  if [[ $name == unmarked ]]; then prior=#x0000000000000000; fi
  # Fix one three-unit window and leave its last unit to the solver.
  answer=$({
    sed '/^(check-sat)$/d' "$work/$name.smt2"
    echo '(assert (and (= size #x00000005) (= n #x00000003) (= pos one) (= d one)))'
    printf '(assert (= bits %s))\n' "$prior"
    echo '(assert (distinct ((_ extract 5 0) unit) #b101010))'
    echo '(check-sat)'
    echo '(get-value (unit))'
  } | z3 -T:10 -in)
  local witness='^sat[[:space:]]+\(\(unit #x([[:xdigit:]]{4})\)\)$'
  [[ $answer =~ $witness ]] || { printf 'Expected a witness, got %s\n' "$answer" >&2; exit 1; }
  unit=$((16#${BASH_REMATCH[1]}))
  before=$(replay original "$name" "$unit")
  after=$(replay "$name" "$name" "$unit")
  printf '%s [%d] returned %s then %s\n' "$name" "$unit" "$before" "$after"
  [[ $before == 1 && $after == 0 ]] || false
}

if ! $check; then prove original; fi
mutate extra-bit skip-bits '(i64/from-i32 1)' '(i64/from-i32 3)'
mutate unmarked skip-bits '(i64/from-i32 1)' '(i64/from-i32 0)'
mutate early-stop skip-bits '(= stride 1)' '(= stride 2)'
mutate wrong-bit find-window '(i64/from-i32 1)' '(i64/from-i32 2)'
mutate overshoot find-window '(if (i64/= (i64/& bits bit) (i64/from-i32 0)) stride 1)' \
  '(if (i64/= (i64/& bits bit) (i64/from-i32 0)) stride 2)'
