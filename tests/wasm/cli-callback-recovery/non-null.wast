(module
  (import "host" "stop" (tag $stop (param externref)))
  (import "non-null" "propagate" (func $propagate (result i32)))
  (func (export "rethrow") (result externref)
    block (result externref)
      try_table (catch $stop 0) call $propagate drop end
      unreachable
    end))

;; The second host token represents JavaScript undefined as a distinct non-null external reference.
(invoke $non-null-host "supply" (ref.extern 1) (ref.extern 3) (ref.extern 4))
(assert_return (invoke $non-null "pick" (ref.extern 2)) (i32.const 40) (ref.extern 1))
(assert_return (get $non-null-host "reads") (i32.const 1))
(assert_return (invoke $non-null "pick" (ref.extern 2)) (i32.const 42) (ref.extern 2))
(assert_return (get $non-null-host "reads") (i32.const 2))
(assert_return (invoke $non-null "pick" (ref.null extern)) (i32.const 40) (ref.extern 3))
(assert_return (get $non-null-host "reads") (i32.const 3))
(assert_trap (invoke $non-null "pick" (ref.null extern)) "null reference")
(assert_return (get $non-null-host "reads") (i32.const 4))
(assert_return (invoke $non-null "widen" (i32.const 0)) (i32.const 42))
(assert_return (invoke $non-null "widen" (i32.const 1)) (i32.const 13))
(assert_return (get $non-null-host "reads") (i32.const 4))
(assert_return (invoke $non-null "propagate") (i32.const 42))
(assert_return (get $non-null-host "reads") (i32.const 5))
(assert_return (invoke "rethrow") (ref.extern 4))
(assert_return (get $non-null-host "reads") (i32.const 6))
