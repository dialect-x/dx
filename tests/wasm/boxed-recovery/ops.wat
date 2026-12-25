(module
  (type $bytes (array (mut i8)))
  (type $run (func (param (ref eq)) (result i32 i32)))
  (type $meta (struct (field i32)))
  (type $ops (struct (field (ref $bytes) (ref null $run) (ref null $meta))))
  (type $base (sub (struct (field (ref $ops)))))
  (type $item (sub final $base (struct (field (ref $ops) i32))))
  (func $read (type $run) (param (ref eq)) (result i32 i32)
    local.get 0 ref.cast (ref $item) struct.get $item 1
    local.get 0 ref.cast (ref $base) struct.get $base 0
    struct.get $ops 2 struct.get $meta 0)
  (elem declare func $read)
  (func (export "make") (param i32) (result (ref $item))
    i32.const 1 array.new_fixed $bytes 1 ref.func $read
    i32.const 42 struct.new $meta struct.new $ops local.get 0 struct.new $item)
  (func (export "invoke") (param (ref eq)) (result i32 i32)
    local.get 0 local.get 0 ref.cast (ref $base) struct.get $base 0
    struct.get $ops 1 call_ref $run)
  (func (export "write") (param (ref $item) i32)
    local.get 0 struct.get $item 0 struct.get $ops 0
    i32.const 0 local.get 1 array.set $bytes)
  (func (export "byte") (param (ref $item)) (result i32)
    local.get 0 struct.get $item 0 struct.get $ops 0
    i32.const 0 array.get_u $bytes))
