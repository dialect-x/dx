visitor_slot() {
  case $1 in
    required) echo '(ref $step)' ;;
    optional) echo '(ref null $step)' ;;
    wide) echo '(ref $wide)' ;;
  esac
}

visitor_group() {
  local slot
  slot=$(visitor_slot "$1")
  echo "(rec
    (type \$node_$1 (struct (field (ref \$visit_$1))))
    (type \$visit_$1 (func (param (ref \$node_$1) $slot) (result $slot))))"
}

prepare_visitors() {
  local step name slot
  step='(type $step (func (param i32) (result i32)))'
  visitor_types="$step (type \$wide (func (param i64) (result i32)))
    $(visitor_group required) $(visitor_group optional) $(visitor_group wide)"
  {
    echo "(module $visitor_types"
    for name in required optional wide; do
      cat <<WAT
  (func (export "keep_$name") (type \$visit_$name) local.get 1)
  (func (export "dispatch_$name") (type \$visit_$name)
    local.get 0 local.get 1 local.get 0 struct.get \$node_$name 0 return_call_ref \$visit_$name)
WAT
    done
    echo ')'
  } | wasm-tools parse -o "$work/visitor.wasm"
  recover_source visitor visitor-all
  for name in required optional; do
    slot=$(visitor_slot "$name")
    wasm-tools parse -o "$work/visit-$name.wasm" <<WAT
(module $step $(visitor_group "$name")
  (import "lib" "keep" (func \$keep (type \$visit_$name)))
  (import "lib" "dispatch" (func \$dispatch (type \$visit_$name)))
  (elem declare func \$keep)
  (func (export "inc") (type \$step) local.get 0 i32.const 1 i32.add)
  (func (export "run") (param $slot) (result $slot)
    ref.func \$keep struct.new \$node_$name local.get 0 call \$dispatch))
WAT
    recover_source visitor "keep-$name" "keep_$name"
  done
}

check_visitors() {
  local name slot provider other from
  for name in required optional; do
    slot=$(visitor_slot "$name")
    binary_module "keep-$name"
    echo '(register "selected")'
    for provider in visitor visitor-all visitor-again; do
      binary_module "$provider"
      echo '(register "provider")'
      for other in required optional wide; do
        from=provider
        if [[ $name == "$other" ]]; then from=selected; fi
        cat <<WAST
(module $visitor_types
  (import "$from" "keep_$other" (func \$keep (type \$visit_$other)))
  (import "provider" "dispatch_$name" (func \$dispatch (type \$visit_$name)))
  (export "keep" (func \$keep))
  (export "dispatch" (func \$dispatch)))
(register "lib")
WAST
        if [[ $name != "$other" ]]; then
          echo '(assert_unlinkable'
          binary_module "visit-$name"
          echo '"incompatible import type")'
          continue
        fi
        binary_module "visit-$name"
        cat <<WAST
(register "client")
(module $visitor_types
  (import "client" "inc" (func \$inc (type \$step)))
  (import "client" "run" (func \$run (param $slot) (result $slot)))
  (elem declare func \$inc \$dec)
  (func \$dec (type \$step) local.get 0 i32.const 1 i32.sub)
  (func (export "inc") (result i32) i32.const 41 ref.func \$inc call \$run call_ref \$step)
  (func (export "dec") (result i32) i32.const 41 ref.func \$dec call \$run call_ref \$step))
(assert_return (invoke "inc") (i32.const 42))
(assert_return (invoke "dec") (i32.const 40))
WAST
        if [[ $name == required ]]; then
          echo '(assert_unlinkable'
        fi
        cat <<WAST
(module
  (type \$step (func (param i32) (result i32)))
  (import "client" "run" (func \$run (param (ref null \$step)) (result $slot)))
  (func (export "null") (result i32) ref.null \$step call \$run ref.is_null))
WAST
        if [[ $name == required ]]; then
          echo '"incompatible import type")'
        else
          echo '(assert_return (invoke "null") (i32.const 1))'
        fi
      done
    done
  done
}
