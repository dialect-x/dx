# Exchange immutable packed arrays and their mutable copies in both directions.
immutable_packed_roundtrip() {
  local bits=$1 namespace=$2 name=immutable-packed-$1
  local modulus=$((1 << bits)) second_signed second_unsigned op
  if [[ $bits == 8 ]]; then
    second_signed=-1
    second_unsigned=255
  else
    second_signed=-32768
    second_unsigned=32768
  fi
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module
    (type \$fixed (array i$bits))
    (type \$out (array (mut i$bits)))
    (data \$seed "\00\ff\ff\00\80")
    (func (export "seed") (result (ref \$fixed))
      i32.const 1 i32.const 2 array.new_data \$fixed \$seed)
    (func (export "literal") (result (ref \$fixed))
      i32.const 65537 i32.const -2 array.new_fixed \$fixed 2)
    (func (export "repeat") (result (ref \$fixed))
      i32.const -2 i32.const 2 array.new \$fixed)
    (func (export "zeros") (result (ref \$fixed))
      i32.const 2 array.new_default \$fixed)
    (func (export "read") (param (ref \$fixed) i32) (result i32 i32)
      local.get 0 local.get 1 array.get_s \$fixed
      local.get 0 local.get 1 array.get_u \$fixed)
    (func (export "copy") (param (ref \$fixed)) (result (ref \$out))
      (local \$xs (ref \$out))
      local.get 0 array.len array.new_default \$out local.tee \$xs
      i32.const 0 local.get 0 i32.const 0 i32.const 2 array.copy \$out \$fixed
      local.get \$xs)
    (func (export "first") (param (ref \$out)) (result i32)
      local.get 0 i32.const 0 array.get_u \$out))
WAT
  recover_module "$name" "$name-rebuilt"
  for op in T literal from-data repeat get get-signed length; do
    grep -Eq "$namespace/$op([[:space:])]|$)" "$work/$name-rebuilt.dx"
  done

  local make use
  {
    binary_module "$name" '$original'
    binary_module "$name-rebuilt" '$rebuilt'
    for make in '$original' '$rebuilt'; do
      if [[ $make == '$original' ]]; then use='$rebuilt'; else use='$original'; fi
      cat <<WAST
(register "make" $make)
(register "use" $use)
(module
  (type \$fixed (array i$bits))
  (type \$out (array (mut i$bits)))
  (import "make" "seed" (func \$seed (result (ref \$fixed))))
  (import "make" "literal" (func \$literal (result (ref \$fixed))))
  (import "make" "repeat" (func \$repeat (result (ref \$fixed))))
  (import "make" "zeros" (func \$zeros (result (ref \$fixed))))
  (import "make" "first" (func \$first (param (ref \$out)) (result i32)))
  (import "make" "read" (func \$make-read (param (ref \$fixed) i32) (result i32 i32)))
  (import "use" "read" (func \$read (param (ref \$fixed) i32) (result i32 i32)))
  (import "use" "copy" (func \$copy (param (ref \$fixed)) (result (ref \$out))))
  (import "use" "first" (func \$use-first (param (ref \$out)) (result i32)))
  (global \$input (mut (ref null \$fixed)) ref.null \$fixed)
  (global \$output (mut (ref null \$out)) ref.null \$out)
  (func \$start call \$seed global.set \$input)
  (start \$start)
  (func \$input-value (result (ref \$fixed)) global.get \$input ref.as_non_null)
  (func \$output-value (result (ref \$out)) global.get \$output ref.as_non_null)
  (func (export "seed") (param i32) (result i32 i32)
    call \$input-value local.get 0 call \$read)
  (func (export "literal") (result i32 i32) call \$literal i32.const 0 call \$read)
  (func (export "repeat") (result i32 i32) call \$repeat i32.const 1 call \$read)
  (func (export "zeros") (result i32 i32) call \$zeros i32.const 0 call \$read)
  (func (export "copy-first") (result i32)
    call \$input-value call \$copy global.set \$output
    call \$output-value call \$first)
  (func (export "read-mutable") (result i32 i32)
    call \$output-value ref.cast (ref \$fixed) i32.const 0 call \$make-read)
  (func (export "first-immutable") (result i32)
    call \$input-value ref.cast (ref \$out) call \$use-first))
(assert_return (invoke "seed" (i32.const 0)) (i32.const -1) (i32.const $((modulus - 1))))
(assert_return (invoke "seed" (i32.const 1)) (i32.const $second_signed) (i32.const $second_unsigned))
(assert_return (invoke "literal") (i32.const 1) (i32.const 1))
(assert_return (invoke "repeat") (i32.const -2) (i32.const $((modulus - 2))))
(assert_return (invoke "zeros") (i32.const 0) (i32.const 0))
(assert_return (invoke "copy-first") (i32.const $((modulus - 1))))
(assert_trap (invoke "read-mutable") "cast failure")
(assert_trap (invoke "first-immutable") "cast failure")
(assert_unlinkable
  (module
    (type \$out (array (mut i$bits)))
    (import "make" "read" (func (param (ref \$out) i32) (result i32 i32))))
  "incompatible import type")
(assert_unlinkable
  (module
    (type \$fixed (array i$bits))
    (import "use" "first" (func (param (ref \$fixed)) (result i32))))
  "incompatible import type")
WAST
    done
  } >"$work/$name.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/$name.wast"
}

immutable_packed_roundtrip 8 immutable-byte-array
immutable_packed_roundtrip 16 immutable-u16-array
