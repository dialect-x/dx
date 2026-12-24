# Compares effect annotations and traces host calls in external callback fixtures.
source "$repo/tests/commands/binary.sh"

check_erasure() {
  local name=$1 variant
  sed 's/ :effects \[[^]]*\]//g' "$name.dx" >"plain-$name.dx"
  for variant in "$name" "plain-$name"; do
    printf stream | "$repo/dx" build --compiler "$compiler" --module "$variant.dx" -o "$variant.wasm" 2>&1 | cmp - /dev/null
  done
  cmp "$name.wasm" "plain-$name.wasm"
}

# Each call appends a digit for tick (1), read (2) or fetch (3).
callback_events() {
  cat <<WAST
(module \$events
  (global \$trace (mut i32) (i32.const 0))
  (func \$mark (param \$digit i32)
    ;; A third event in any one invocation is always an error.
    (if (i32.ge_u (global.get \$trace) (i32.const 10)) (then unreachable))
    (global.set \$trace (i32.add (i32.mul (global.get \$trace) (i32.const 10)) (local.get \$digit))))
  (func (export "tick") (result i32) (call \$mark (i32.const 1)) i32.const 11)
  (func (export "read") (result i32) (call \$mark (i32.const 2)) i32.const $1)
  (func (export "fetch") (result i32 i32) (call \$mark (i32.const 3)) i32.const 21 i32.const 4)
  (func (export "take") (result i32)
    global.get \$trace
    (global.set \$trace (i32.const 0))))
(register "env" \$events)
WAST
}
