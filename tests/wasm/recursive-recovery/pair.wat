(module
  (type (struct)) (type (struct)) (type (struct)) (type (struct)) (type (struct)) (type (struct)) (type (struct)) (type (struct)) (type (struct))
  (rec
    (type $a (struct (field i32) (field (mut (ref null $b)))))
    (type $b (struct (field (ref $a)))))
  (rec
    (type $sameA (struct (field i32) (field (mut (ref null $sameB)))))
    (type $sameB (struct (field (ref $sameA)))))
  (func (export "left") (param i32) (result (ref $a))
    local.get 0 ref.null $b struct.new $a)
  (func (export "right") (param (ref $sameA)) (result (ref $sameB))
    local.get 0 struct.new $b)
  (func (export "connect") (param (ref $a) (ref null $sameB))
    local.get 0 local.get 1 struct.set $sameA 1)
  (func (export "next") (param (ref $sameA)) (result (ref null $b))
    local.get 0 struct.get $a 1)
  (func (export "back") (param (ref $b)) (result (ref $sameA))
    local.get 0 struct.get $sameB 0)
  (func (export "read") (param (ref $sameB)) (result i32)
    local.get 0 struct.get $b 0 struct.get $a 0)
  (func (export "cycle") (result i32) (local (ref $sameA))
    struct.new_default $sameA local.tee 0 local.get 0 struct.new $b struct.set $a 1
    local.get 0 struct.get $sameA 1 struct.get $b 0 local.get 0 ref.eq))
