(module
  (type $step (func (param i32) (result i32)))
  (type $same (func (param i32) (result i32)))
  (type $full (array (mut (ref $step))))
  (type $maybe (array (mut (ref null $same))))
  (type $erased (array (mut funcref)))
  (import "env" "inc" (func $inc (type $step)))
  (func $neg (type $same) i32.const 0 local.get 0 i32.sub)
  (elem $entries (ref $step) (ref.func $inc) (ref.func $neg))
  (elem $options (ref null $same) (ref.func $neg) (ref.null $step) (ref.func $inc))
  (elem $empty (ref null $step))
  (func (export "apply") (param i32 i32) (result i32)
    local.get 1 i32.const 0 i32.const 3 array.new_elem $maybe $options
    local.get 0 array.get $maybe call_ref $step)
  (func (export "init") (param i32) (result i32) (local (ref $maybe))
    i32.const 2 array.new_default $maybe local.tee 1
    i32.const 0 i32.const 0 i32.const 2 array.init_elem $maybe $entries
    i32.const 41 local.get 1 local.get 0 array.get $maybe call_ref $same)
  (func (export "copy") (result i32) (local (ref $maybe))
    ref.null $step i32.const 1 array.new $maybe local.tee 0 i32.const 0
    ref.func $inc array.new_fixed $full 1 i32.const 0 i32.const 1 array.copy $maybe $full
    i32.const 20 local.get 0 i32.const 0 array.get $maybe call_ref $step)
  (func (export "erased") (result funcref)
    i32.const 0 i32.const 2 array.new_elem $erased $entries i32.const 1 array.get $erased)
  (func (export "widen") (result i32)
    i32.const 10 i32.const 0 i32.const 1 array.new_elem $maybe $entries i32.const 0 array.get $maybe call_ref $step)
  (func (export "empty") (result i32)
    i32.const 0 i32.const 0 array.new_elem $maybe $empty array.len)
  (func (export "drop") elem.drop $options))
