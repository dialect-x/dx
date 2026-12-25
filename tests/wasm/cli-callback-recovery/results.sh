# Compare calls with zero and two results while tracking the provider's mutable count.
assert_count() {
  local name=$1 count=$2
  printf '(assert_return (invoke "%s")' "$name"
  if [[ $variant == pair ]]; then printf ' (i32.const %s) (i64.const 9007199254740993)' "$count"; fi
  printf ')\n(assert_return (invoke $api "count") (i32.const %s))\n' "$count"
}
for variant in empty pair; do
  results= values=
  if [[ $variant == pair ]]; then
    results='(result i32 i64)'
    values='global.get $count i64.const 9007199254740993'
  fi
  types='(rec (type $cb (func (param i32) '"$results"'))
    (type $box (struct (field (ref $cb)))))'
  provider=$variant-provider
  consumer=$variant-consumer
  printf '%s\n' '(module '"$types"'
    (global $count (mut i32) i32.const 0)
    (func $step (export "step") (type $cb)
      global.get $count local.get 0 i32.add global.set $count
      '"$values"')
    (elem declare func $step)
    (func (export "make") (result (ref $box)) ref.func $step struct.new $box)
    (func (export "count") (result i32) global.get $count)
    (func (export "other") (result i32) i32.const 1))' |
    wasm-tools parse - -o "$work/$provider.wasm"
  printf '%s\n' '(module '"$types"'
    (import "api" "step" (func $step (type $cb)))
    (export "again" (func $step))
    (table 1 (ref $cb) ref.func $step)
    (table $erased 1 funcref)
    (elem (table $erased) (i32.const 0) func $step)
    (func (export "erased") '"$results"' i32.const 19 i32.const 0 call_indirect $erased (type $cb))
    (func (export "tail") '"$results"' i32.const 2 i32.const 0 return_call_indirect (type $cb))
    (elem declare func $step)
    (func (export "run") '"$results"'
      i32.const 21 ref.func $step struct.new $box struct.get $box 0 call_ref $cb))' |
    wasm-tools parse - -o "$work/$consumer.wasm"
  recover "$consumer" "$consumer-full"
  for module in "$consumer" "$consumer-full"; do
    inspect identity "$module.wasm" step
    {
      binary_module "$provider" '$api'
      echo '(register "api")'
      binary_module "$module"
      assert_count run 21
      assert_count tail 23
      assert_count erased 42
    } >>"$work/check.wast"
  done
  recover "$provider" "$provider-full"
  recover "$provider" "$provider-selected" step make count
  for module in "$provider" "$provider-full" "$provider" "$provider-selected"; do
    {
      binary_module "$module" '$api'
      echo '(register "api")'
      printf '%s\n' '(module '"$types"'
        (import "api" "step" (func $step (type $cb)))
        (import "api" "make" (func $make (result (ref $box))))
        (func (export "direct") '"$results"' i32.const 17 call $step)
        (func (export "indirect") '"$results"' i32.const 25 call $make struct.get $box 0 call_ref $cb))'
      assert_count direct 17
      assert_count indirect 42
    } >>"$work/check.wast"
  done
done
