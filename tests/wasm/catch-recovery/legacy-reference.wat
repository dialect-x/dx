(module
  (import "host" "word" (tag $word (param i32)))
  (import "host" "pair" (tag $pair (param i32 i64)))
  (import "host" "act" (func $act))
  (func (export "choose") (param i32) (result i32)
    block $exit (result i32)
      block $result (result i32)
        block $catch-all
          block $catch-pair (result i32 i64)
            block $catch-word (result i32)
              i32.const 40 i32.const 2
              try_table (param i32 i32) (result i32) (catch $word $catch-word) (catch $pair $catch-pair) (catch_all $catch-all)
                call $act i32.add
              end
              br $result
            end
            local.get 0 br_if $exit i32.const 1 i32.add br $result
          end
          i32.wrap_i64 i32.add br $result
        end
        i32.const 7
      end
      i32.const 3 i32.add
    end)
  (func (export "nested") (result i32) (local $saved i32)
    block $outer (result i32)
      block $catch-outer (result i32)
        try_table (result i32) (catch $word $catch-outer)
          i32.const 40 throw $word
        end
        br $outer
      end
      local.set $saved
      block $inner (result i32)
        block $catch-inner (result i32)
          try_table (result i32) (catch $word $catch-inner)
            i32.const 2 throw $word
          end
          br $inner
        end
        local.get $saved i32.add
      end
    end)
  (func (export "escape") (result i32)
    block $catch-outer (result i32)
      try_table (result i32) (catch $word $catch-outer)
        block $inner (result i32)
          block $catch-all
            block $catch-inner (result i32)
              try_table (result i32) (catch $word $catch-inner) (catch_all $catch-all)
                i32.const 41 throw $word
              end
              br $inner
            end
            i32.const 1 i32.add throw $word
          end
          i32.const 0
        end
      end
    end))
