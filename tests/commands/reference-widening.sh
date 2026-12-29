#!/usr/bin/env bash
# Invokes a widened function reference in an external project.
set -euCo pipefail
source "$(dirname -- "$0")/project-fixture.sh"
source "$repo/tests/commands/binary.sh"
printf '%s' '(fn value [] i32/T 42)
(global callback funcref (as funcref (ref/func value)))
(table callbacks non-null-funcref 1 :init (as non-null-funcref (ref/func value)))
(export/fn check [] bool/T (ref/is-null (global/get callback)))
(export/fn local [] bool/T (let (f funcref) (ref/func value) (ref/is-null f)))
(export/fn erased [] non-null-funcref (as non-null-funcref (ref/func value)))' >widen.dx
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
