fixtures=tests/wasm/link/bridge
cp -R "$fixtures"/{app,data,*.dx} "$work/"
build_driver link/bridge/generate
"${engine[@]}" --dir "$work::." "$work/generate.wasm"
compile_fixture exports.dx app/bridge.dx data/types.dx std/*.dx >"$work/exports.wasm"
for name in arithmetic indices choice consumer wrong forward direct indirect check; do
  compile_fixture "$name.dx" >"$work/$name.wasm"
done

# Linking requires all four names and the count excludes accidental extra exports.
wasm-tools print "$work/exports.wasm" >"$work/exports.wat"
[[ $(grep -c '^  (export ' "$work/exports.wat") == 4 ]] || exit 1
wasm-tools print "$work/indices.wasm" >"$work/indices.wat"
[[ $(grep -c '^  (import ' "$work/indices.wat") == 130 ]] || exit 1
grep -Fq '(export "again" (func 128))' "$work/indices.wat"
# Check actual function indices as well as invoking each returned callback.
grep -Fq '(import "p" "inc" (func (;128;)' "$work/indices.wat"
grep -Fq '(import "p" "dec" (func (;129;)' "$work/indices.wat"
grep -E '^[[:space:]]+ref\.func ' "$work/indices.wat" | awk '{print $2}' >"$work/references"
printf '128\n129\n' | cmp - "$work/references"

{
  cat "$fixtures/host.wast"
  binary_module exports
  echo '(register "exports")'
  cat "$work/environment.wast"
  binary_module arithmetic
  echo '(register "p")'
  binary_module indices
  echo '(register "indices")'
  binary_module check
  echo '(assert_return (invoke "bridge") (i32.const 1))'
  echo '(assert_return (invoke "indices") (i32.const 1))'

  binary_module choice
  echo '(register "p")'
  binary_module consumer
  for call in direct indirect; do
    echo "(assert_return (invoke \"$call\" (i32.const -1)) (i32.const 21))"
    echo "(assert_return (invoke \"$call\" (i32.const 0)) (i32.const 40))"
  done
  echo '(assert_unlinkable'
  binary_module wrong
  echo '"incompatible import type")'

  binary_module forward
  echo '(register "p")'
  binary_module direct
  echo '(assert_return (invoke "run" (i32.const 38)) (i32.const 38))'
  cat "$fixtures/forward.wast"
  binary_module indirect
  echo '(assert_return (invoke "run" (i32.const 42)) (i32.const 42))'
} >"$work/bridge.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/bridge.wast"
