(module
  (type (struct)) (type (struct)) (type (struct)) (type (struct)) (type (struct)) (type (struct)) (type (struct)) (type (struct)) (type (struct))
  (rec
    (type $left (struct (field (ref null $rightArray))))
    (type $right (struct (field (ref null $leftArray))))
    (type $leftArray (array (mut (ref null $left))))
    (type $rightArray (array (mut (ref null $right)))))
  (func (export "left") (result (ref $leftArray)) i32.const 1 array.new_default $leftArray)
  (func (export "right") (result (ref $rightArray)) i32.const 1 array.new_default $rightArray)
  (func (export "put") (param (ref $leftArray) (ref $rightArray))
    local.get 0 i32.const 0 local.get 1 struct.new $left array.set $leftArray)
  (func (export "read") (param (ref $leftArray)) (result (ref null $rightArray))
    local.get 0 i32.const 0 array.get $leftArray struct.get $left 0))
