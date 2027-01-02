#!/usr/bin/env bash
# Checks nested source queries and the two writes against independent snapshots.
set -euCo pipefail
source "$(dirname -- "$0")/edit-fixture.sh"
(cd "$repo" && ./dx build --compiler "$compiler" tests/fixtures/select-call.dx -o "$work/fixture.wasm")
wasmtime run -W gc=y,function-references=y,tail-call=y --dir . fixture.wasm

matches() {
  local expected=$1
  shift
  invoke 0 "$(<"$expected")"$'\n' /dev/null select --compiler "$compiler" --json "$@" code.dx
  [[ ! -s err ]] || { cat err >&2; exit 1; }
}
empty() {
  invoke 1 '' /dev/null select --compiler "$compiler" --json "$1" code.dx
  [[ ! -s err ]] || { cat err >&2; exit 1; }
}
reject() {
  local original=$1 diagnostic=$2
  shift 2
  invoke 2 '' /dev/null select --compiler "$compiler" --json "$@" code.dx
  printf '%s\n' "$diagnostic" | diff -u - err
  cmp "$original" code.dx
}

cp fields code.dx
matches shorthand '(exact {:field})'
cp heads code.dx
matches names '(form f)'
invoke 0 $'g\n' /dev/null select --compiler "$compiler" --forms '(inside (file "code.dx") (form f) (atom g))' code.dx
[[ ! -s err ]] || false

cp calls code.dx
matches parameter '(nth (form fn f) 2 0 0)'
empty '(child (form fn f) (form g))'
matches outer '(child (form fn f) (form do) (form g))'
matches argument '(inside (form fn f) (child (form g) (atom x)))'
matches exported '(inside (form export/fn h) (form g))'
empty '(inside (form fn f) (atom list))'
matches binding '(child (form fn f) (form) (form x))'

change='(replace (inside (form fn f) (atom g)) z)'
matches preview "$change"
cmp calls code.dx
reject calls 'Overlapping matches in code.dx' --write '(replace (form g) x)'
syntax='Expected (replace SELECTOR FORM), (rewrite SELECTOR FORM), (splice SELECTOR [FORM ...]) or (remove SELECTOR) with optional :expect N'
reject calls "$syntax" --write '(replace (form fn f) x y)'
reject calls '<selector>:1:22: unclosed delimiter, expected )' --write '(replace (form fn f) ('
reject calls 'Invalid selector: (unknown g)' '(unknown g)'
reject calls '--write requires a patch' --write '(form fn)'
matches preview --write "$change"
cmp edited code.dx
invoke 0 $'code.dx:4:26: 1 => "🙂"\n' /dev/null select --compiler "$compiler" --write \
  '(replace (inside (form export/fn h) (atom 1)) "🙂")' code.dx
[[ ! -s err ]] || false
cmp literal code.dx
reject literal 'Expected one selector or patch' '(form fn) (form g)'
matches remaining '(atom g)'

printf '(a(b)c)' >adjacent
cp adjacent code.dx
reject adjacent 'Replacement would merge with adjacent syntax' --write '(replace (form b) x)'
