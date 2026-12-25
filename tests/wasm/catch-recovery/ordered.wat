(module
  (import "host" "first" (tag $first))
  (import "host" "late" (tag $late))
  (import "host" "act" (func $act))
  (func (export "order") (result i32)
    (block $late-handler
      (block $any
        (block $early
          (try_table (catch $first $early) (catch $first $late-handler)
            (catch_all $any) (catch $late $late-handler) (catch_all $late-handler)
            call $act)
          i32.const 0 return)
        i32.const 1 return)
      i32.const 2 return)
    i32.const 3)
  (func (export "rethrow")
    (block $ignored (result exnref)
      (block $raised (result exnref)
        (try_table (catch_all_ref $raised) (catch_ref $late $ignored) (catch_all_ref $ignored)
          call $act)
        return)
      throw_ref)
    drop))
