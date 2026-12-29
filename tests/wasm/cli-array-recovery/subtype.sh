# Exercise covariant immutable and invariant mutable array elements across module boundaries.
subtype_references() {
  local layout=$1 base=$2 child=$3
  local types signature='(param (ref $child)) (result (ref $base))'
  local update= update_import= update_check= update_result= expected_update= module
  types="(type \$base (sub (array $base)))
    (type \$child (sub final \$base (array $child)))"
  if [[ $layout == mutable ]]; then
    update='(func (export "update") (param (ref $base))
      local.get 0 i32.const 0 i32.const 42 ref.i31 array.set $base)'
    update_import='(import "api" "update" (func $update (param (ref $base))))'
    update_check='local.get $value call $update
      local.get $value call $first ref.cast (ref i31) i31.get_s'
    update_result=' i32'
    expected_update=' (i32.const 42)'
  fi
  wasm-tools parse - -o "$work/subtype-$layout.wasm" <<WAT
(module $types
  (func (export "up") $signature local.get 0)
  (func (export "allocate") (param i32) (result (ref \$child)) local.get 0 array.new_default \$child)
  (func (export "empty") (result (ref \$child)) array.new_fixed \$child 0)
  (func (export "size") (param (ref \$base)) (result i32) local.get 0 array.len)
  (func (export "first") (param (ref \$child)) (result anyref) local.get 0 i32.const 0 array.get \$child)
  $update)
WAT
  wasm-tools parse - -o "$work/subtype-$layout-provider.wasm" <<WAT
(module $types
  (import "api" "up" (func \$up $signature))
  (import "api" "allocate" (func \$allocate (param i32) (result (ref \$child))))
  (func (export "allocatedSize") (result i32) i32.const 5 call \$allocate call \$up array.len)
  (type \$other (array $child))
  (func (export "make") (result (ref \$child)) i32.const 3 array.new_default \$child)
  (func (export "other") (result (ref \$other)) i32.const 3 array.new_default \$other)
  (func (export "length") (param (ref \$child)) (result i32) local.get 0 call \$up array.len))
WAT
  recover_module "subtype-$layout" "subtype-$layout-rebuilt"
  local source=$work/subtype-$layout-rebuilt.dx
  count_forms "subtype-$layout-rebuilt" '\(export/array/type[[:space:]]' 2 -E
  grep -Eq ':wasm/open\b' "$source"
  grep -Eq ':wasm/parent\b' "$source"
  wasm-tools validate "$work/subtype-$layout.wasm"

  # Link the exact parent result type and compare the returned child with the caller's reference.
  for module in "subtype-$layout" "subtype-$layout-rebuilt"; do
    binary_module "$module" '$api'
    echo '(register "api" $api)'
    binary_module "subtype-$layout-provider" '$provider'
    echo '(register "provider" $provider)'
    cat <<WAST
(module $types
  (type \$other (array $child))
  (import "api" "up" (func \$up $signature))
  (import "api" "allocate" (func \$allocate (param i32) (result (ref \$child))))
  (import "api" "empty" (func \$empty (result (ref \$child))))
  (import "api" "size" (func \$size (param (ref \$base)) (result i32)))
  (import "api" "first" (func \$first (param (ref \$child)) (result anyref)))
  $update_import
  (import "provider" "make" (func \$make (result (ref \$child))))
  (import "provider" "other" (func \$other (result (ref \$other))))
  (import "provider" "length" (func \$length (param (ref \$child)) (result i32)))
  (func (export "empty-length") (result i32)
    call \$empty call \$length)
  (func (export "allocated-first-null") (result i32)
    i32.const 1 call \$allocate call \$first ref.is_null)
  (func (export "child") (result i32 i32 i32 i32$update_result) (local \$value (ref \$child))
    call \$make local.tee \$value call \$up local.get \$value ref.eq
    local.get \$value call \$length
    local.get \$value call \$size
    local.get \$value call \$first ref.is_null
    $update_check)
  (func (export "reject-other")
    call \$other ref.cast (ref \$child) call \$up drop))
