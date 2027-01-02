#!/usr/bin/env bash
# Compares resident matches with written ranges and the standalone span tool.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -P -- "$(dirname -- "$0")/../.."
repo=$PWD
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-select-spans.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
for module in tests/fixtures/span/host tools/span; do
  ./dx build --compiler "$compiler" --module "$module.dx" -o "$work/${module##*/}.wasm"
done
./dx build --compiler "$compiler" tests/fixtures/span/selection.dx -o "$work/client.wasm"
./dx build --compiler "$compiler" tools/select-span.dx -o "$work/select-span.wasm"
cd "$work"
engine=(wasmtime run -W gc=y,function-references=y,tail-call=y)
client=("${engine[@]}" --preload reader=host.wasm --preload span=span.wasm client.wasm)
"${client[@]}" names >names
[[ -s names ]] || false
while IFS= read -r name; do
  "${client[@]}" source "$name" >|code.dx
  "${client[@]}" queries "$name" >|queries
  [[ -s queries ]] || false
  "$repo/dx" select --compiler "$compiler" --stdio code.dx <queries >|replies
  "${client[@]}" check "$name" <replies >|expected
  # Label every response so an empty result cannot absorb a neighboring match.
  while IFS= read -r query; do
    printf '%s\n' "$query"
    cat code.dx | "${engine[@]}" select-span.wasm "$query"
  done <queries >|actual
  diff -u expected actual
done <names

# Check the enclosing results independently of agreement between the two readers.
select_file() {
  local expected=$1 status=0
  shift
  "$repo/dx" select --compiler "$compiler" "$@" code.dx >|out 2>|err || status=$?
  if [[ $status != "$expected" ]]; then cat err >&2; exit 1; fi
  if (( status != 2 )); then [[ ! -s err ]]; fi
  if (( status != 0 )); then [[ ! -s out ]]; fi
}
reject() {
  local diagnostic=$1
  shift
  select_file 2 --json "$@"
  printf '%s\n' "$diagnostic" | diff -u - err
}

"${client[@]}" source calls >|code.dx
select_file 0 --json '(form fn f)'
[[ -s out ]] || false
mv out function-row
for query in '(enclosing (form fn) (atom g))' '(enclosing (form fn f) (child (form g) (atom x)))'; do
  select_file 0 --json "$query"
  cmp function-row out
done
select_file 1 --json '(enclosing (form fn) (atom 🙂))'
select_file 1 --json '(enclosing (form fn) (form fn))'
reject 'Expected form patterns for the enclosing scope' '(enclosing (atom f) (atom g))'
reject 'Expected (enclosing FORM-PATTERN SELECTOR)' '(enclosing (form fn))'

"${client[@]}" source enclosing >original
cp original code.dx
enclosing='(enclosing (form box) (atom hit))'
select_file 0 --json "$enclosing"
"${client[@]}" boxes | diff -u - out
reject 'Overlapping matches in code.dx' --write "(replace $enclosing x)"
cmp original code.dx
select_file 0 --json --write '(replace (enclosing (form box) (child (form box) (atom hit))) (box done))'
"${client[@]}" edits | diff -u - out
printf '%s' '(box done) (box (box done)) hit (box "hit") ; hit' | cmp - code.dx
printf '(box (hit)' >|code.dx
reject 'code.dx:1:1: unclosed delimiter, expected )' "$enclosing"

"${client[@]}" source deep >|code.dx
"${client[@]}" outer >outer
select_file 0 --json '(at 4)'
cmp outer out
select_file 0 --json '(at 4005)'
printf '%s\n' '{"path":"code.dx","line":1,"column":4006,"start":4005,"end":4008,"text":"hit"}' | cmp - out
select_file 0 --spans '(path 4005)'
"${client[@]}" deep-spans | diff -u - out
select_file 0 --json "$enclosing"
cmp outer out
