(register "subject")
(module
  (import "host" "first" (tag $first (param i32)))
  (import "host" "other" (tag $other (param i32)))
  (import "subject" "run" (func $run (param i32) (result i32)))
  (import "subject" "propagate" (func $propagate (param i32) (result i32)))
  (import "subject" "tagged" (func $tagged (param i32) (result i32)))
  (func (export "foreign") (result i32)
    block (result i32)
      try_table (catch $other 0) i32.const 3 call $run drop end
      unreachable
    end)
  (func (export "propagated") (result i32)
    block (result i32)
      try_table (catch $other 0) i32.const 3 call $propagate drop end
      unreachable
    end)
  (func (export "unmatched") (result i32)
    block (result i32)
      try_table (catch $other 0) i32.const 3 call $tagged drop end
      unreachable
    end)
  (func (export "rethrow") (result i32)
    block (result i32)
      try_table (catch $first 0) i32.const 4 call $tagged drop end
      unreachable
    end))
(assert_return (invoke $subject "run" (i32.const 0)) (i32.const 115))
(assert_return (invoke $subject "run" (i32.const 1)) (i32.const 42))
(assert_return (invoke $subject "run" (i32.const 2)) (i32.const 77))
(assert_return (invoke "foreign") (i32.const 42))
(assert_return (invoke $subject "propagate" (i32.const 0)) (i32.const 5))
(assert_return (invoke "propagated") (i32.const 42))
(assert_trap (invoke $subject "protected-trap") "unreachable")
(assert_trap (invoke $subject "throw-null") "null reference")
(assert_return (invoke $subject "mixed" (i32.const 0)) (i64.const 5000000005))
(assert_return (invoke $subject "mixed" (i32.const 1)) (i64.const 5000000000))
(assert_return (invoke $subject "tagged" (i32.const 0)) (i32.const 5))
(assert_return (invoke $subject "tagged" (i32.const 1)) (i32.const 32))
(assert_return (invoke "unmatched") (i32.const 42))
(assert_return (invoke "rethrow") (i32.const 32))
(assert_return (get $host "count") (i32.const 10))
(assert_trap (invoke $subject "no-trap-catch") "unreachable")