(assert_return (invoke \$provider "allocatedSize") (i32.const 5))
(assert_return (invoke "empty-length") (i32.const 0))
(assert_return (invoke "allocated-first-null") (i32.const 1))
(assert_trap (invoke \$api "allocate" (i32.const -1)) "allocation size too large")
(assert_return (invoke "child") (i32.const 1) (i32.const 3) (i32.const 3) (i32.const 1)$expected_update)
(assert_trap (invoke "reject-other") "cast failure")
(assert_unlinkable
  (module $types
    (type \$other (array $child))
    (import "api" "up" (func (param (ref \$other)) (result (ref \$base)))))
  "incompatible import type")
WAST
  done >"$work/subtype-$layout.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/subtype-$layout.wast"
}

subtype_references immutable anyref eqref
subtype_references mutable '(mut anyref)' '(mut anyref)'

# Trace initializer order through the stored values and the final counter.
subtype_initializers() {
  local module
  wasm-tools parse - -o "$work/subtype-initializers.wasm" <<'WAT'
(module
  (type $base (sub (array i32)))
  (type $child (sub final $base (array i32)))
  (global $count (mut i32) (i32.const 0))
  (func $next (result i32)
    global.get $count i32.const 1 i32.add global.set $count global.get $count)
  (func (export "fixed") (result (ref $child))
    call $next call $next call $next array.new_fixed $child 3)
  (func (export "repeat") (result (ref $child))
    call $next call $next array.new $child)
  (func (export "count") (result i32) global.get $count)
  (func (export "size") (param (ref $base)) (result i32) local.get 0 array.len)
  (func (export "read") (param (ref $child) i32) (result i32)
    local.get 0 local.get 1 array.get $child))
WAT
  recover_module subtype-initializers subtype-initializers-rebuilt
  wasm-tools validate "$work/subtype-initializers.wasm"
  for module in subtype-initializers subtype-initializers-rebuilt; do
    binary_module "$module" '$api'
    cat <<'WAST'
(register "api" $api)
(module
  (type $base (sub (array i32)))
  (type $child (sub final $base (array i32)))
  (import "api" "fixed" (func $fixed (result (ref $child))))
  (import "api" "repeat" (func $repeat (result (ref $child))))
  (import "api" "size" (func $size (param (ref $base)) (result i32)))
  (import "api" "read" (func $read (param (ref $child) i32) (result i32)))
  (func $first-three (param $value (ref $child)) (result i32 i32 i32 i32)
    local.get $value call $size
    local.get $value i32.const 0 call $read
    local.get $value i32.const 1 call $read
    local.get $value i32.const 2 call $read)
  (func (export "fixed-values") (result i32 i32 i32 i32)
    call $fixed call $first-three)
  (func (export "repeated-values") (result i32 i32 i32 i32 i32 i32) (local $value (ref $child))
    call $repeat local.tee $value call $first-three
    local.get $value i32.const 3 call $read
    local.get $value i32.const 4 call $read))
(assert_return (invoke "fixed-values") (i32.const 3) (i32.const 1) (i32.const 2) (i32.const 3))
(assert_return (invoke "repeated-values")
  (i32.const 5) (i32.const 4) (i32.const 4) (i32.const 4) (i32.const 4) (i32.const 4))
(assert_return (invoke $api "count") (i32.const 5))
WAST
  done >"$work/subtype-initializers.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/subtype-initializers.wast"
}

subtype_initializers

