(module
  (rec (type $first (struct (field i32))) (type $second (struct (field i64))))
  (import "left" "make" (func $make (result (ref $first))))
  (import "right" "other" (func $other (result (ref $second))))
  (func (export "read") (result i32)
    call $make struct.get $first 0 call $other struct.get $second 0 i32.wrap_i64 i32.add))
(assert_return (invoke "read") (i32.const 59))
