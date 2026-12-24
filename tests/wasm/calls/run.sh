build_generated
cp tests/wasm/calls/{alias,callback,helper}.dx "$work/"
compile_fixture callback.dx helper.dx >"$work/callback.wasm"
compile_fixture alias.dx std/{pair,equal,hash,order,bool}.dx >"$work/alias.wasm"
modules=(--preload "test=$work/trace.wasm" --preload "callback=$work/callback.wasm" --preload "alias=$work/alias.wasm")
for name in local deep chain2 chain9 chain10 chain11; do
  compile_fixture "$name.dx" >"$work/$name.wasm"
  modules+=(--preload "$name=$work/$name.wasm")
done
if (( $(wc -c <"$work/local.wasm") >= 512 || $(wc -c <"$work/deep.wasm") >= 1024 )); then
  echo 'Expected counted loops for repeated calls' >&2
  exit 1
fi
"${engine[@]}" "${modules[@]}" "$work/check.wasm"
