(module
  (rec (type $node (struct (field (ref $visit))))
    (type $visit (func (param externref (ref $node)) (result externref))))
  (rec (type $item (struct (field (ref $make))))
    (type $make (func (result (ref $item)))))
  (func (export "outside") (result (ref $item)) unreachable))
