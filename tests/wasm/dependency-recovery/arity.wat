(module
  (rec
    (type $node_empty (struct (field (ref $cb_empty))))
    (type $cb_empty (func (param (ref $node_empty) externref) (result))))
  (rec
    (type $node_single (struct (field (ref $cb_single))))
    (type $cb_single (func (param (ref $node_single) externref) (result i32))))
  (rec
    (type $node_pair (struct (field (ref $cb_pair))))
    (type $cb_pair (func (param (ref $node_pair) externref) (result externref i32))))
  (rec
    (type $node_wide (struct (field (ref $cb_wide))))
    (type $cb_wide (func (param (ref $node_wide) externref) (result externref i64))))
  (func (export "visit_empty") (type $cb_empty))
  (func (export "apply_empty") (type $cb_empty)
    local.get 0 local.get 1 local.get 0 struct.get $node_empty 0 call_ref $cb_empty)
  (func (export "visit_single") (type $cb_single) i32.const 17)
  (func (export "apply_single") (type $cb_single)
    local.get 0 local.get 1 local.get 0 struct.get $node_single 0 call_ref $cb_single)
  (func (export "visit_pair") (type $cb_pair) local.get 1 i32.const 23)
  (func (export "apply_pair") (type $cb_pair)
    local.get 0 local.get 1 local.get 0 struct.get $node_pair 0 call_ref $cb_pair)
  (func (export "visit_wide") (type $cb_wide) local.get 1 i64.const 29)
  (func (export "apply_wide") (type $cb_wide)
    local.get 0 local.get 1 local.get 0 struct.get $node_wide 0 call_ref $cb_wide))
