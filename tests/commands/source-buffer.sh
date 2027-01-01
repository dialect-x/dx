#!/usr/bin/env bash
# Checks unsaved command and module sources in their named library.
set -euCo pipefail
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/binary.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx source buffer.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P "$work"
export DX_CACHE_DIR="$PWD/cache"
mkdir app numbers loose
echo '(library "consumer" (depend n (path "../numbers")))' >app/lib.dx
echo '(library "numbers" (expose math))' >numbers/lib.dx
echo '(export/fn answer [] i32/T 41)' >numbers/math.dx
echo '(export/fn one [] i32/T 1)' >app/helper.dx
file='app/unsaved entry.dx'
module='(import n/math)
(import helper)
(export/fn value [] i32/T (compile (+ (math/answer) (helper/one))))'
command='(import std/cli) (import n/math) (fn main [] unit/T (cli/println (math/answer)))'
check=(check --workspace . --stdin-file "$file")
build=(build --workspace . --module --stdin-file "$file")
invoke() {
  local expected=$1 input=$2 status=0
  shift 2
  printf '%s' "$input" | "$repo/dx" "$@" >|out 2>|err || status=$?
  if [[ $status != "$expected" ]]; then cat err >&2; exit 1; fi
  if (( status )); then [[ ! -s out && -s err ]]; else [[ ! -s err ]]; fi
}
invoke 0 "$module" "${check[@]}"
invoke 0 "$module" check --workspace . --stdin-file "numbers/../$file"
[[ ! -s out && ! -e $file ]] || exit 1
invoke 0 "$module" "${build[@]}" -o first.wasm
[[ ! -s out && ! -e $file ]] || exit 1
invoke 0 "$command" build --workspace . --stdin-file "$file"
wasmtime out | grep -Fxq 41
[[ ! -e $file ]] || exit 1
invoke 2 "$module" "${build[@]}" -o "./$file"
ln -s app alias
invoke 0 "$module" check --workspace . --stdin-file "$PWD/alias/${file##*/}"
invoke 0 "$module" build --workspace . --module --stdin-file "alias/${file##*/}" -o -
cmp first.wasm out
invoke 2 "$module" "${build[@]}" -o "alias/${file##*/}"
[[ ! -e $file ]] || exit 1
# Compare saved and unsaved builds, then use a different saved revision.
printf '%s' "$module" >"$file"
invoke 0 '' build --workspace . --module "$file"
[[ ! -s out ]] || exit 1
mv "${file%.dx}.wasm" saved.wasm
cmp saved.wasm first.wasm
invoke 0 '' build --workspace . --module "$file" -o -
cmp out saved.wasm
[[ ! -e ${file%.dx}.wasm ]] || exit 1
# Check the program through an edited dependency across a library boundary.
against=(check --workspace . --stdin-import numbers/math.dx "$file")
invoke 0 '(export/fn answer [] i32/T 99)' "${against[@]}"
[[ ! -s out ]] || exit 1
invoke 1 '(export/fn answer [] bool/T true)' "${against[@]}"
grep -Fxq "$PWD/$file:3:39: argument 1 of '+' expects i32/T, got bool/T" err
invoke 1 '(export/fn answer [] i32/T bad)' "${against[@]}"
grep -Fxq "$PWD/numbers/math.dx:1:28: unbound name 'bad'" err
invoke 1 '(' check --workspace . --stdin-import numbers/other.dx "$file"
grep -Fq "numbers/other.dx: not an editable import of $file" err
invoke 1 '(' check --workspace . --stdin-import numbers/lib.dx "$file"
grep -Fq 'not an editable import' err
invoke 2 "$module" check --workspace . --stdin-import "numbers/../$file" "$file"
grep -Fq -- '--stdin-file' err
invoke 2 '' check --workspace . --stdin-import numbers/math.dx
invoke 2 '' check --workspace . --stdin-import - "$file"
invoke 2 '' check --workspace . --stdin-import numbers/math.dx -
invoke 2 '' check --workspace . --stdin-import data.json "$file"
# A bad grant or an output alias must leave the proposed input unread.
reject_unread() {
  local expected=$1 message=$2 status=0
  shift 2
  exec 6<numbers/math.dx
  "$repo/dx" "$@" <&6 >|out 2>|err || status=$?
  [[ $status == "$expected" && ! -s out ]] || exit 1
  grep -Fq "$message" err
  cmp - numbers/math.dx <&6
  exec 6<&-
}
for review_mode in check build test; do
  reject_unread 1 'Expected an entry inside the granted workspace' \
    "$review_mode" --workspace numbers --candidate app --stdin-file "$file"
