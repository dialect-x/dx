(module
  (rec (type (func (param i32) (result i32)))
    (type $query (func (param i32) (result i32))))
  (tag (export "ask")
    (type $query)))
