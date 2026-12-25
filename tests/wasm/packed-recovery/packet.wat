(module
  (type $data (array i8))
  (rec
    (type $packet (sub (struct (field i32))))
    (type $payload (sub final $packet (struct (field i32) (field (ref $data)))))
    (type $empty (sub final $packet (struct (field i32)))))
  (import "make" "make" (func $make (param i32) (result (ref $packet))))
  (import "use" "read" (func $read (param (ref $packet)) (result i32)))
  (func (export "data") (result i32) i32.const 0xabcd call $make call $read)
  (func (export "empty") (result i32) i32.const 1 struct.new $empty call $read))