done
reject_unread 2 'new output path' build --workspace . --candidate app --stdin-file "$file" -o numbers/math.dx
ln -s ../app numbers/outside
reject_unread 1 'Expected an entry inside the granted workspace' check --workspace numbers --stdin-file numbers/outside/main.dx
outside='Expected --stdin-import inside the import root'
reject_unread 1 "$outside" check --workspace app --stdin-import numbers/math.dx "$file"
reject_unread 1 "$outside" build --workspace app --module --stdin-import numbers/math.dx "$file"
reject_unread 2 'Invalid output path' build --workspace . --module --stdin-import numbers/math.dx "$file" -o numbers/math.dx
# A different saved import must survive a draft build through a directory alias.
reject_unread 2 'Invalid output path' build --workspace . --module --stdin-import numbers/math.dx "$file" -o alias/helper.dx
echo '(export/fn one [] i32/T 1)' | cmp - app/helper.dx
echo '(export/fn answer [] i32/T 41)' | cmp - numbers/math.dx
printf %s "$module" | cmp - "$file"
# Build the saved module against different revisions without touching the saved graph.
from_import=(build --workspace . --module --stdin-import numbers/math.dx "$file")
replacement='(export/fn answer [] i32/T 99)'
invoke 0 "$replacement" "${from_import[@]}"
mv out revision.wasm
{
  binary_module revision
  echo '(assert_return (invoke "value") (i32.const 100))'
} >revision.wast
wasmtime wast -W gc=y,function-references=y,tail-call=y revision.wast
invoke 0 "$replacement" "${from_import[@]}" --format wat
grep -Fq '(export "value"' out
invoke 0 "$replacement" "${from_import[@]}" -o checked.wasm
[[ ! -s out ]] || exit 1
cmp checked.wasm revision.wasm
invoke 1 '(export/fn answer [] bool/T true)' "${from_import[@]}" -o checked.wasm
grep -Fxq "$PWD/$file:3:39: argument 1 of '+' expects i32/T, got bool/T" err
cmp checked.wasm revision.wasm
invoke 1 '(export/fn answer [] i32/T bad)' "${from_import[@]}"
grep -Fxq "$PWD/numbers/math.dx:1:28: unbound name 'bad'" err
invoke 1 '(' build --workspace . --module --stdin-import numbers/other.dx "$file"
grep -Fq "numbers/other.dx: not an editable import of $file" err
invoke 2 "$replacement" "${from_import[@]}" --source-map -o checked.wasm
invoke 2 "$replacement" "${from_import[@]}" -o "alias/${file##*/}"
ln numbers/math.dx alias-math
invoke 2 "$replacement" "${from_import[@]}" -o alias-math
invoke 2 "$replacement" build --workspace . --module --stdin-import numbers/math.dx
invoke 2 "$replacement" build --workspace . --module --stdin-import numbers/math.dx -
invoke 2 "$replacement" build --workspace . --stdin-import missing.txt "$file"
invoke 0 '' build --workspace . --module "$file" -o -
cmp out saved.wasm
cmp checked.wasm revision.wasm

