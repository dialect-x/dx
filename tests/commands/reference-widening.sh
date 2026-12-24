#!/usr/bin/env bash
# Invokes a widened function reference in an external project.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/binary.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx external script XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
printf '%s' '(fn/private value [] i32/T 42)
(global callback funcref (as funcref (ref/func value)))
(table callbacks non-null-funcref 1 :init (as non-null-funcref (ref/func value)))
(fn check [] bool/T (ref/is-null (global/get callback)))
(fn local [] bool/T (let (f funcref) (ref/func value) (ref/is-null f)))
(fn erased [] non-null-funcref (as non-null-funcref (ref/func value)))' >widen.dx
printf stream | "$repo/dx" build --compiler "$compiler" --module widen.dx -o widen.wasm 2>&1 | cmp - /dev/null

{
  binary_module widen
  cat <<'WAST'
(register "widen")
(assert_return (invoke "check") (i32.const 0))
(assert_return (invoke "local") (i32.const 0))
;; The caller has to recover the signature before invoking the erased reference.
(module
  (type $answer (func (result i32)))
  (import "widen" "erased" (func $erased (result (ref func))))
  (func (export "invoke") (result i32)
    (call_ref $answer (ref.cast (ref $answer) (call $erased)))))
(assert_return (invoke "invoke") (i32.const 42))
WAST
} >widen.wast
wasmtime wast -W gc=y,function-references=y,tail-call=y widen.wast
