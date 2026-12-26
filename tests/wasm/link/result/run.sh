cp tests/wasm/link/result/*.dx "$work/"
for name in entry provider receiver reversed alias check; do
  compile_fixture "$name.dx" std/*.dx >"$work/$name.wasm"
done

# Function references cannot be compared with ref.eq, so verify their exact indices too.
for name in entry receiver alias; do
  wasm-tools print "$work/$name.wasm" >"$work/$name.wat"
done
notify=$(sed -nE 's/^  \(export "notify" \(func ([0-9]+)\)\)$/\1/p' "$work/entry.wat")
[[ -n $notify ]] || exit 1
grep -Fq "2 funcref ref.func $notify)" "$work/entry.wat"
grep -Fq "funcref (ref.func $notify))" "$work/entry.wat"
grep -Eq "^  \(global .* funcref ref.func $notify\)$" "$work/entry.wat"
grep -Fxq "    ref.func $notify" "$work/entry.wat"
grep -Fq '(export "again" (func 0))' "$work/receiver.wat"
[[ $(grep -Fxc '    ref.func 0' "$work/receiver.wat") == 2 ]] || exit 1
sed -nE 's/^  \(import "h" "([^"]+)".*/\1/p' "$work/alias.wat" >"$work/imports"
printf '%s\n' seed put result sample split | cmp - "$work/imports"
for name in split alias; do
  grep -Fq "(export \"$name\" (func 2))" "$work/alias.wat"
done

{
  cat tests/wasm/link/result/host.wast
  binary_module entry
  echo '(register "entry")'
  binary_module provider
  echo '(register "p")'
  binary_module receiver
  echo '(register "receiver")'
  binary_module alias '$alias'
  echo '(register "alias")'
  binary_module check
  echo '(assert_return (invoke "entries") (i32.const 1))'
  echo '(assert_return (invoke "results") (i32.const 1))'
  echo '(assert_return (invoke "forward") (i32.const 42))'
  echo '(assert_return (get $host "seen") (i32.const 42))'
  echo '(assert_return (get $host "calls") (i32.const 1))'
  echo '(assert_return (invoke $alias "sample" (f32.const 2)) (f64.const 2.25))'
  echo '(assert_return (invoke $alias "alias" (i64.const 41)) (i64.const 42) (i32.const 41))'
  echo '(assert_unlinkable'
  binary_module reversed
  echo '"incompatible import type")'
} >"$work/result.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/result.wast"
