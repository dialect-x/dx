# Compares effect annotations and traces host calls in external callback fixtures.
source "$repo/tests/commands/binary.sh"

build_callback() {
  printf stream | "$repo/dx" build --compiler "$compiler" --module "$1.dx" -o "$1.wasm" 2>&1 | cmp - /dev/null
}

check_erasure() {
  local name=$1
  sed 's/ :effects \[[^]]*\]//g' "$name.dx" >"plain-$name.dx"
  if cmp -s "$name.dx" "plain-$name.dx"; then
    echo "No callback annotations erased in $name.dx" >&2
    return 1
  fi
  build_callback "$name"
  build_callback "plain-$name"
  cmp "$name.wasm" "plain-$name.wasm"
}

reject_callback() {
  local name=$1 position=$2 status=0
  local args=(check --compiler "$compiler" "$name.dx")
  if [[ $3 == module ]]; then
    args=(build --compiler "$compiler" --module "$name.dx" -o "$name.wasm")
  fi
  "$repo/dx" "${args[@]}" </dev/null >"$name.out" 2>"$name.err" || status=$?
  [[ $status == 1 && ! -s $name.out ]] || exit 1
  printf '%s:%s: %s\n' "$PWD/$name.dx" "$position" "$4" | cmp - "$name.err"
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
