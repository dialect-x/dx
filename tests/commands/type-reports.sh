#!/usr/bin/env bash
# Checks S-expression reports through pipes and persistent checkers.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -P -- "$(dirname -- "$0")/../.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx reports.XXXXXXXX")
source tests/commands/query-fixture.sh
pair=$PWD/std/pair.dx
./dx build --compiler "$compiler" tests/fixtures/type-reports.dx -o "$work/expect.wasm"
cd "$work"
export DX_COMPILER=$compiler
wasmtime run -W gc=y,function-references=y,tail-call=y --dir . expect.wasm "$work" "$pair" <"$pair"
entry=$work/sample.dx
names='(name (form fn))'
make='(atom p/make)'
check entries type --sexp sample.dx --select "$names"
start_checker
ask forms entries-json type --sexp --select "$names"
ask forms absent type --sexp --select '(atom absent)'
cat sample.dx | check entries type --sexp - --select "$names"
cp actual selected
cat selected | check unpack select --forms '(child (clause :result bool/T) (text))' -
invoke 0 type --sexp sample.dx --select '(atom absent)'
[[ ! -s actual ]] || false
reject 2 --sexp type --sexp sample.dx --offsets 1
reject 1 'returns atoms' type --sexp sample.dx --select '(form fn)'
cat unsaved | check unsaved-forms type --sexp --with-definition - --select '(any (atom fn) (atom value))'
cat unsaved | check offsets type --with-definition - --offsets 7 10
cat unsaved | check stdin-definition definition - 2 5
cat unsaved | check refs references - --select '(atom value)'
check definitions definition sample.dx --select "$make"
check imported type --sexp --with-definition sample.dx --select "$make"
ask forms imported-json type --sexp --with-definition --select "$make"
ask forms imported-json type --with-definition --sexp --select "$make"
cat records | check report type --sexp - --select "$names"
check inputs type --with-definition --sexp sample.dx --select '(atom input)'
check_replies sample
check pair definition sample.dx 4 13
stop_session

# A missing type is a successful null reply but a failed command.
for column in 0 -1 1.2 2147483648; do
  reject 2 Usage type sample.dx 1 "$column"
  cp error "usage-$column"
done
invoke 0 type -h
cp actual help
check help type --help
awk 'NR > 1 && !/^    / { done=1 } !done' help >usage
for diagnostic in usage-*; do diff -u usage "$diagnostic"; done
start_checker
ask type missing type 1 2
ask type missing type 3 17
ask type missing type 8 1
reject 1 'sample.dx:3:17: no type at this position' type sample.dx 3 17
stop_session
