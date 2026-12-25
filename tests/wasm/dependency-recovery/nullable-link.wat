(module
  (rec
    (type $node_result (struct (field i32) (field (ref $cb_result))))
    (type $cb_result (func (param (ref $node_result))
      (result (ref null $node_result)))))
  (import "lib" "read" (func (param (ref $node_result)) (result i32))))
