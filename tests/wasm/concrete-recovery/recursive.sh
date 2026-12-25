# Preserve the enclosing recursive group even for functions with no record parameters.
prepare_recursive() {
  local name method
  for name in base detached slot-provider slot duplicate {open,rich,leading,simple,subtype,extended}{,-client} dispatch outside; do
    wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
  done
  expect_failure outside 'unsupported function signature or mismatched tail call results' identity
  for name in detached duplicate open rich dispatch leading simple subtype extended; do
    recover_source "$name" "$name-all"
  done
  for name in duplicate leading simple subtype extended; do
    recover_source "$name" "$name-one" identity
  done
  for name in duplicate-one duplicate-all; do
    grep -Eq '\(visit \(FnRef (R[0-9]+) \1\)\)' "$work/$name.dx"
    test "$(grep -o '(struct ' "$work/$name.dx" | wc -l)" = 1
  done
  recover_source slot-provider slot-one slot
  for method in dispatch tail; do
    sed "s/\"apply\"/\"$method\"/" "$fixtures/step.wat" | wasm-tools parse - -o "$work/step-$method.wasm"
    recover_source dispatch "only-$method" "$method"
  done
  compile_recovered detached-all slot-one open-all rich-all dispatch-all only-dispatch only-tail \
    {duplicate,leading,simple,subtype,extended}-{one,all}
  for name in detached-all slot-one duplicate-one duplicate-all; do
    recover_source "$name" "$name-again"
  done
  compile_recovered {detached-all,slot-one,duplicate-one,duplicate-all}-again
}

reject_base() {
  echo '(assert_unlinkable'
  binary_module base
  echo '"incompatible import type")'
}

check_recursive() {
  local name method variant expected
  for name in detached detached-all detached-all-again; do
    binary_module "$name"
    cat <<'WAST'
(assert_return (invoke "direct") (i32.const 42))
(assert_return (invoke "equal") (i32.const 42))
(assert_trap (invoke "swapped") "indirect call type mismatch")
(assert_trap (invoke "changed") "indirect call type mismatch")
(assert_trap (invoke "plain") "indirect call type mismatch")
WAST
  done
  for name in slot-provider slot-one slot-one-again; do
    binary_module "$name"
    echo '(register "lib")'
    binary_module slot
    echo '(assert_return (invoke "run") (i32.const 42))'
  done
  for name in duplicate duplicate-{one,all}{,-again}; do
    binary_module "$name"
    echo '(register "lib")'
    binary_module base
    echo '(assert_return (invoke "run") (i32.const 1))'
  done
  for name in open rich leading simple subtype extended; do
    expected=1
    if [[ $name == rich || $name == simple ]]; then expected=42; fi
    for variant in "$name" "$name-all" "$name-one"; do
      if [[ $variant == open-one || $variant == rich-one ]]; then continue; fi
      binary_module "$variant"
      echo '(register "lib")'
      reject_base
      binary_module "$name-client"
      echo "(assert_return (invoke \"run\") (i32.const $expected))"
    done
  done
  for method in dispatch tail; do
    for name in dispatch "only-$method" dispatch-all; do
      binary_module "$name"
      echo '(register "lib")'
      binary_module "step-$method"
      cat <<'WAST'
(assert_return (invoke "run") (i32.const 42))
(assert_trap (invoke "missing") "null function reference")
(assert_return (get "calls") (i32.const 1))
WAST
    done
  done
  binary_module outside
  echo '(register "lib")'
  reject_base
}
