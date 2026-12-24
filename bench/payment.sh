#!/usr/bin/env bash
# Links the measurement driver to a freshly compiled payment module for each threshold.
set -euCo pipefail
if (( $# )); then echo 'Usage: bench/payment.sh' >&2; exit 2; fi
unset DX_BASELINE
entry=payment.dx
operation=build
flags=(--module)
source "$(dirname -- "$0")/compare-session.sh"
dir="$work/payments"
mkdir "$dir"
cp bench/{payment,payment-rule}.dx "$dir/"
mkfifo "$dir"/{replies,input}
./dx build bench/payment-call.dx -o "$work/call.wasm"
sample_worker() {
  wasmtime run -C cache=n -W gc=y,function-references=y,tail-call=y,exceptions=y \
    --dir "$dir::." --preload "payment=$dir/session.wasm" "$work/call.wasm" "$1"
}
./dx run --allow-clock --write-dir "$dir" --allow-run "$PWD/dx" \
  --env PATH --env TMPDIR --env DX_COMPILER --env DX_CACHE_DIR \
  bench/payment-build.dx "$PWD/dx" "$dir" <"$dir/replies" | relay >"$dir/replies"
cat "$dir/report"
