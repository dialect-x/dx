source "$work/recovery.sh"
for name in provider foreign mark pair cast; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
done
recover_source mark mark-all
recover_source pair pair-all
recover_source mark mark-test test
recover_source pair pair-read read
recover_source cast cast-all
cp "$fixtures"/{api,direct}.dx "$work/"
compile_recovered mark-all pair-all mark-test pair-read api direct cast-all
recover_source mark-all mark-again
recover_source direct direct-all
compile_recovered mark-again direct-all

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
    echo '(assert_return (invoke "test") (i32.const 1))'
    for entry in direct stored; do
      calls=$((calls + 1))
      echo "(assert_return (invoke \"$entry\"))"
      echo "(assert_return (get \$host \"calls\") (i32.const $calls))"
    done
    cat <<'WAST'
(register "entry")
(module
  (import "entry" "seed" (global $seed funcref))
  (func (export "missing") (result i32) global.get $seed ref.is_null))
(assert_return (invoke "missing") (i32.const 0))
WAST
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

for name in cast direct cast-all direct-all; do
  {
    cat "$fixtures/cast-host.wast"
    binary_module "$name" '$subject'
    cat "$fixtures/cast.wast"
    case $name in
      direct*) echo '(assert_return (invoke $subject "require") (i32.const 0))' ;;
      *) echo '(assert_return (invoke $subject "require"))' ;;
    esac
    echo '(assert_return (get $source "calls") (i32.const 8))'
    echo '(assert_return (get $source "marks") (i32.const 1))'
  } >"$work/$name.wast"
done
wasmtime wast "$work"/{cast,direct,cast-all,direct-all}.wast
