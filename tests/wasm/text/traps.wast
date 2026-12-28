(assert_return (invoke "probe-distance" (i32.const 0)) (i32.const 0))
(assert_trap (invoke "probe-distance" (i32.const 1)) "unreachable")
(assert_trap (invoke "probe-distance" (i32.const 2)) "unreachable")

(assert_return (invoke "probe-replace" (i32.const 2)) (i32.const 131072))
(assert_trap (invoke "probe-replace" (i32.const 32768)) "unreachable")
(assert_trap (invoke "probe-replace" (i32.const 65537)) "unreachable")

;; A shared block of 65,536 units drives field and separator totals to 2^31 and 2^32 units.
(assert_return (invoke "probe-join" (i32.const 2) (i32.const 0)) (i32.const 131072))
(assert_trap (invoke "probe-join" (i32.const 32768) (i32.const 0)) "unreachable")
(assert_trap (invoke "probe-join" (i32.const 65536) (i32.const 0)) "unreachable")
(assert_return (invoke "probe-join" (i32.const 3) (i32.const 1)) (i32.const 131072))
(assert_trap (invoke "probe-join" (i32.const 32769) (i32.const 1)) "unreachable")
(assert_trap (invoke "probe-join" (i32.const 65537) (i32.const 1)) "unreachable")
;; Both totals fit separately.
(assert_return (invoke "probe-join" (i32.const 2) (i32.const 2)) (i32.const 196608))
(assert_trap (invoke "probe-join" (i32.const 16385) (i32.const 2)) "unreachable")

(assert_return (invoke "probe-repeat" (i32.const 3)) (i32.const 6))
(assert_trap (invoke "probe-repeat" (i32.const -1)) "unreachable")
(assert_trap (invoke "probe-repeat" (i32.const 1073741824)) "unreachable")
(assert_trap (invoke "probe-repeat" (i32.const 2147483647)) "unreachable")

(assert_return (invoke "probe-reindent" (i32.const 2)) (i32.const 131076))
(assert_trap (invoke "probe-reindent" (i32.const 32768)) "unreachable")

;; Reject invalid starts even if the scan could otherwise miss.
(assert_trap (invoke "probe-scan" (i32.const -2147483648)) "unreachable")
(assert_trap (invoke "probe-scan" (i32.const -1)) "unreachable")
(assert_trap (invoke "probe-scan" (i32.const 6)) "unreachable")
(assert_trap (invoke "probe-scan" (i32.const 2147483647)) "unreachable")

;; Reject invalid ends even when no earlier match is possible.
(assert_return (invoke "probe-back" (i32.const 0)) (i32.const 0))
(assert_return (invoke "probe-back" (i32.const 1)) (i32.const 0))
(assert_return (invoke "probe-back" (i32.const 2)) (i32.const 2))
(assert_return (invoke "probe-back" (i32.const 5)) (i32.const 2))
(assert_trap (invoke "probe-back" (i32.const -2147483648)) "unreachable")
(assert_trap (invoke "probe-back" (i32.const -1)) "unreachable")
(assert_trap (invoke "probe-back" (i32.const 6)) "unreachable")
(assert_trap (invoke "probe-back" (i32.const 2147483647)) "unreachable")

(assert_return (invoke "probe-index" (i32.const 5)) (i32.const 5))
(assert_trap (invoke "probe-index" (i32.const -2147483648)) "unreachable")
(assert_trap (invoke "probe-index" (i32.const -1)) "unreachable")
(assert_trap (invoke "probe-index" (i32.const 6)) "unreachable")
(assert_trap (invoke "probe-index" (i32.const 2147483647)) "unreachable")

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
