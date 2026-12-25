(module
  (rec (type $node (struct (field (ref $visit))))
    (type $visit (func (param externref (ref $node)) (result externref))))
  (rec (type $item (struct (field (ref $make))))
    (type $make (func (result (ref $item)))))
  (import "lib" "visit" (func $visitFn (type $visit)))
  (import "factory" "make" (func $new (type $make)))
  (elem declare func $visitFn)
  (func (export "run") (param externref) (result externref) (local $n (ref $node))
    ref.func $visitFn struct.new $node local.set $n
    local.get 0 local.get $n local.get $n struct.get $node 0 call_ref $visit)
  (func $next (export "next") (param (ref $item)) (result (ref $item))
    local.get 0 struct.get $item 0 call_ref $make)
  (func (export "fresh") (result i32) (local $item (ref $item)) (local $next (ref $item))
    call $new local.tee $item call $next local.tee $next local.get $item ref.eq i32.eqz
    local.get $next call $next local.get $next ref.eq i32.eqz i32.and))
