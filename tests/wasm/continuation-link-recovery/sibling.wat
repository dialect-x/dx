(module
  (type $cell (struct (field i32)))
  (rec (type $unused (func (param (ref $cell))))
    (type $work (func (param (ref null $job))))
    (type $job (cont $work)))
  (type $outer (cont $work))
  (tag (export "notify") (param (ref $outer))))
