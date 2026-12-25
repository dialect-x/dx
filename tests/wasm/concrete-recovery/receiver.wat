(module
  (type $t (sub (array exnref)))
  (type $f (func (param (ref $t))))
  (func (export "run") (param (ref $f))))
