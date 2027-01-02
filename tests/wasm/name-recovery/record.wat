(module
  (type $Node (struct (field $next (ref null $Node))))
  (type $Other (@name "Node") (struct (field $value i32)))
  (type $Alias (struct (field $different (ref null $Alias))))
  (type $Nullable (struct (field i64)))
  (type $FnRef (struct (field i32 i32)))
  (type $funcref (struct (field i32 i64)))
  (type $non-null-funcref (struct (field i32 f32)))
  (type $structref (struct (field i32 f64)))
  (type $arrayref (struct (field i64 i32)))
  (type $exception (struct (field i64 i64)))
  (func (export "make") (result (ref $Node)) ref.null $Node struct.new $Node)
  (func (export "empty") (param (ref $Alias)) (result i32)
    local.get 0 struct.get $Node 0 ref.is_null)
  (func (export "read") (result i32)
    i32.const 42 struct.new $Other struct.get $Other 0)
  (func (export "reserved") (result i32)
    struct.new_default $FnRef struct.get $FnRef 0
    struct.new_default $funcref struct.get $funcref 0 i32.add
    struct.new_default $non-null-funcref struct.get $non-null-funcref 0 i32.add
    struct.new_default $structref struct.get $structref 0 i32.add
    struct.new_default $arrayref struct.get $arrayref 1 i32.add
    struct.new_default $exception struct.get $exception 0 i32.wrap_i64 i32.add)
  (func (export "cast") (result structref)
    struct.new_default $Nullable ref.cast (ref struct)))
