#!/usr/bin/env bash
set -Ceuo pipefail
cd -- "$(dirname -- "$0")/.."
check=false
if [[ ${1-} == --check ]]; then check=true; shift; fi
if (( $# )); then echo 'Usage: bash verify/utf16-law.sh [--check]' >&2; exit 2; fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-utf16-law.XXXXXXXX")
trap 'rm -r -- "$work"' EXIT
DX_COMPILER=${DX_COMPILER:-$(node tools/local-compiler.mjs)}
export DX_COMPILER DX_CACHE_DIR="$work/cache"
runtime=(wasmtime run -W gc=y,function-references=y,tail-call=y)
client=verify/utf16.test.dx

./dx test "$client"
./dx build verify/utf16-law.dx -o "$work/checker.wasm"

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
  [[ $status == 1 && ! -s $wasm.out ]]
  cmp "$wasm.err" <(printf 'unsupported UTF-16 predicate\n')
  printf 'Rejected %s\n' "$1"
}

compile_query "$client" original
reject_change narrow-array 's/(mut i16)/(mut i8)/'
reject_change nullable-input 's/(param (ref 0))/(param (ref null 0))/g'
reject_change signed-read 's/array.get_u/array.get_s/'
reject_change short-step 's/i32.const 2$/i32.const 1/'
reject_change changed-bound 's/local.set 3/local.set 2/'
reject_change unsigned-result 's/i32.lt_s/i32.lt_u/'

if ! $check; then
  proof=$(z3 -T:10 -in < "$work/original.smt2")
  [[ $proof == unsat ]] || { printf 'Expected unsat, got %s\n' "$proof" >&2; exit 1; }
  echo 'Verified the compiled UTF-16 scan step'
fi

# Supply the raw code units in Wasm so the host cannot repair an unpaired surrogate.
replay() {
  local wat="$work/$1.wat" wasm="$work/$5/$1-replay.wasm" entry
  entry=$(sed -n 's/^  (export "check" (func \([0-9][0-9]*\)))$/\1/p' "$wat")
  [[ $entry =~ ^[0-9]+$ ]]
  {
    sed '$d' "$wat"
    printf '  (func (export "witness") (result i32) i32.const %d ' "$3"
    if [[ $2 == 2 ]]; then printf 'i32.const %d ' "$4"; fi
    printf 'array.new_fixed 0 %d call %d)\n)\n' "$2" "$entry"
  } | wasm-tools parse - -o "$wasm"
  wasm-tools validate "$wasm"
  "${runtime[@]}" --invoke witness "$wasm" 2> "$wasm.err" || { cat "$wasm.err" >&2; exit 1; }
}

mutate() {
  local name=$1 value=$2 occurrences=$3 guard=$4 answer a b before after width
  if [[ $guard == pair ]]; then width=2; else width=1; fi
  mkdir "$work/$name"
  ./dx select --check --source \
    "(replace (inside (form fn/private scan) (atom $value)) $((value + 1)) :expect $occurrences)" \
    std/utf16.dx > "$work/$name/utf16.dx"
  ./dx select --source '(replace (atom std/utf16) utf16 :expect 1)' "$client" > "$work/$name/client.dx"
  compile_query "$work/$name/client.dx" "$name"
  if cmp -s "$work/original.smt2" "$work/$name.smt2"; then echo "Missing change in $name" >&2; exit 1; fi
  if $check; then return; fi

  answer=$({
    sed '/^(check-sat)$/d' "$work/$name.smt2"
    printf '(assert (= i zero))\n(assert (= n (_ bv%d 32)))\n(assert %s)\n' "$width" "$guard"
    echo '(check-sat)'
    echo '(get-value (a b))'
  } | z3 -T:10 -in)
  local witness='^sat[[:space:]]+\(\(a #x([[:xdigit:]]{4})\)[[:space:]]+\(b #x([[:xdigit:]]{4})\)\)$'
  [[ $answer =~ $witness ]] || { printf 'Expected a witness, got %s\n' "$answer" >&2; exit 1; }
  a=$((16#${BASH_REMATCH[1]}))
  b=$((16#${BASH_REMATCH[2]}))
  before=$(replay original "$width" "$a" "$b" "$name")
  after=$(replay "$name" "$width" "$a" "$b" "$name")
  if [[ $guard == pair ]]; then
    printf '%s [%d %d] returned %s then %s\n' "$name" "$a" "$b" "$before" "$after"
    [[ $before == 1 && $after == 0 ]]
  else
    printf '%s [%d] returned %s then %s\n' "$name" "$a" "$before" "$after"
    [[ $before == 0 && $after == 1 ]]
  fi
}

mutate high 55296 1 unpaired
mutate low 56320 2 pair
mutate mask 64512 2 unpaired
