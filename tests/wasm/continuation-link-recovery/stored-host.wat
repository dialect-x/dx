(module
  (type $step (func (result i32)))
  (type $base (sub (cont $step)))
  (type $child (sub final $base (cont $step)))
  (global (export "slot") (mut (ref null $base)) ref.null $child))
