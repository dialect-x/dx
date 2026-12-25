assemble tag-sibling
"${validate_recovery[@]}" "$work/tag-sibling.wasm"
expect_failure tag-sibling 'unsupported Wasm tag at index 0'

# Global initializers must match both reference nullability and the layout of the callback argument.
bad_global() {
  local name=$1 index=$2 declaration=$3
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module
  (type \$point (struct (field i32)))
  (type \$step (func (param (ref \$point)) (result i32)))
  (type \$k (cont \$step))
  (type \$other (struct (field i64)))
  (type \$otherStep (func (param (ref \$other)) (result i32)))
  (type \$otherK (cont \$otherStep))
  $declaration)
WAT
  reject_recovery "$name"
  printf 'unsupported global type at index %s\n' "$index" | cmp - "$work/$name.err"
  expect_failure "$name" "unsupported global type at index $index" bad
}
bad_global nonnull 0 '(global (export "bad") (ref $k) (ref.null $k))'
bad_global other-type 0 '(global (export "bad") (ref null $k) (ref.null $otherK))'
bad_global other-global 1 '(global (ref null $otherK) (ref.null $otherK)) (global (export "bad") (ref null $k) (global.get 0))'

# Check both positions independently, keeping the outer arity unchanged.
bad_callback() {
  local name=$1 shape=$2
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module
  (type \$fn (func (param i32) (result i32)))
  (type \$k (cont \$fn))
  (type \$cb (func (param (ref null \$k)) (result (ref null \$k))))
  (type \$wide (func (param i64) (result i32)))
  (type \$wideK (cont \$wide))
  (type \$actual (func $shape))
  (func (export "bad") (param (ref \$actual) (ref null \$k)) (result (ref null \$k))
    local.get 1 local.get 0 call_ref \$cb))
WAT
  reject_recovery "$name"
  grep -Fq 'type mismatch' "$work/$name.validation"
  printf '%s\n' 'unsupported operand type at instruction 2' | cmp - "$work/$name.err"
}
bad_callback wide-input '(param (ref null $wideK)) (result (ref null $k))'
bad_callback wide-result '(param (ref null $k)) (result (ref null $wideK))'
bad_callback nonnull-input '(param (ref $k)) (result (ref null $k))'
bad_callback nonnull-result '(param (ref null $k)) (result (ref $k))'
