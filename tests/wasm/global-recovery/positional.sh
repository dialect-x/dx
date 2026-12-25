# The same field name can require different types at consecutive import positions.
wasm-tools parse - -o "$work/duplicate.wasm" <<'WAT'
(module
  (import "env" "shared" (func (result i32)))
  (import "env" "shared" (func (param i64) (result i64))))
WAT
wasm-tools parse - -o "$work/mixed.wasm" <<'WAT'
(module
  (import "env" "slot" (global $seed i32))
  (import "env" "slot" (func $observe (param i32)))
  (import "env" "slot" (global $unused (mut i64)))
  (import "env" "done" (func $done))
  (func $init (call $observe (global.get $seed)) (call $done))
  (start $init))
WAT
for name in duplicate mixed; do
  recover_module "$name" "$name-rebuilt"
  check_exports "$name"
done

# WAST links by name, so change just the final byte of each repeated field in an execution copy.
for suffix in '' -rebuilt; do
  duplicate=duplicate$suffix
  mixed=mixed$suffix
  inspect "$duplicate" --imports env shared shared
  inspect "$mixed" --imports env slot slot slot done
  inspect "$duplicate" --position 2 >"$work/$duplicate-bound.wasm"
  inspect "$mixed" --position 3 >"$work/$mixed-bound.wasm"
  {
    echo '(module) (register "env") (assert_unlinkable'
    binary_module "$duplicate"
    echo '"unknown import")'
    echo '(module (func (export "shared") (result i32) i32.const 7)) (register "env") (assert_unlinkable'
    binary_module "$duplicate"
    echo '"incompatible import type")'
    for slot in '' '(global (export "slo2") i64 (i64.const 7))' '(global (export "slo2") (mut i32) (i32.const 7))'; do
      expected='incompatible import type'
      if [[ -z $slot ]]; then expected='unknown import'; fi
      cat <<WAST
(module
  (global (export "slo0") i32 (i32.const 42))
  (func (export "slo1") (param i32) unreachable)
  $slot
  (func (export "done") unreachable))
(register "env")
(assert_unlinkable
WAST
      binary_module "$mixed-bound"
      echo "\"$expected\")"
    done
    cat "$fixtures/positional.wat"
    echo '(register "env")'
    binary_module "$duplicate-bound"
    binary_module "$mixed-bound"
    echo '(assert_return (get $provider "state") (i32.const 43))'
  } >"$work/$mixed.wast"
  wasmtime wast "$work/$mixed.wast"
done

# With the native SDK, also link both binaries without changing their field names.
sdk=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
if [[ -f $sdk/include/wasmtime.h ]]; then
  if [[ -f $sdk/lib/libwasmtime.so || -f $sdk/lib/libwasmtime.dylib ]]; then
    libs=("-L$sdk/lib" "-Wl,-rpath,$sdk/lib" -lwasmtime)
  else
    libs=("$sdk/lib/libwasmtime.a" -ldl -lm -lpthread)
  fi
  "${CC:-cc}" -std=c11 -Wall -Wextra -I"$sdk/include" "$fixtures/positional.c" "${libs[@]}" -o "$work/positional"
  wasm-tools parse "$fixtures/positional.wat" -o "$work/provider.wasm"
  for suffix in '' -rebuilt; do
    "$work/positional" "$work/provider.wasm" "$work/duplicate$suffix.wasm" "$work/mixed$suffix.wasm"
  done
fi
