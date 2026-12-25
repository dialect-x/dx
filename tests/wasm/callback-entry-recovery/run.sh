source "$work/recovery.sh"
for name in provider foreign mark pair; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
done
recover_source mark mark-all
recover_source pair pair-all
recover_source mark mark-test test
recover_source pair pair-read read
cp "$fixtures/api.dx" "$work/"
compile_recovered mark-all pair-all mark-test pair-read api
recover_module mark-all mark-again

build_checker
"${engine[@]}" --dir "$work::." "$work/check.wasm"

{
  cat <<'WAST'
(module $host
  (global $calls (export "calls") (mut i32) (i32.const 0))
  (func (export "tick")
    global.get $calls i32.const 1 i32.add global.set $calls))
(register "host")
WAST
  binary_module provider '$provider'
  echo '(register "host" $provider)'
  calls=0
  for name in mark mark-all mark-again; do
    binary_module "$name"
    echo '(assert_return (get "seed") (ref.func))'
    echo '(assert_return (invoke "test") (i32.const 1))'
    for entry in direct stored; do
      calls=$((calls + 1))
      echo "(assert_return (invoke \"$entry\"))"
      echo "(assert_return (get \$host \"calls\") (i32.const $calls))"
    done
  done
  binary_module mark-test
  echo '(assert_return (invoke "test") (i32.const 1))'
  binary_module foreign
  echo '(register "host")'
  for name in pair pair-all pair-read; do
    binary_module "$name"
    echo '(assert_return (invoke "read") (i32.const 7) (i64.const 42))'
  done
  echo '(register "host" $provider)'
  binary_module api
  cat "$fixtures/calls.wast"
} >"$work/check.wast"
wasmtime wast "$work/check.wast"
