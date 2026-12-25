group_types='(rec (type $left (func (result i32))) (type $right (func (result i32))))
  (type $plain (func (result i32)))'

prepare_groups() {
  local name extra left sibling count
  for name in group repeated; do
    extra=''
    left='$left'
    if [[ $name == repeated ]]; then
      extra='(rec (type $a (func (result i32))) (type $b (func (result i32))))'
      left='$a'
    fi
    wasm-tools parse -o "$work/$name.wasm" <<WAT
(module $group_types $extra
  (func (export "left") (type $left) i32.const 10)
  (func (export "right") (type \$right) i32.const 12)
  (func (export "plain") (type \$plain) i32.const 20))
WAT
    recover_source "$name" "$name-all"
    test "$(grep -c '^(wasm/rec ' "$work/$name-all.dx")" = 1
  done
  for name in left right plain; do
    recover_source group "$name" "$name"
    count=2
    if [[ $name == plain ]]; then count=0; fi
    test "$(grep -c '^(fn/type ' "$work/$name.dx")" = "$count"
  done

  # Selecting the first member still requires validating its unused siblings.
  for name in nullable result record; do
    count=3
    case $name in
      nullable) sibling='(sub (func (param (ref null 2))))' ;;
      result) sibling='(func (result (ref 2)))' ;;
      record) sibling='(struct)'; count=2 ;;
    esac
    wasm-tools parse -o "$work/unused-$name.wasm" <<WAT
(module (rec (type \$first (func)) (type (func)) (type $sibling))
  (func (export "first") (type \$first)))
WAT
    wasm-tools validate "$work/unused-$name.wasm"
    recover_source "unused-$name" "first-$name" first
    test "$(grep -c '^(fn/type ' "$work/first-$name.dx")" = "$count"
  done

  wasm-tools parse -o "$work/consumer.wasm" <<WAT
(module $group_types
  (import "api" "left" (func \$a (type \$left)))
  (import "api" "right" (func \$b (type \$right)))
  (import "api" "plain" (func \$c (type \$plain)))
  (table 2 funcref)
  (elem (i32.const 0) func \$a \$b)
  (func (export "sum") (result i32)
    i32.const 0 call_indirect (type \$left)
    i32.const 1 call_indirect (type \$right) i32.add call \$c i32.add)
  (func (export "wrong") (result i32) i32.const 0 call_indirect (type \$right))
  (func (export "invoke") (param (ref \$right)) (result i32) local.get 0 return_call_ref \$right))
WAT
  recover_source consumer consumer-all
  recover_source consumer consumer-sum sum
  group_builds=(left right plain group-all repeated-all first-nullable first-result first-record consumer-all consumer-sum)
}

check_groups() {
  local provider name client left right
  for name in nullable result record; do
    binary_module "first-$name"
    echo '(assert_return (invoke "first"))'
  done
  for provider in group group-all selected repeated-all; do
    if [[ $provider != selected ]]; then binary_module "$provider"; fi
    for name in left right plain; do
      if [[ $provider == selected ]]; then binary_module "$name"; fi
      echo "(register \"$name\")"
    done
    for left in left right plain; do
      right=right
      if [[ $left == right ]]; then right=left; fi
      cat <<WAST
(module $group_types
  (import "left" "left" (func \$left (type \$left)))
  (import "right" "right" (func \$right (type \$right)))
  (import "plain" "plain" (func \$plain (type \$plain)))
  (export "left" (func \$$left))
  (export "right" (func \$$right))
  (export "plain" (func \$plain)))
(register "api")
WAST
      for client in consumer consumer-all consumer-sum; do
        if [[ $left != left ]]; then
          echo '(assert_unlinkable'
          binary_module "$client"
          echo '"incompatible import type")'
          continue
        fi
        binary_module "$client"
        echo '(assert_return (invoke "sum") (i32.const 42))'
        if [[ $client == consumer-sum ]]; then continue; fi
        cat <<WAST
(assert_trap (invoke "wrong") "indirect call type mismatch")
(register "consumer")
(assert_unlinkable
  (module $group_types
    (import "consumer" "invoke" (func (param (ref \$left)) (result i32))))
  "incompatible import type")
(module $group_types
  (import "consumer" "invoke" (func \$invoke (param (ref \$right)) (result i32)))
  (import "api" "left" (func \$a (type \$left)))
  (import "api" "right" (func \$b (type \$right)))
  (elem declare func \$a \$b)
  (func \$pass (param funcref) (result i32)
    local.get 0 ref.cast (ref \$right) call \$invoke)
  (func (export "valid") (result i32) ref.func \$b call \$pass)
  (func (export "invalid") (result i32) ref.func \$a call \$pass))
(assert_return (invoke "valid") (i32.const 12))
(assert_trap (invoke "invalid") "cast failure")
WAST
      done
    done
  done
}
