;; The command line cannot pass an eqref directly.
(module
  (import "subject" "narrow" (func $narrow (param eqref) (result (ref array))))
  (func (export "nonnull") i32.const 42 ref.i31 call $narrow drop)
  (func (export "none") ref.null eq call $narrow drop))
