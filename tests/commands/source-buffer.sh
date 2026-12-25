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
echo '(fn answer [] i32/T 41)' >numbers/math.dx
echo '(fn one [] i32/T 1)' >app/helper.dx
file='app/unsaved entry.dx'
module='(import n/math)
(import helper)
(fn value [] i32/T (compile (+ (math/answer) (helper/one))))'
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
[[ ! -s out && ! -e $file ]]
invoke 0 "$module" "${build[@]}" -o first.wasm
[[ ! -s out && ! -e $file ]]
invoke 0 "$command" build --workspace . --stdin-file "$file"
wasmtime out | grep -Fxq 41
[[ ! -e $file ]]
invoke 2 "$module" "${build[@]}" -o "./$file"
ln -s app alias
invoke 2 "$module" "${build[@]}" -o "alias/${file##*/}"
[[ ! -e $file ]]
# Compare saved and unsaved builds, then use a different saved revision.
printf '%s' "$module" >"$file"
"$repo/dx" build --workspace . --module "$file" -o saved.wasm
cmp saved.wasm first.wasm
echo '(fn value [] i32/T 7)' >|"$file"
ln "$file" original
"$repo/dx" build --workspace . --module "$file" -o disk.wasm
invoke 0 "$module" "${build[@]}"
cmp out first.wasm
invoke 0 "$module" "${build[@]}" --format wat
grep -Fq 'i32.const 42' out
echo '(fn answer [] i32/T 30)' >|numbers/math.dx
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
for mode in check build; do
  flags=()
  if [[ $mode == build ]]; then flags=(--module); fi
  invoke 1 "$module" "$mode" --workspace numbers "${flags[@]}" --stdin-file "$file"
  grep -Fxq 'Expected an entry inside the granted workspace' err
  invoke 1 "$module" "$mode" "${flags[@]}" --stdin-file "$file"
  grep -Fq '../numbers/lib.dx: outside the granted directory' err
  invoke 1 "$module" "$mode" --workspace . "${flags[@]}" -
  grep -Fq '<stdin>:1:1: n/math.dx: not found' err
  invoke 1 '' "$mode" --workspace . "${flags[@]}" --stdin-file "$file"
  grep -Fxq '<stdin>: empty source stream' err
  invoke 1 $'\377' "$mode" --workspace . "${flags[@]}" --stdin-file "$file"
  grep -Fxq '<stdin>: invalid UTF-8 at byte 0' err
  invoke 2 "$module" "$mode" "${flags[@]}" --stdin-file
  invoke 2 "$module" "$mode" "${flags[@]}" --stdin-file draft.md
  invoke 2 "$module" "$mode" "${flags[@]}" --stdio --stdin-file "$file"
done
invoke 1 '(fn bad [] i32/T false)' "${check[@]}"
grep -Fq "$PWD/$file:1:18: function result expects i32/T" err
cp err diagnostic
invoke 1 '(fn bad [] i32/T false)' "${build[@]}" -o first.wasm
cmp err diagnostic
cmp first.wasm saved.wasm
echo '(fn answer [] i32/T true)' >|numbers/math.dx
invoke 1 "$module" "${check[@]}"
grep -Fq "$PWD/numbers/math.dx:1:21: function result expects i32/T" err
cp err imported
invoke 1 "$module" "${build[@]}"
cmp imported err
invoke 2 "$module" "${build[@]}" -o original
[[ $file -ef original ]]
echo '(fn value [] i32/T 7)' | cmp - "$file"
cp app/helper.dx loose/helper.dx
invoke 0 '(import helper) (fn value [] i32/T (helper/one))' check --workspace . --stdin-file loose/new.dx
[[ ! -e loose/new.dx ]]
