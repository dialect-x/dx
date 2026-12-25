(module
  (type $buf (array (mut i8)))
  (type $row (array (mut (ref $buf))))
  (type $matrix (array (mut (ref null $row))))
  (type $other (array (mut i8)))
  (type $same (array (mut (ref $other))))
  (type $rows (array (mut (ref $same))))
  (type $any (array (mut arrayref)))
  (type $wrapper (struct (field (ref $matrix))))
  (func (export "create") (param i32) (result (ref $matrix))
    local.get 0 array.new_default $matrix)
  (func (export "put") (param (ref $matrix) i32)
    local.get 0 i32.const 0 local.get 1 array.new_fixed $other 1
    array.new_fixed $same 1 array.set $matrix)
  (func (export "read") (param (ref $matrix)) (result i32)
    local.get 0 struct.new $wrapper struct.get $wrapper 0
    i32.const 0 array.get $matrix i32.const 0 array.get $same i32.const 0 array.get_u $buf)
  (func (export "copy") (param (ref $matrix))
    local.get 0 i32.const 0 i32.const 47 array.new_fixed $buf 1 array.new_fixed $row 1
    array.new_fixed $rows 1 i32.const 0 i32.const 1 array.copy $matrix $rows)
  (func (export "row") (param (ref $matrix)) (result arrayref) (local (ref $any))
    i32.const 1 array.new_default $any local.tee 1 i32.const 0
    local.get 0 i32.const 0 i32.const 1 array.copy $any $matrix
    local.get 1 i32.const 0 array.get $any))
