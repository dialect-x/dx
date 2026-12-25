# Keep the grouped and ordinary callbacks distinct in both recursive type orders.
check_order() {
  local order_name=$1 first=$2 second=$3
  local prefix=order-$order_name
  local types="(rec $first $second) (type \$plain (func (result externref)))"
  local mode module token=0

  wasm-tools parse - >"$work/$prefix-original.wasm" <<WAT
(module $types
  (func (export "run") (param (ref \$node)) (result externref)
    local.get 0 struct.get \$node 0 call_ref \$cb)
  (func (export "ordinary") (param (ref \$plain)) (result externref)
    local.get 0 call_ref \$plain)
  (func (export "get") (type \$plain) ref.null extern)
  (func \$direct (export "direct") (type \$cb) ref.null extern)
  (elem declare func \$direct)
  (func (export "make") (result (ref \$node)) ref.func \$direct struct.new \$node))
WAT
  cat >"$work/$prefix-consumer.wat" <<WAT
(module $types
  (import "api" "direct" (func \$direct (type \$cb)))
  (import "api" "make" (func \$make (result (ref \$node))))
  (func (export "read") (result externref) call \$make struct.get \$node 0 call_ref \$cb))
WAT
  recover "$prefix-original" "$prefix-direct" direct
  recover "$prefix-original" "$prefix-make" make
  recover "$prefix-original" "$prefix-full"
  recover "$prefix-original" "$prefix-run" run

  {
    binary_module "$prefix-direct"
    echo '(register "order-direct")'
    binary_module "$prefix-make"
    echo '(register "order-make")'
    cat <<WAST
(module $types
  (import "order-direct" "direct" (func \$direct (type \$cb)))
  (import "order-make" "make" (func \$make (result (ref \$node))))
  (export "direct" (func \$direct))
  (export "make" (func \$make)))
(register "api")
WAST
    cat "$work/$prefix-consumer.wat"
    echo '(assert_return (invoke "read") (ref.null extern))'

    cat <<WAST
(module \$order-host $types
  (global \$value (mut externref) (ref.null extern))
  (func (export "set") (param externref) local.get 0 global.set \$value)
  (func (export "read") (type \$cb) global.get \$value))
(register "env" \$order-host)
WAST
    for mode in full run; do
      for module in "$prefix-original" "$prefix-$mode"; do
        binary_module "$module"
        echo '(register "api")'
        cat <<WAST
(assert_unlinkable
  (module (rec $second $first)
    (import "api" "run" (func (param (ref \$node)) (result externref))))
  "incompatible import type for \`api::run\`")
(module $types
  (import "api" "run" (func \$run (param (ref \$node)) (result externref)))
  (import "env" "read" (func \$read (type \$cb)))
WAST
        if [[ $mode == full ]]; then
          cat <<'WAST'
  (import "api" "ordinary" (func $ordinary (param (ref $plain)) (result externref)))
  (import "api" "get" (func $get (type $plain)))
  (elem declare func $get)
  (func (export "plain") (result externref) ref.func $get call $ordinary)
WAST
        fi
        cat <<'WAST'
  (elem declare func $read)
  (func (export "go") (result externref) ref.func $read struct.new $node call $run))
WAST
        ((token += 1))
        echo "(invoke \$order-host \"set\" (ref.extern $token))"
        echo "(assert_return (invoke \"go\") (ref.extern $token))"
        if [[ $mode == full ]]; then
          echo '(assert_return (invoke "plain") (ref.null extern))'
          cat "$work/$prefix-consumer.wat"
          echo '(assert_return (invoke "read") (ref.null extern))'
          cat <<WAST
(module $types
  (import "api" "get" (func \$get (type \$plain)))
  (import "api" "make" (func \$make (result (ref \$node))))
  (export "direct" (func \$get))
  (export "make" (func \$make)))
(register "api")
(assert_unlinkable
WAST
          cat "$work/$prefix-consumer.wat"
          echo '"incompatible import type for `api::direct`")'
        fi
      done
    done
  } >"$work/$prefix.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/$prefix.wast"
}

order_record='(type $node (struct (field (ref $cb))))'
order_callback='(type $cb (func (result externref)))'
check_order record-first "$order_record" "$order_callback"
check_order callback-first "$order_callback" "$order_record"
