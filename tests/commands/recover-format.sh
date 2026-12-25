#!/usr/bin/env bash
# Checks formatting and behavior after recovering branches, loops and a quoted export.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/binary.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx recovery.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
cp "$repo/tests/fixtures/recover-format.wat" 'branch and loop.wat'
wasm-tools parse 'branch and loop.wat' -o input.wasm
recover() {
  "$repo/dx" recover --compiler "$compiler" "$@"
}

# Compare binary and text inputs for the whole module and for one selected export.
roundtrip() {
  local id=$1
  shift
  recover input.wasm "$@" >|recovered.dx
  grep -A1 -Fx '  (let/* [' recovered.dx | grep -q '^    ('
  "$repo/dx" fmt --compiler "$compiler" --check recovered.dx
  recover 'branch and loop.wat' "$@" >|from-wat.dx 2>|err
  [[ ! -s err ]] || { cat err >&2; exit 1; }
  cmp recovered.dx from-wat.dx
  "$repo/dx" build --compiler "$compiler" --module from-wat.dx -o "$id.wasm"
}

invoke() {
  binary_module "$1"
  echo '(assert_return (invoke "choose" (i32.const 1)) (i32.const 41))'
  echo '(assert_return (invoke "choose" (i32.const 0)) (i32.const 42))'
  if [[ $1 != selected ]]; then
    echo '(assert_return (invoke "pair (let/* [" (i32.const 4)) (i32.const 0) (i32.const 42))'
  fi
}
roundtrip complete
roundtrip selected choose
wasm-tools print selected.wasm >selected.wat
if grep -Fq '(export "pair (let/* ["' selected.wat; then exit 1; fi
{
  invoke input
  invoke complete
  invoke input
  invoke selected
} >checks.wast
wasmtime wast -W gc=y,function-references=y,tail-call=y checks.wast

reject() {
  local status=0
  recover "$@" >|out 2>|err || status=$?
  [[ $status == 1 && ! -s out ]]
}
reject 'branch and loop.wat' choose missing
printf 'unknown export missing\n' | cmp - err
printf '(module\n  (func bogus))' >'broken module.wat'
reject 'broken module.wat'
grep -Eq 'broken module\.wat:2:[0-9]+' err
grep -Fq 'bogus' err
printf '%s' '(module (func (export "dup")) (func (export "dup")))' >'invalid interface.wat'
reject 'invalid interface.wat'
printf 'duplicate Wasm export dup\n' | cmp - err
printf '%s' '(module (export "bad" (func 42)))' >|'invalid interface.wat'
reject 'invalid interface.wat'
printf 'unknown Wasm function index 42\n' | cmp - err

# Reorder trait modifiers only in complete form names.
mkdir format
cat >format/sample.dx <<'DX'
( ; trait/private&object in a comment
  trait/private&object Count :type T :pack pack (current [Self] i32/T))
(fn example [] text/T "(trait/private&object")
(trait/private&objects)
(trait/view&private T :of Read :pack pack)
DX
status=0
"$repo/dx" fmt --compiler "$compiler" --check format/sample.dx >format/out 2>format/err || status=$?
[[ $status == 1 ]]
"$repo/dx" fmt --compiler "$compiler" format/sample.dx
cmp - format/sample.dx <<'DX'
( ; trait/private&object in a comment
  trait/object&private Count :type T :pack pack (current [Self] i32/T))
(fn example [] text/T "(trait/private&object")
(trait/private&objects)
(trait/private&view T :of Read :pack pack)
DX
"$repo/dx" fmt --compiler "$compiler" --check format/sample.dx
