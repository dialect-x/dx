build_generated
cp tests/wasm/loops/control.dx "$work/"
compile_fixture control.dx std/{pair,equal,hash,order,bool}.dx >"$work/control.wasm"
for name in patterns explicit; do
  compile_fixture "$name.dx" std/*.dx >"$work/$name.wasm"
done
cmp "$work/patterns.wasm" "$work/explicit.wasm"
reject_fixture "'break' outside a loop" bad0.dx
reject_fixture 'unknown loop label :missing' bad1.dx
reject_fixture 'expected a loop label' bad2.dx
reject_fixture 'unknown loop label :out' bad3.dx
reject_fixture 'unknown loop label :out' bad4.dx
reject_fixture 'unknown loop label :done' bad5.dx
reject_fixture 'unknown block label :out' bad6.dx
reject_fixture 'i32/T.*bool/T' bad7.dx
"${engine[@]}" --preload "test=$work/trace.wasm" --preload host=tests/wasm/loops/host.wat \
  --preload "control=$work/control.wasm" --preload "patterns=$work/patterns.wasm" "$work/check.wasm"
