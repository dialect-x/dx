#!/usr/bin/env bash
set -Ceuo pipefail
cd -- "$(dirname -- "$0")/.."
check=false
if [[ ${1-} == --check ]]; then check=true; shift; fi
if (( $# )); then echo 'Usage: bash verify/editor-boundary.sh [--check]' >&2; exit 2; fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-editor-boundary.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
source verify/compiler.sh
client=verify/editor-boundary.test.dx
runtime=(wasmtime run -W gc=y,function-references=y,tail-call=y)
edits=verify/text-change.test.dx
./dx test "$client" "$edits"
./dx build verify/editor-boundary.dx -o "$work/law.wasm"

build_boundary() {
  ./dx build --module "$1" -o "$work/$2.wasm"
  wasm-tools validate "$work/$2.wasm"
  "${runtime[@]}" "$work/law.wasm" < "$work/$2.wasm" > "$work/$2.smt2"
  grep -Fx '(check-sat)' "$work/$2.smt2" > /dev/null
}

mutate_boundary() {
  mkdir "$work/$1"
  ./dx select --check --source "$2" std/line-index.dx > "$work/$1/line-index.dx"
  ./dx select --source '(replace (atom std/line-index) line-index :expect 1)' "$client" > "$work/$1/client.test.dx"
  build_boundary "$work/$1/client.test.dx" "$1"
}

build_boundary "$client" original
if ! $check; then
  proof=$(z3 -T:10 -in < "$work/original.smt2")
  [[ $proof == unsat ]] || { echo "Expected unsat, got $proof" >&2; exit 1; }
  echo 'Proved boundary values and read safety for all signed offsets'
fi

# Signed array loads fall outside the supported instruction set.
wasm-tools print "$work/original.wasm" | sed 's/array.get_u/array.get_s/g' | wasm-tools parse - -o "$work/signed.wasm"
wasm-tools validate "$work/signed.wasm"
status=0
"${runtime[@]}" "$work/law.wasm" < "$work/signed.wasm" > "$work/out" 2> "$work/err" || status=$?
[[ $status == 1 && ! -s $work/out ]] || false
cmp "$work/err" <(printf 'unsupported editor boundary\n')

check_witness() {
  local name=$1 left=$2 right=$3 offset=$4 before after status=0 claim proof
  mutate_boundary "$name" "$5"
  if cmp -s "$work/original.smt2" "$work/$name.smt2"; then
    echo "No query change for $name" >&2
    exit 1
  fi
  before=$("${runtime[@]}" --invoke check "$work/original.wasm" "$left" "$right" "$offset" 2> "$work/$name.before")
  [[ $before == 0 ]] || false
  after=$("${runtime[@]}" --invoke check "$work/$name.wasm" "$left" "$right" "$offset" 2> "$work/$name.after") || status=$?
  if (( offset < 0 )); then
    [[ $status != 0 ]] || false
    grep -Fq 'wasm trap: out of bounds array access' "$work/$name.after"
    after=trap
    claim='(and (not safe) (= actual zero))'
  else
    [[ $status == 0 && $after == 1 ]] || false
    claim='(and safe (= actual one))'
  fi
  if ! $check; then
    proof=$({
      cat "$work/$name.smt2"
      printf '(assert (and (= n (_ bv2 32)) (= at (_ bv%d 32)) (= left (_ bv%d 16)) (= right (_ bv%d 16)) %s))\n' \
        "$((offset & 4294967295))" "$left" "$right" "$claim"
      echo '(check-sat)'
    } | z3 -T:10 -in)
    [[ $proof == $'sat\nsat' ]] || { echo "Missing witness for $name" >&2; exit 1; }
  fi
  printf '%s at %s on U+%04X U+%04X returned %s then %s\n' "$name" "$offset" "$left" "$right" "$before" "$after"
}

check_witness pair 56319 57343 1 '(replace (inside (form fn paired-low) (atom 1024)) 1023 :expect 2)'
check_witness crlf 13 10 1 '(replace (inside (form export/fn is-editor-boundary) (atom 10)) 13 :expect 1)'
check_witness negative 13 10 -1 '(replace (inside (form export/fn is-editor-boundary) (atom i32/less-unsigned)) < :expect 1)'

reject_editor_test() {
  local label=$1 passes=$2 failures=$3 status=0
  shift 3
  ./dx test "$@" > "$work/$label.log" 2>&1 || status=$?
  [[ $status == 1 ]] || false
  grep -Fq '(returned false)' "$work/$label.log"
  grep -Fxq "$passes passed, $failures failed, 0 file errors" "$work/$label.log" || { cat "$work/$label.log"; return 1; }
}

# The inverse search is absent from the boundary fixture and must fail the separate cursor model.
mutate_boundary inverse '(replace (inside (form fn extra-units) (atom <=)) < :expect 1)'
cmp "$work/original.wasm" "$work/inverse.wasm"
reject_editor_test inverse 0 8 --filter 'UTF-16 offsets round trip' "$work/inverse/client.test.dx"
echo 'Detected an inverse-only change in the cursor model'

# Let the smallest high surrogate incorrectly pass the splice guard.
./dx select --check --source '(replace (inside (form fn can-join) (atom 55296)) 55297 :expect 1)' \
  std/text-change.dx > "$work/text-change.dx"
./dx select --source '(replace (atom std/text-change) text-change :expect 1)' "$edits" > "$work/edits.test.dx"
reject_editor_test edits 4 2 --filter 'sequential UTF-16' "$work/edits.test.dx"
for unit in D800 DFFF; do
  grep -Fq "inserting U+$unit (returned false)" "$work/edits.log"
done
echo 'Detected a missed surrogate join in the edit model'

# Replace one endpoint check at a time with just its numeric bound.
for edge in start end; do
  if [[ $edge == start ]]; then bound='(>= start 0)'
  else bound='(<= end (text/code-unit-length input))'; fi
  mkdir "$work/$edge"
  ./dx select --check --source "(replace (exact (line-index/is-editor-boundary input $edge)) $bound :expect 1)" \
    std/text-change.dx > "$work/$edge/text-change.dx"
  cp "$work/edits.test.dx" "$work/$edge/edits.test.dx"
  reject_editor_test "$edge" 0 1 --filter 'absolute replacement' "$work/$edge/edits.test.dx"
done
echo 'Detected a missed boundary check at each end of an absolute edit'
