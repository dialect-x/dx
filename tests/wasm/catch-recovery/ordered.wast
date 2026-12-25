(register "subject")
(module
  (import "host" "first" (tag $first))
  (import "host" "late" (tag $late))
  (import "host" "foreign" (tag $foreign (param i32)))
  (import "subject" "rethrow" (func $rethrow))
  (func (export "caught") (result i32)
    block (result i32)
      block
        block
          try_table (catch $first 0) (catch $late 1) (catch $foreign 2) call $rethrow end
          unreachable
        end
        i32.const 1 return
      end
      i32.const 2 return
    end))
(assert_return (invoke $subject "order") (i32.const 0))
(assert_return (invoke $subject "rethrow"))
(invoke $host "set" (i32.const 1))
(assert_return (invoke $subject "order") (i32.const 1))
(assert_return (invoke "caught") (i32.const 1))
(invoke $host "set" (i32.const 2))
(assert_return (invoke $subject "order") (i32.const 2))
(assert_return (invoke "caught") (i32.const 2))
(invoke $host "set" (i32.const 3))
(assert_return (invoke $subject "order") (i32.const 2))
(assert_return (invoke "caught") (i32.const 73))
