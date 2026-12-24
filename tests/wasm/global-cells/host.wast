(module $host
  (global (export "single") f32 (f32.const -0))
  ;; Supplies 1 + 2^-40, which rounds to 1 at single precision.
  (global (export "double") f64 (f64.const 0x1.0000000001p0))
  (global (export "narrow") (mut f32) (f32.const 0))
  (global (export "wide") (mut f64) (f64.const 0)))
(register "host" $host)
