(module
  (import "host" "word" (tag $word (param i32)))
  (import "host" "pair" (tag $pair (param i32 i64)))
  (import "host" "act" (func $act))
  (func (export "choose") (param i32) (result i32)
    block (result i32)
      i32.const 40 i32.const 2
      try (param i32 i32) (result i32)
        call $act i32.add
      catch $word
        local.get 0 br_if 1 i32.const 1 i32.add
      catch $pair
        i32.wrap_i64 i32.add br 0
      catch_all
        i32.const 7
      end
      i32.const 3 i32.add
    end)
  (func (export "nested") (result i32) (local $saved i32)
    try (result i32)
      i32.const 40 throw $word
    catch $word
      local.set $saved
      try (result i32)
        i32.const 2 throw $word
      catch $word
        local.get $saved i32.add
      end
    end)
  (func (export "escape") (result i32)
    try (result i32)
      try (result i32)
        i32.const 41 throw $word
      catch $word
        i32.const 1 i32.add throw $word
      catch_all
        i32.const 0
      end
    catch $word
    end))
