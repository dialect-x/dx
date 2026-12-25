#!/usr/bin/env bash
# Keeps a selector process alive across each sequence of source or data edits.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -P -- "$(dirname -- "$0")/../.."
DX_COMPILER=$compiler ./dx test tools/selector-cache.test.dx
work=$(mktemp -d "${TMPDIR:-/tmp}/dx selector.XXXXXXXX")
source tests/commands/query-fixture.sh
./dx build --compiler "$compiler" tests/fixtures/select-session.dx -o "$work/expect.wasm"
cd "$work"
wasmtime run -W gc=y,function-references=y,tail-call=y --dir . expect.wasm
cp mixed code.dx
start_session "$query_dx" select --compiler "$compiler" --stdio code.dx
ask matches atoms '(atom x)'
ask matches at '(at 3)'
check preview select --compiler "$compiler" --json '(replace (atom x) longer)' code.dx
cmp mixed code.dx
cp before code.dx
ask matches split '(atom λ)'
cp after code.dx
ask matches both '(form)'
cp bad code.dx
ask_exact invalid '(atom absent)'
cp short code.dx
ask matches one '(form)'
cp after code.dx
ask matches both '(form)'
stop_session

cp first-json value.json
start_session "$query_dx" select --compiler "$compiler" --stdio value.json
ask matches first-number '(form number)'
ask matches first-field '(form field)'
cp second-json value.json
ask matches second-number '(form number)'
cp broken-json value.json
ask_exact json-syntax '(atom missing)'
alternatives='(any (form bool) (form nil))'
reject 2 'value.json: invalid JSON at UTF-16 offset 6' select --compiler "$compiler" "$alternatives" value.json
cp deep-json value.json
reject 2 'value.json: tree too deep' select --compiler "$compiler" "$alternatives" value.json
ask_exact json-depth "$alternatives"
cp valid-json value.json
ask matches boolean "$alternatives"
ask matches boolean '(form bool)'
stop_session

cp guide handbook.md
start_session "$query_dx" select --compiler "$compiler" --stdio handbook.md
fence='(inside (form heading "Read this 🍋") (form fence "dx"))'
ask matches original-fence "$fence"
ask matches empty '(form trap)'
for flag in --write --source --check; do
  reject 2 'Markdown views are read-only' select --compiler "$compiler" "$flag" '(remove (form fence))' handbook.md
  cmp guide handbook.md
done
cp edited handbook.md
ask matches edited-fence "$fence"
cp sibling handbook.md
ask matches empty "$fence"
cp guide handbook.md
ask matches original-fence "$fence"
stop_session

cp table values.csv
start_session "$query_dx" select --compiler "$compiler" --stdio values.csv
column='(column (where (rows csv) id "0012") name)'
ask matches cell "$column"
ask matches row '(form row "0012")'
reject 2 'CSV views are read-only' select --compiler "$compiler" --write '(remove (form row))' values.csv
cmp table values.csv
cp malformed values.csv
ask_exact syntax '(atom missing)'
cp single values.csv
ask matches recovered '(form row "0021")'
ask_exact missing "$column"
cp reordered values.csv
ask matches changed "$column"
stop_session
