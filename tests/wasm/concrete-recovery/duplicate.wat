(module
  (type (func)) (type (func)) (type (func)) (type (func)) (type (func)) (type (func)) (type (func)) (type (func)) (type (func))
  (rec (type $node (struct (field $visit (ref $callback))))
    (type $callback (func (param (ref $node)) (result (ref $node)))))
  (rec (type $other (struct (field $visit (ref $second))))
    (type $second (func (param (ref $other)) (result (ref $other)))))
  (func (export "identity") (type $callback) local.get 0)
  (func (export "other") (type $second) local.get 0))
