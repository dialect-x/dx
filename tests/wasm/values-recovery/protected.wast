(register "subject")
(module
  (type $unary (func (param i32) (result i32)))
  (import "host" "event" (tag $event (param i32)))
  (import "subject" "step" (func $step (type $unary)))
  (import "subject" "direct" (func $direct (type $unary)))
  (import "subject" "dynamic" (func $dynamic (param i32 i32 (ref null $unary)) (result i32)))
  (import "subject" "many" (func $many (type $unary)))
  (import "subject" "mixed" (func $mixed (param i32) (result i32 i64)))
  (func $other (type $unary) local.get 0 i32.const 10 i32.add)
  (elem declare func $step $other)
  (func (export "escape") (result i32)
    block (result i32)
      try_table (catch $event 0) i32.const 1 call $direct drop end
      unreachable
    end)
  (func (export "dispatch") (param i32) (result i32)
    i32.const 8 local.get 0 ref.func $step call $dynamic)
  (func (export "escape-dynamic") (param i32) (result i32)
    block (result i32)
      try_table (catch $event 0) i32.const 2 local.get 0 ref.func $step call $dynamic drop end
      unreachable
    end)
  (func (export "escape-mixed") (result i32)
    block (result i32)
      try_table (catch $event 0) i32.const 2 call $mixed drop drop end
      unreachable
    end)
  (func (export "escape-many") (result i32)
    block (result i32)
      try_table (catch $event 0) i32.const 100000 call $many drop end
      unreachable
    end)
  (func (export "distinct") (param i32) (result i32)
    i32.const 8 local.get 0 ref.func $other call $dynamic))

;; An argument can reach the protected handler, but only the caller can catch a tail target.
(assert_return (invoke $subject "ordinary" (i32.const 2)) (i32.const 73))
(assert_return (invoke $subject "direct" (i32.const 2)) (i32.const 73))
(assert_return (invoke $subject "direct" (i32.const 0)) (i32.const 2))
(assert_return (invoke "escape") (i32.const 73))
(assert_return (invoke "dispatch" (i32.const 0)) (i32.const 9))
(assert_return (invoke "escape-dynamic" (i32.const 0)) (i32.const 73))
(assert_return (invoke "dispatch" (i32.const 1)) (i32.const 9))
(assert_return (invoke "escape-dynamic" (i32.const 1)) (i32.const 73))
(assert_trap (invoke $subject "dynamic" (i32.const 2) (i32.const 1) (ref.null func)) "null function reference")
(assert_return (invoke $subject "mixed" (i32.const 8)) (i32.const 9) (i64.const 9007199254740993))
(assert_return (invoke "escape-mixed") (i32.const 73))
(assert_return (invoke "escape-many") (i32.const 73))
(assert_return (get $host "calls") (i32.const 13))
