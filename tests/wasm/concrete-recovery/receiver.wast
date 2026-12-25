(register "lib")
(module
  (type $t (sub (array exnref)))
  (type $f (func (param (ref $t))))
  (import "lib" "run" (func (param (ref $f)))))
