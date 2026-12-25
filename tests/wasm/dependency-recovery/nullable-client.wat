(module
  (rec
    (type $node_result (struct (field i32) (field (ref $cb_result))))
    (type $cb_result (func (param (ref $node_result))
      (result (ref null $node_result)))))
  (rec
    (type $node_both (struct (field i32) (field (ref $cb_both))))
    (type $cb_both (func (param (ref null $node_both))
      (result (ref null $node_both)))))
  (import "lib" "keep_result" (func $keep (type $cb_result)))
  (import "lib" "missing" (func $missing (type $cb_result)))
  (import "lib" "next" (func $next (type $cb_result)))
  (import "lib" "keep_both" (func $both (type $cb_both)))
  (elem declare func $keep $missing)
  (func (export "run") (result i32) (local $item (ref $node_result))
    i32.const 42 ref.func $keep struct.new $node_result local.tee $item
    call $next local.get $item ref.eq
    i32.const 42 ref.func $missing struct.new $node_result call $next ref.is_null i32.and
    ref.null $node_both call $both ref.is_null i32.and))
