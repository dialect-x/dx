(module
  (import "p" "save" (func $save (param (ref exn)) (result exnref)))
  (tag $tag (param i32))
  (func (export "probe") (result i32)
    block (result i32)
      try_table (catch $tag 0)
        block (result (ref exn))
          try_table (catch_all_ref 0) i32.const 42 throw $tag end unreachable
        end
        call $save throw_ref
      end unreachable
    end))
(assert_return (invoke "probe") (i32.const 42))