# Reuse one child through failed and successful resets and both traps after discarding its segment.
subtype_segments() {
  local segment_kind=$1 slot=$2 segment=$3 offset=$4 first_offset=$5 segment_trap=$6
  local types module read_value=
  types="(type \$base (sub (array (mut $slot))))
    (type \$child (sub final \$base (array (mut $slot))))"
  if [[ $segment_kind == elem ]]; then read_value='ref.cast (ref i31) i31.get_s'; fi
  wasm-tools parse - -o "$work/subtype-$segment_kind.wasm" <<WAT
(module $types
  $segment
  (func (export "make") (param i32) (result (ref \$child))
    local.get 0 i32.const 1 array.new_${segment_kind} \$child \$seed)
  (func (export "reset") (param (ref \$base) i32 i32)
    local.get 0 local.get 1 local.get 2 i32.const 1 array.init_${segment_kind} \$base \$seed)
  (func (export "discard") $segment_kind.drop \$seed))
WAT
  wasm-tools parse - -o "$work/subtype-$segment_kind-consumer.wasm" <<WAT
(module $types
  (import "api" "make" (func \$make (param i32) (result (ref \$child))))
  (import "api" "reset" (func \$reset (param (ref \$base) i32 i32)))
  (func (export "read") (param (ref \$base)) (result $slot)
    local.get 0 i32.const 0 array.get \$base))
WAT
  recover_module "subtype-$segment_kind" "subtype-$segment_kind-rebuilt"
  wasm-tools validate "$work/subtype-$segment_kind.wasm"
  for module in "subtype-$segment_kind" "subtype-$segment_kind-rebuilt"; do
    binary_module "$module" '$api'
    echo '(register "api" $api)'
    binary_module "subtype-$segment_kind-consumer" '$consumer'
    echo '(register "consumer" $consumer)'
    cat <<WAST
(module $types
  (import "api" "make" (func \$make (param i32) (result (ref \$child))))
  (import "api" "reset" (func \$reset (param (ref \$base) i32 i32)))
  (import "consumer" "read" (func \$read (param (ref \$base)) (result $slot)))
  (global \$value (mut (ref null \$child)) (ref.null \$child))
  (func (export "make-child") (param i32)
    local.get 0 call \$make global.set \$value)
  (func (export "read-child") (result i32)
    global.get \$value ref.as_non_null call \$read $read_value)
  (func (export "reset-child") (param i32 i32)
    global.get \$value ref.as_non_null local.get 0 local.get 1 call \$reset))
(assert_return (invoke "make-child" (i32.const $offset)))
(assert_return (invoke "read-child") (i32.const 42))
(assert_trap (invoke \$api "make" (i32.const $((offset + 1)))) "$segment_trap")
(assert_trap (invoke "reset-child" (i32.const 1) (i32.const 0)) "out of bounds array access")
(assert_trap (invoke "reset-child" (i32.const 0) (i32.const $((offset + 1)))) "$segment_trap")
(assert_return (invoke "read-child") (i32.const 42))
(assert_return (invoke "reset-child" (i32.const 0) (i32.const $first_offset)))
(assert_return (invoke "read-child") (i32.const 13))
(assert_return (invoke \$api "discard"))
(assert_trap (invoke \$api "make" (i32.const 0)) "$segment_trap")
(assert_trap (invoke "reset-child" (i32.const 0) (i32.const 0)) "$segment_trap")
WAST
  done >"$work/subtype-$segment_kind.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/subtype-$segment_kind.wast"
}

subtype_segments data i32 '(data $seed "x\0d\00\00\00\2a\00\00\00")' 5 1 'out of bounds memory access'
subtype_segments elem eqref '(elem $seed i31ref (ref.i31 (i32.const 13)) (ref.i31 (i32.const 42)))' 1 0 'out of bounds table access'

# Recover a valid empty exception segment and reject incompatible segment element types.
subtype_exception_segment() {
  wasm-tools parse - -o "$work/subtype-exception.wasm" <<'WAT'
(module
  (type $a (sub (array exnref))) (elem exnref)
  (func (export "run") (result i32) i32.const 0 i32.const 0 array.new_elem $a 0 array.len))
WAT
  recover_module subtype-exception subtype-exception-rebuilt run
  local module
  for module in subtype-exception subtype-exception-rebuilt; do
    binary_module "$module"
    echo '(assert_return (invoke "run") (i32.const 0))'
  done >"$work/subtype-exception.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/subtype-exception.wast"
}

subtype_exception_segment

subtype_bad_segment() {
  local name=$1 slot=$2 segment_kind=$3 segment=$4
  wasm-tools parse - -o "$work/subtype-$name.wasm" <<WAT
(module
  (type \$a (sub (array $slot))) $segment
  (func (export "run") (result i32) i32.const 0 i32.const 0 array.new_${segment_kind} \$a 0 array.len))
WAT
  reject_recovery "subtype-$name" run
}

subtype_bad_segment data-reference eqref data '(data "")'
subtype_bad_segment elem-number i32 elem '(elem eqref)'
subtype_bad_segment elem-supertype eqref elem '(elem anyref)'
