(module
  (func (export "run") (param i32) (result i32)
    (loop local.get 0 i32.const 1 i32.sub local.tee 0 br_if 0)
    local.get 0)
  ;; The first hint points to the loop and the second points into its block type.
  (@custom "metadata.code.instr_freq" (before code) "\01\00\02\01\01\20\02\01\30"))
