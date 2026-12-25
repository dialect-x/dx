(module
  (type $step (func (param i32) (result i32)))
  (type $box (struct (field (mut eqref)) (field arrayref) (field structref)
    (field (mut (ref null $step))) (field funcref) (field exnref)))
  (type $required (struct (field (ref i31)) (field (ref $step))))
  (type $leaf (struct))
  (type $buf (array (mut i8)))
  (func $inc (type $step) local.get 0 i32.const 1 i32.add)
  (elem declare func $inc)
  (func (export "defaults") (result i32) (local (ref $box))
    struct.new_default $box local.tee 0 struct.get $box 0 ref.is_null
    local.get 0 struct.get $box 1 ref.is_null i32.add
    local.get 0 struct.get $box 2 ref.is_null i32.add
    local.get 0 struct.get $box 3 ref.is_null i32.add
    local.get 0 struct.get $box 4 ref.is_null i32.add
    local.get 0 struct.get $box 5 ref.is_null i32.add)
  (func (export "swap") (param eqref eqref) (result eqref) (local (ref $box))
    local.get 0 array.new_fixed $buf 0 struct.new $leaf ref.null $step ref.func $inc ref.null exn
    struct.new $box local.tee 2 struct.get $box 0
    local.get 2 local.get 1 struct.set $box 0)
  (func (export "call") (param i32) (result i32) (local (ref $box))
    struct.new_default $box local.tee 1 ref.func $inc struct.set $box 3
    local.get 0 local.get 1 struct.get $box 3 call_ref $step)
  (func (export "nullCall") (result i32)
    i32.const 0 struct.new_default $box struct.get $box 3 call_ref $step)
  (func (export "present") (result i32) (local (ref $required))
    i32.const 41 ref.i31 ref.func $inc struct.new $required local.tee 0
    struct.get $required 0 i31.get_s local.get 0 struct.get $required 1 call_ref $step))
