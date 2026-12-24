;; Supply the recursive signature independently of the dX declarations.
(module
  (rec
    (type $box (struct (field i32) (field (ref $read))))
    (type $read (func (param (ref $box)) (result i32))))
  (func (export "forward") (param (ref $read)) (result (ref $read)) local.get 0))
(register "env")
