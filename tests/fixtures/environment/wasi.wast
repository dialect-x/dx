;; Link the callbacks after the command exports its memory.
(module
  (type $reader (func (param i32 i32) (result i32)))
  (table (export "readers") 4 funcref)
  (func (export "args_sizes_get") (type $reader)
    local.get 0 local.get 1 i32.const 0 call_indirect (type $reader))
  (func (export "args_get") (type $reader)
    local.get 0 local.get 1 i32.const 1 call_indirect (type $reader))
  (func (export "environ_sizes_get") (type $reader)
    local.get 0 local.get 1 i32.const 2 call_indirect (type $reader))
  (func (export "environ_get") (type $reader)
    local.get 0 local.get 1 i32.const 3 call_indirect (type $reader)))
(register "wasi_snapshot_preview1")
