(module
  (type $f (func))
  (type $base (cont $f))
  (type $bad (sub final $base (cont $f)))
  (func (export "run") (param (ref $bad))))
