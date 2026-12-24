#!/usr/bin/env bash
# Traces callback construction, selection and invocation in an external project.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/binary.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx external script XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
printf '%s' '(import/fn mark "env" "mark" [i32/T] i32/T)
(fn/private left [] i32/T (mark 4))
(fn/private right [] i32/T (mark 5))
(fn eager [(flag bool/T)] i32/T :effects [mark]
  (apply (select (do (mark 1) left) (do (mark 2) right) (do (mark 3) flag))))
(fn lazy [(flag bool/T)] i32/T :effects [mark]
  (apply (if (do (mark 3) flag) (do (mark 1) left) (do (mark 2) right))))
(fn discard [(flag bool/T)] i32/T :effects [mark]
  (do (select (do (mark 1) left) (do (mark 2) right) (do (mark 3) flag)) 0))' >eager.dx
printf stream | "$repo/dx" build --compiler "$compiler" --module eager.dx -o eager.wasm 2>&1 | cmp - /dev/null

{
  cat <<'WAST'
(module $events
  (global $trace (mut i32) (i32.const 0))
  ;; Each call appends one nonzero digit and a fifth call traps.
  (func (export "mark") (param $n i32) (result i32)
    (if (i32.gt_u (i32.sub (local.get $n) (i32.const 1)) (i32.const 4)) (then unreachable))
    (if (i32.ge_u (global.get $trace) (i32.const 1000)) (then unreachable))
    (global.set $trace (i32.add (i32.mul (global.get $trace) (i32.const 10)) (local.get $n)))
    local.get $n)
  (func (export "take") (result i32)
    global.get $trace
    (global.set $trace (i32.const 0))))
(register "env" $events)
WAST
  binary_module eager
  cat <<'WAST'
(assert_return (invoke "eager" (i32.const 0)) (i32.const 5))
(assert_return (invoke $events "take") (i32.const 1235))
(assert_return (invoke "lazy" (i32.const 0)) (i32.const 5))
(assert_return (invoke $events "take") (i32.const 325))
(assert_return (invoke "discard" (i32.const 0)) (i32.const 0))
(assert_return (invoke $events "take") (i32.const 123))
(assert_return (invoke "eager" (i32.const 1)) (i32.const 4))
(assert_return (invoke $events "take") (i32.const 1234))
(assert_return (invoke "lazy" (i32.const 1)) (i32.const 4))
(assert_return (invoke $events "take") (i32.const 314))
(assert_return (invoke "discard" (i32.const 1)) (i32.const 0))
(assert_return (invoke $events "take") (i32.const 123))
WAST
} >choices.wast
wasmtime wast -W gc=y,function-references=y,tail-call=y choices.wast
