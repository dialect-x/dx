;; Reject invalid starts even if the scan could otherwise miss.
(assert_trap (invoke "probe-scan" (i32.const -2147483648)) "unreachable")
(assert_trap (invoke "probe-scan" (i32.const -1)) "unreachable")
(assert_trap (invoke "probe-scan" (i32.const 6)) "unreachable")
(assert_trap (invoke "probe-scan" (i32.const 2147483647)) "unreachable")

;; Check empty, reversed and overflowing slices.
(assert_trap (invoke "probe-slice" (i32.const -1) (i32.const -1)) "unreachable")
(assert_trap (invoke "probe-slice" (i32.const -1) (i32.const 2)) "unreachable")
(assert_trap (invoke "probe-slice" (i32.const 2) (i32.const 1)) "unreachable")
(assert_trap (invoke "probe-slice" (i32.const 0) (i32.const 6)) "unreachable")
(assert_trap (invoke "probe-slice" (i32.const 6) (i32.const 6)) "unreachable")
(assert_trap (invoke "probe-slice" (i32.const 0) (i32.const 2147483647)) "unreachable")

;; Keep the same builder alive across the failed append.
(assert_return (invoke "prepare") (i32.const 1))
(assert_return (invoke "retained-length") (i32.const 2147483647))
(assert_trap (invoke "overflow") "unreachable")
(assert_return (invoke "retained-length") (i32.const 2147483647))