# A nested command resolves the library from the entry and reads its dependency through the alias.
mkdir app/bin
printf '%s' "$command" >app/bin/main.dx
consumer=(build --workspace . --find-library --stdin-import numbers/math.dx app/bin/main.dx)
invoke 0 "$replacement" "${consumer[@]}"
wasmtime out | grep -Fxq 99
invoke 0 "$command" build --workspace . --find-library --stdin-file app/bin/main.dx
wasmtime out | grep -Fxq 41
printf '%s\n' '(import n/math)' '(export/fn value [] i32/T (math/answer))' >app/bin/api.dx
invoke 0 "$replacement" build --workspace . --find-library --module --stdin-import numbers/math.dx app/bin/api.dx
mv out nested.wasm
{
  binary_module nested
  echo '(assert_return (invoke "value") (i32.const 99))'
} >nested.wast
wasmtime wast -W gc=y,function-references=y,tail-call=y nested.wast
invoke 0 '(export/fn answer [] i32/T (compile (+ 7 8)))' "${consumer[@]}" -o order.wasm
wasmtime order.wasm | grep -Fxq 15
invoke 2 "$replacement" build --workspace . --find-library app/bin/main.dx
invoke 2 "$replacement" build --workspace . --find-library --stdio app/bin/main.dx
invoke 2 "$replacement" build --workspace . --find-library -
echo '(export/fn answer [] i32/T 41)' | cmp - numbers/math.dx
printf %s "$command" | cmp - app/bin/main.dx
printf %s "$module" | cmp - "$file"
# The entry can import a module that has not yet been saved.
mv numbers/math.dx previous
invoke 0 '(export/fn answer [] i32/T 41)' "${against[@]}"
[[ ! -e numbers/math.dx && ! -s out ]] || exit 1
invoke 2 "$replacement" "${from_import[@]}" -o "numbers/../numbers/math.dx"
invoke 0 "$replacement" "${from_import[@]}"
cmp out revision.wasm
[[ ! -e numbers/math.dx ]] || exit 1
mv previous numbers/math.dx
"$repo/dx" check --workspace . "$file"
echo '(export/fn value [] i32/T 7)' >|"$file"
ln "$file" original
# All queries must resolve the same unsaved revision while the saved file keeps its original links.
query=(--workspace . --stdin-file "$file")
draft='(import n/math)
(fn select-draft [(x i32/T)] i32/T (+ x (math/answer)))'
invoke 2 $'\377' type "${query[@]}" 0 5
grep -q '^Usage: dx type ' err
invoke 0 "$draft" type "${query[@]}" 2 5
grep -Fxq '(-> i32/T i32/T)' out
invoke 0 "$draft" definition "${query[@]}" --select '(atom math/answer)'
grep -Fq "$PWD/numbers/math.dx:1:12" out
invoke 0 "$draft" references "${query[@]}" --select '(inside (form +) (atom x))'
grep -Fq "$PWD/$file:2:20" out
invoke 0 "$draft" rename "${query[@]}" 2 20 next
printf '%s' '(import n/math)
(fn select-draft [(next i32/T)] i32/T (+ next (math/answer)))' | cmp - out
invoke 0 "$draft" calls --workspace . --bindings --stdin-file "$file"
grep -Fq '(bind 0 "x"' out
grep -Fq 'numbers/math.dx' out
invoke 0 "$draft" bindings "${query[@]}"
grep -Fq '(bind 0 "x"' out
invoke 0 "$draft" bindings --workspace . --origins --stdin-file "$file"
grep -Fq '(bindings 2 ' out
grep -Eq '\(bind 0 "x" [0-9]+ [0-9]+ parameter\)' out
invoke 0 "$draft" effects "${query[@]}" select-draft
grep -Fxq '(effects)' out
"$repo/dx" build --workspace . --module "$file" -o disk.wasm
invoke 0 "$module" "${build[@]}"
cmp out first.wasm
invoke 0 "$module" "${build[@]}" --format wat
grep -Fq 'i32.const 42' out
echo '(export/fn answer [] i32/T 30)' >|numbers/math.dx
invoke 0 "$module" "${build[@]}" -o changed.wasm
"$repo/dx" build --workspace . --module "$file" -o after.wasm
cmp disk.wasm after.wasm
{
  for pair in first:42 changed:31 disk:7; do
    binary_module "${pair%:*}"
    echo "(assert_return (invoke \"value\") (i32.const ${pair#*:}))"
  done
} >check.wast
wasmtime wast -W gc=y,function-references=y check.wast
reject_source() {
  local mode=$1
  shift
  invoke 1 "$module" "$mode" --workspace numbers "$@" --stdin-file "$file"
  grep -Fxq 'Expected an entry inside the granted workspace' err
  invoke 1 "$module" "$mode" "$@" --stdin-file "$file"
  grep -Fq '../numbers/lib.dx: outside the granted directory' err
  invoke 1 "$module" "$mode" --workspace . "$@" -
  grep -Fq '<stdin>:1:1: n/math.dx: not found' err
  invoke 1 '' "$mode" --workspace . "$@" --stdin-file "$file"
  grep -Fxq '<stdin>: empty source stream' err
  invoke 1 $'\377' "$mode" --workspace . "$@" --stdin-file "$file"
  grep -Fxq '<stdin>: invalid UTF-8 at byte 0' err
  invoke 2 "$module" "$mode" "$@" --stdin-file
  invoke 2 "$module" "$mode" "$@" --stdin-file draft.md
  invoke 2 "$module" "$mode" "$@" --stdio --stdin-file "$file"
}
reject_source check
reject_source build --module
reject_source bindings
invoke 1 '(fn bad [] i32/T false)' "${check[@]}"
grep -Fq "$PWD/$file:1:18: function result expects i32/T" err
cp err diagnostic
invoke 1 '(fn bad [] i32/T false)' type --workspace . --stdin-file "$file" 1 5
cmp err diagnostic
invoke 1 '(fn bad [] i32/T false)' "${build[@]}" -o first.wasm
cmp err diagnostic
cmp first.wasm saved.wasm
echo '(export/fn answer [] i32/T true)' >|numbers/math.dx
invoke 1 "$module" "${check[@]}"
grep -Fq "$PWD/numbers/math.dx:1:28: function result expects i32/T" err
cp err imported
invoke 1 "$module" calls --workspace . --bindings --stdin-file "$file"
cmp imported err
invoke 1 "$module" "${build[@]}"
cmp imported err
invoke 2 "$module" "${build[@]}" -o original
[[ $file -ef original ]] || exit 1
echo '(export/fn value [] i32/T 7)' | cmp - "$file"
cp app/helper.dx loose/helper.dx
invoke 0 '(import helper) (fn value [] i32/T (helper/one))' check --workspace . --stdin-file loose/new.dx
[[ ! -e loose/new.dx ]] || exit 1
