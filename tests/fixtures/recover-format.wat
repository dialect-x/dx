(module
  ;; This comment disappears during assembly.
  (type $base (sub (struct (field i32))))
  (type $leaf (sub final $base (struct (field i32) (field i32))))
  (func (export "choose") (param i32) (result i32) (local (ref null $base))
    i32.const 41 i32.const 0 struct.new $leaf
    i32.const 42 struct.new $base
    local.get 0 select (result (ref $base)) local.set 1
    block (result (ref $base))
      local.get 1 ref.as_non_null
      local.get 0 br_if 0 drop i32.const 42 struct.new $base
    end struct.get $base 0)
  (func (export "pair (let/* [") (param i32) (result i32 i32)
    local.get 0 loop (param i32) (result i32 i32)
      i32.const 1 i32.sub local.tee 0 local.get 0 br_if 0
      i32.const 42
    end))
