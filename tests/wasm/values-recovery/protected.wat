(module
  (type $unary (func (param i32) (result i32)))
  (import "host" "step" (func $step (type $unary)))
  (import "host" "event" (tag $event (param i32)))
  (table 1 funcref)
  (elem (i32.const 0) $step)
  (export "step" (func $step))
  (func (export "ordinary") (param i32) (result i32)
    (try_table (result i32) (catch $event 0)
      local.get 0 call $step return))
  (func (export "direct") (param i32) (result i32)
    (try_table (result i32) (catch $event 0)
      local.get 0 call $step return_call $step))
  (func (export "dynamic") (param i32 i32 (ref null $unary)) (result i32)
    (try_table (result i32) (catch $event 0)
      (block (result i32)
        (try_table (result i32) (catch $event 0)
          local.get 1
          if (result i32)
            local.get 0 local.get 2 return_call_ref $unary
          else
            local.get 0 i32.const 0 return_call_indirect (type $unary)
          end))))
  (func $loop (export "many") (param i32) (result i32)
    (try_table (result i32) (catch $event 0)
      local.get 0
      if (result i32)
        local.get 0 i32.const 1 i32.sub return_call $loop
      else
        i32.const 2 return_call $step
      end))
  (func $pair (param i64 i32) (result i32 i64)
    local.get 1 call $step local.get 0)
  (func (export "mixed") (param i32) (result i32 i64)
    (block $caught (result i32)
      (try_table (result i32 i64) (catch $event $caught)
        i64.const 9007199254740993 local.get 0 return_call $pair)
      return)
    i64.const 0))
