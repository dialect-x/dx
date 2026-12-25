(module
  (type $a (struct (field (mut i32)) (field i64)))
  (type $b (struct (field (mut i32)) (field i64)))
  (type $c (struct (field i32) (field i64)))
  (func (export "edit") (param i32) (result i32) (local (ref $a)) (local (ref null $b))
    i32.const 7 i64.const 99 struct.new $a local.tee 1 local.set 2
    local.get 2 struct.get $b 0
    local.get 1 local.get 0 struct.set $a 0
    local.get 2 struct.get $a 0 i32.sub)
  (func (export "immutable") (result i64) struct.new_default $c struct.get $c 1)
  (func (export "missing") ref.null $b i32.const 1 struct.set $b 0))
