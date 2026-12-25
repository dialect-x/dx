prepare_globals() {
  local definitions name body index
  definitions='(func $child (type $child) i32.const 42 ref.i31)
    (func $base (type $base) ref.null any)
    (elem declare func $base $child)'
  assemble globals <<WAT
  $definitions
  (global \$saved (export "saved") (ref \$base) (ref.func \$child))
  (global \$seed (ref \$child) (ref.func \$child))
  (global (export "erased") funcref (ref.func \$child))
  (global \$slot (export "slot") (mut (ref null \$base)) (global.get \$seed))
  (func (export "run") (result anyref) ref.null eq global.get \$saved call_ref \$base)
  (func (export "call") (result anyref) ref.null eq global.get \$slot return_call_ref \$base)
  (func (export "clear") ref.null \$child global.set \$slot)
WAT
  assemble globals-client <<'WAT'
  (import "api" "saved" (global $saved (ref $base)))
  (import "api" "slot" (global $slot (mut (ref null $base))))
  (func (export "invoke") (result anyref) ref.null eq global.get $saved call_ref $base)
  (func (export "set") (param (ref $child)) local.get 0 global.set $slot)
  (func (export "reset") global.get $saved global.set $slot)
WAT
  assemble globals-narrow <<'WAT'
  (import "api" "saved" (global (ref $child)))
WAT
  assemble alternate <<'WAT'
  (func (export "other") (type $child) i32.const 17 ref.i31)
WAT
  recover_source globals globals-all
  recover_source globals-client globals-client-all
  for name in run saved slot; do recover_source globals "globals-$name" "$name"; done
  pending+=(globals-all globals-client-all globals-run globals-saved globals-slot)

  for name in store call direct null copy; do
    index=0
    case $name in
      store) body='(global $slot (mut (ref $child)) (ref.func $child))
        (func (export "run") ref.func $base global.set $slot)' ;;
      call) body='(global $saved (ref $base) (ref.func $child))
        (func (export "run") (result anyref) ref.null eq global.get $saved call_ref $child)' ;;
      direct) body='(global (export "bad") (ref $child) (ref.func $base))' ;;
      null) body='(global (export "bad") (ref null $child) (ref.null $base))' ;;
      copy)
        body='(global (ref $base) (ref.func $child)) (global (export "bad") (ref $child) (global.get 0))'
        index=1 ;;
    esac
    assemble "invalid-$name" <<<"$definitions $body"
    if wasm-tools validate "$work/invalid-$name.wasm" 2>"$work/invalid-$name.validation"; then exit 1; fi
    grep -q 'type mismatch' "$work/invalid-$name.validation"
    case $name in
      store) expect_failure invalid-store 'unsupported operand type at instruction 1' run ;;
      call) expect_failure invalid-call 'unsupported operand type at instruction 2' run ;;
      *)
        expect_failure "invalid-$name" "unsupported global type at index $index" bad
        expect_failure "invalid-$name" "unsupported global type at index $index" ;;
    esac
  done

  "${engine[@]}" "$work/check.wasm" chain | wasm-tools parse -o "$work/chain.wasm"
  recover_source chain chain-last last
  recover_source chain chain-all
  pending+=(chain-last chain-all)
}

check_globals() {
  local provider client name slot
  binary_module alternate
  echo '(register "alternate")'
  for provider in globals globals-all globals-again; do
    for client in globals-client globals-client-all; do
      binary_module "$provider"
      echo '(register "api")'
      echo '(assert_unlinkable'
      binary_module globals-narrow
      echo '"incompatible import type")'
      binary_module "$client"
      echo '(register "consumer")'
      echo "(module $types"
      cat "$fixtures/global.wast"
    done
  done

  binary_module globals-run
  cat <<'WAST'
(register "api")
(module
  (import "api" "run" (func $run (result anyref)))
  (func (export "run") (result i32) call $run ref.cast (ref i31) i31.get_s))
(assert_return (invoke "run") (i32.const 42))
WAST
  for name in saved slot; do
    slot='(ref $base)'
    if [[ $name == slot ]]; then slot='(mut (ref null $base))'; fi
    binary_module "globals-$name"
    cat <<WAST
(register "api")
(module $types
  (import "api" "$name" (global \$g $slot))
  (func (export "read") (result i32) ref.null eq global.get \$g call_ref \$base ref.cast (ref i31) i31.get_s))
(assert_return (invoke "read") (i32.const 42))
WAST
  done
  for provider in chain-last chain-all; do
    binary_module "$provider"
    cat <<'WAST'
(register "api")
(module
  (type $t (func (result i32)))
  (import "api" "last" (global $last (ref $t)))
  (func (export "read") (result i32) global.get $last call_ref $t))
(assert_return (invoke "read") (i32.const 42))
WAST
  done
}
