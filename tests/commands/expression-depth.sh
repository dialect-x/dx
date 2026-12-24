#!/usr/bin/env bash
# Checks deep projections, arithmetic, conditionals, shadowing and forwarding.
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/depth-fixture.sh"
prepare_depth expressions "$@"
positions reads
check_depth reads.effects effects reads.dx use
check_depth /dev/null build --module reads.dx -o reads.wasm
{
  binary_module reads
  cat <<'WAST'
(assert_return (invoke "once") (i32.const 1))
(assert_return (invoke "early") (i32.const 42))
WAST
} >reads.wast
wasmtime wast -W gc=y,function-references=y,tail-call=y reads.wast
positions deep
for name in left right bindings; do
  check_depth /dev/null run "$name.dx"
  positions "$name"
done
positions nested
check_depth forwarded.effects effects forwarded.dx run
