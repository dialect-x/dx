(module
  (type $maybe (array (mut funcref)))
  (type $full (array (mut (ref func))))
  (func $one (result i32) i32.const 1)
  (func $two (result i32) i32.const 2)
  (elem $fullList func $one $two)
  (elem $mixed funcref (ref.null func) (ref.func $one))
  (elem $present funcref (ref.func $two))
  (func (export "get") (param i32) (result funcref)
    i32.const 0 i32.const 2 array.new_elem $maybe $mixed local.get 0 array.get $maybe)
  (func (export "widen") (result funcref)
    i32.const 1 i32.const 1 array.new_elem $maybe $fullList i32.const 0 array.get $maybe)
  (func (export "copy") (result funcref) (local (ref $maybe))
    i32.const 2 array.new_default $maybe local.tee 0 i32.const 0
    i32.const 0 i32.const 2 array.new_elem $full $fullList i32.const 0 i32.const 2 array.copy $maybe $full
    local.get 0 i32.const 0 array.get $maybe)
  (func (export "init") (result funcref) (local (ref $maybe))
    ref.null func i32.const 1 array.new $maybe local.tee 0
    i32.const 0 i32.const 0 i32.const 1 array.init_elem $maybe $present
    local.get 0 i32.const 0 array.get $maybe)
  (func (export "fixed") (result (ref func))
    ref.func $two ref.func $one array.new_fixed $full 2 i32.const 0 array.get $full)
  (func (export "set") (param funcref) (result funcref) (local (ref $maybe))
    i32.const 2 array.new_default $maybe local.tee 1 i32.const 0 local.get 0 array.set $maybe
    local.get 1 i32.const 0 array.get $maybe)
  (func (export "empty") (result i32) i32.const 0 i32.const 0 array.new_elem $maybe $mixed array.len)
  (func (export "drop") elem.drop $mixed elem.drop $present))
