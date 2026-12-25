(module
  (rec (type $root (sub (struct (field (mut (ref null $visit))))))
    (type $leaf (sub final $root (struct (field (mut (ref null $visit))) (field i32))))
    (type $visit (func (param (ref $leaf)) (result i32))))
  (import "reader" "make" (func $new (result (ref $leaf))))
  (import "writer" "write" (func $write (param (ref $root) (ref null $visit))))
  (import "reader" "read" (func $read (type $visit)))
  (import "writer" "run" (func $run (type $visit)))
  (import "reader" "run" (func $after (type $visit)))
  (elem declare func $read)
  (global $item (mut (ref null $leaf)) ref.null $leaf)
  (func (export "visit") (result i32) (local (ref $leaf))
    call $new local.tee 0 global.set $item
    local.get 0 ref.func $read call $write
    local.get 0 call $run
    local.get 0 ref.null $visit call $write)
  (func (export "after") global.get $item ref.as_non_null call $after drop))
(assert_return (invoke "visit") (i32.const 42))
