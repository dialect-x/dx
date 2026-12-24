#!/usr/bin/env bash
# Checks generic constructors, field order, omitted defaults and early returns.
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/depth-fixture.sh"
prepare_depth constructors "$@"
for name in chain links; do
  positions "$name"
  check_depth /dev/null build --module "$name.dx" -o "$name.wasm"
done
{
  binary_module chain
  cat <<'WAST'
(assert_return (invoke "run" (i32.const 0)) (i32.const 4096))
(assert_return (invoke "run" (i32.const 1)) (i32.const 1024))
WAST
  binary_module links
  cat <<'WAST'
(assert_return (invoke "run" (i32.const 0)) (i32.const 4096))
(assert_return (invoke "run" (i32.const 1)) (i32.const -4096))
WAST
} >constructors.wast
wasmtime wast -W gc=y,function-references=y,tail-call=y constructors.wast
