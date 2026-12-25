# Exercise both storage widths through the original consumer and one live mutable array.
packed_array_roundtrip() {
  local bits=$1 fixture=$work/packed-$1
  local name=packed-$bits modulus=$((1 << bits)) copied
  local types='
    (type $base (sub (array (mut i'"$bits"'))))
    (type $child (sub final $base (array (mut i'"$bits"'))))
    (type $frozen (sub (array i'"$bits"')))'
  if [[ $bits == 8 ]]; then copied=255; else copied=0xff80; fi
  printf '%s' '(module '"$types"'
    (data $seed "x\fe\ff\80\ff")
    (func (export "make") (param i32) (result (ref $child))
      local.get 0 i32.const 0 array.new_fixed $child 2)
    (func (export "read") (param (ref $base) i32) (result i32)
      local.get 0 local.get 1 array.get_u $base)
    (func (export "signed") (param (ref $child)) (result i32)
      local.get 0 i32.const 0 array.get_s $child)
    (func (export "write") (param (ref $base) i32)
      local.get 0 i32.const 0 local.get 1 array.set $base)
    (func (export "fill") (param (ref $child) i32)
      local.get 0 i32.const 0 local.get 1 i32.const 2 array.fill $child)
    (func (export "copy") (param (ref $base))
      local.get 0 i32.const 0 i32.const 1 i32.const 2 array.new_data $frozen $seed
      i32.const 0 i32.const 2 array.copy $base $frozen)
    (func (export "reset") (param (ref $child))
      local.get 0 i32.const 0 i32.const 1 i32.const 1 array.init_data $child $seed)
    (func (export "empty") (result i32) i32.const 0 array.new_default $frozen array.len))' |
    wasm-tools parse - -o "$fixture.wasm"
  printf '%s' '(module '"$types"'
    (import "api" "make" (func $make (param i32) (result (ref $child))))
    (func (export "first") (param i32) (result i32)
      local.get 0 call $make i32.const 0 array.get_u $base))' |
    wasm-tools parse - -o "$fixture-consumer.wasm"
  recover_module "$name" "$name-rebuilt"
  wasm-tools validate "$fixture.wasm"
  local module
  for module in "$name" "$name-rebuilt"; do
    {
      binary_module "$module" '$api'
      echo '(register "api" $api)'
      binary_module "$name-consumer" '$consumer'
      # Retain the same GC reference across the actions in the script.
      printf '%s\n' '(module $state '"$types"'
        (import "api" "make" (func $make (param i32) (result (ref $child))))
        (import "api" "read" (func $read (param (ref $base) i32) (result i32)))
        (import "api" "signed" (func $signed (param (ref $child)) (result i32)))
        (import "api" "write" (func $write (param (ref $base) i32)))
        (import "api" "fill" (func $fill (param (ref $child) i32)))
        (import "api" "copy" (func $copy (param (ref $base))))
        (import "api" "reset" (func $reset (param (ref $child))))
        (global $value (mut (ref null $child)) ref.null $child)
        (func $value (result (ref $child)) global.get $value ref.as_non_null)
        (func (export "make") (param i32) local.get 0 call $make global.set $value)
        (func (export "read") (param i32) (result i32) call $value local.get 0 call $read)
        (func (export "signed") (result i32) call $value call $signed)
        (func (export "write") (param i32) call $value local.get 0 call $write)
        (func (export "fill") (param i32) call $value local.get 0 call $fill)
        (func (export "copy") call $value call $copy)
        (func (export "reset") call $value call $reset))'
      cat <<WAST
(assert_return (invoke \$consumer "first" (i32.const $((modulus + 7)))) (i32.const 7))
(assert_return (invoke \$state "make" (i32.const $((modulus - 1)))))
(assert_return (invoke \$state "signed") (i32.const -1))
(assert_return (invoke \$state "write" (i32.const $((modulus + modulus / 2)))))
(assert_return (invoke \$state "signed") (i32.const $((-modulus / 2))))
(assert_return (invoke \$state "fill" (i32.const -3)))
(assert_return (invoke \$state "read" (i32.const 1)) (i32.const $((modulus - 3))))
(assert_return (invoke \$state "reset"))
(assert_return (invoke \$state "signed") (i32.const -2))
(assert_return (invoke \$state "copy"))
(assert_return (invoke \$state "read" (i32.const 1)) (i32.const $copied))
(assert_return (invoke \$api "empty") (i32.const 0))
(assert_trap (invoke \$state "read" (i32.const 2)) "out of bounds array access")
WAST
    } >"$work/$module.wast"
    wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/$module.wast"
  done
}

# Require invalid element storage and mutability to fail validation and recovery.
packed_array_reject() {
  local name=packed-invalid-$1 base=$2 child=$3
  printf '%s' '(module
    (type $base (sub (array '"$base"')))
    (type $child (sub final $base (array '"$child"')))
    (func (export "up") (param (ref $child)) (result (ref $base)) local.get 0))' |
    wasm-tools parse - -o "$work/$name.wasm"
  reject_recovery "$name" up
}

packed_array_roundtrip 8
packed_array_roundtrip 16
packed_array_reject i8-i16 i8 i16
packed_array_reject i16-i32 i16 i32
packed_array_reject eqref-anyref eqref anyref
packed_array_reject mutable '(mut anyref)' '(mut eqref)'
packed_array_reject mutability anyref '(mut anyref)'
