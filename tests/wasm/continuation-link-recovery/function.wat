(module
  (type $f (sub (func)))
  (type $bad (sub final $f (cont $f)))
  (func (export "run") (param (ref $bad))))
