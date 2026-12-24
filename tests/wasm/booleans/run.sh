build_generated
cp tests/wasm/booleans/{operators,projected}.dx "$work/"
for name in bindings explicit; do
  compile_fixture "$name.dx" std/{option,result,equal,hash,order,bool}.dx >"$work/$name.wasm"
done
cmp "$work/bindings.wasm" "$work/explicit.wasm"
compile_fixture projected.dx >"$work/projected.wasm"
compile_fixture operators.dx std/bool.dx >"$work/operators.wasm"
for name in bad-and bad-or bad-not; do
  reject_fixture 'bool/T.*i32/T' "$name.dx" std/bool.dx
done
"${engine[@]}" --preload "test=$work/trace.wasm" --preload host=tests/wasm/booleans/host.wat \
  --preload "operators=$work/operators.wasm" --preload "projected=$work/projected.wasm" \
  --preload probe=tests/wasm/booleans/probe.wat --preload "bindings=$work/bindings.wasm" "$work/check.wasm"
if "${engine[@]}" --invoke lazy "$work/operators.wasm" 0 >"$work/lazy.out" 2>"$work/lazy.err" ||
    ! grep -Fq 'wasm trap: wasm `unreachable` instruction executed' "$work/lazy.err"; then
  cat "$work/lazy.err" >&2
  echo 'Expected false to reach the trap' >&2
  exit 1
fi
