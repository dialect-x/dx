(module
  (rec (type $rootA (sub (struct (field (mut i32)))))
    (type $rowA (sub final $rootA (struct (field (mut i32)) (field i32))))
    (type (func (param f64 i64))))
  (rec (type $rootB (sub (struct (field (mut i32)))))
    (type $rowB (sub final $rootB (struct (field (mut i32)) (field i32))))
    (type (func (param f64 i64))))
  ;; extra
  (func $make (param i32) (result (ref $rootA))
    local.get 0 i32.const 42 struct.new $rowA)
  (func $set (param (ref $rootB) i32)
    local.get 0 local.get 1 struct.set $rootB 0)
  (func (export "probe") (param i32) (result i32)
    (local (ref $rootA) (ref $rowB))
    local.get 0 call $make local.tee 1 ref.cast (ref $rowB) local.set 2
    local.get 2 local.get 0 i32.const 1 i32.add call $set
    local.get 1 struct.get $rootA 0))
