;; Replace the client table entry without passing through its import wrapper.
(module
  @signature@
  (import "api" "slots" (table 1 funcref))
  (import "p" "split" (func $raw (type $split)))
  (elem (i32.const 0) $raw))
