(module
  (rec (type (sub (struct (field i32))))
    (type (sub final 0 (struct (field i32 i32))))
    (type (func (param f64 i64))))
  (import "lib" "make" (func $make (result (ref 1))))
  (import "reader" "read" (func $read (param anyref) (result i32)))
  (func (export "run") (result i32) call $make call $read))
