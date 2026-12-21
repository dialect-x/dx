#!/usr/bin/env bash
set -Ceuo pipefail
cd -- "$(dirname -- "$0")/.."
check=false
if [[ ${1-} == --check ]]; then check=true; shift; fi
if (( $# )); then echo 'Usage: bash verify/ascii-law.sh [--check]' >&2; exit 2; fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-ascii-law.XXXXXXXX")
trap 'rm -r -- "$work"' EXIT
DX_COMPILER=${DX_COMPILER:-$(node tools/local-compiler.mjs)}
export DX_COMPILER DX_CACHE_DIR="$work/cache"
runtime=(wasmtime run -W gc=y,function-references=y,tail-call=y)
client=verify/ascii-pair.test.dx

./dx test "$client"
./dx build verify/ascii-law.dx -o "$work/check.wasm"

compile_query() {
  ./dx build --module "$1" -o "$work/$2.wasm"
  wasm-tools validate "$work/$2.wasm"
  "${runtime[@]}" "$work/check.wasm" < "$work/$2.wasm" > "$work/$2.smt2"
  grep -Fx '(check-sat)' "$work/$2.smt2" > /dev/null
}

reject_change() {
  local file="$work/$1.wasm" status=0
  wasm-tools print "$work/original.wasm" | sed "$2" | wasm-tools parse - -o "$file"
  wasm-tools validate "$file"
  "${runtime[@]}" "$work/check.wasm" < "$file" > "$file.out" 2> "$file.err" || status=$?
  [[ $status == 1 && ! -s $file.out ]]
  cmp "$file.err" <(printf 'unsupported ASCII comparison\n')
  printf 'Rejected %s\n' "$1"
}

compile_query "$client" original
reject_change narrow-array 's/(mut i16)/(mut i8)/'
reject_change duplicate-input 's/^    local.get 1$/    local.get 0/'
reject_change signed-read 's/array.get_u/array.get_s/'
reject_change signed-test 's/i32.lt_u/i32.lt_s/'
reject_change wrong-index 's/local.set 3/local.set 1/'

if ! $check; then
  proof=$(z3 -T:10 -in < "$work/original.smt2")
  [[ $proof == unsat ]] || { printf 'Expected unsat, got %s\n' "$proof" >&2; exit 1; }
  printf 'Proved ASCII comparison for all UTF-16 pairs\n'
fi

replay() {
  "${runtime[@]}" --invoke check "$work/$1.wasm" "$2" "$3" 2> "$work/$4.err" ||
    { cat "$work/$4.err" >&2; exit 1; }
}

mutate() {
  local width=$1 answer a b before after
  mkdir "$work/$width"
  ./dx select --check --source "(replace (inside (form fn/private same) (atom 26)) $width :expect 1)" \
    std/ascii.dx > "$work/$width/ascii.dx"
  ./dx select --source '(replace (atom std/ascii) ascii :expect 1)' "$client" > "$work/$width/client.dx"
  compile_query "$work/$width/client.dx" "$width"
  if cmp -s "$work/original.smt2" "$work/$width.smt2"; then
    printf 'Missing width change for %s\n' "$width" >&2
    exit 1
  fi
  if $check; then return; fi

  answer=$({ cat "$work/$width.smt2"; echo '(get-value (a b))'; } | z3 -T:10 -in)
  local witness='^sat[[:space:]]+\(\(a #x([[:xdigit:]]{4})\)[[:space:]]+\(b #x([[:xdigit:]]{4})\)\)$'
  [[ $answer =~ $witness ]] || { printf 'Expected a witness, got %s\n' "$answer" >&2; exit 1; }
  a=$((16#${BASH_REMATCH[1]}))
  b=$((16#${BASH_REMATCH[2]}))
  before=$(replay original "$a" "$b" "$width-original")
  after=$(replay "$width" "$a" "$b" "$width-changed")
  printf 'Width %s replayed U+%04X and U+%04X with results %s then %s\n' "$width" "$a" "$b" "$before" "$after"
  [[ $before == "$2" && $after == "$3" ]]
}

mutate 25 1 0
mutate 27 0 1
