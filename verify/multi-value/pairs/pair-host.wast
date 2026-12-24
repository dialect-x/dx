;; Use noncanonical true values so a missing result conversion changes a result.
(module $host
  @signature@
  (global $calls (mut i32) (i32.const 0))
  (global $zero (mut i32) (i32.const 0))
  (func (export "calls") (result i32) (global.get $calls))
  (func (export "zero") (global.set $zero (i32.const 1)))
  (func (export "split") (type $split)
    (global.set $calls (i32.add (global.get $calls) (i32.const 1)))
    (if (result i32 i32) (global.get $zero)
      (then i32.const 0 i32.const 0)
      (else i32.const -7 i32.const 42))))
(register "p")
