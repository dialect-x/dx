(module
  (type $f (func))
  (type $bad (sub $bad (cont $f)))
  (func (export "run") (param (ref $bad))))
