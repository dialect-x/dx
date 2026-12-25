(module
  (rec (type $node (struct (field (ref $visit))))
    (type $visit (func (param (ref $node)) (result i32))))
  (type $keep (func (param (ref $node)) (result (ref $node))))
  (import "lib" "dispatch" (func $dispatch (param (ref $keep) (ref $node)) (result (ref $node))))
  (func $id (type $keep) local.get 0)
  (func $read (type $visit) i32.const 42)
  (elem declare func $id $read)
  (func (export "check") (result i32) (local $n (ref $node))
    ref.func $id ref.func $read struct.new $node local.tee $n call $dispatch
    local.get $n ref.eq i32.eqz if unreachable end
    local.get $n local.get $n struct.get $node 0 call_ref $visit))
