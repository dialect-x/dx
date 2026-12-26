(module
  (type $bytes (array (mut i8)))
  ;; The second member of the recursion group tags the reader's boolean result.
  (rec
    (type $groups (func (param (ref $bytes)) (result i32)))
    (type (func (param i32 i64))))
  (import "reader" "scanGroups" (func $scan (type $groups)))
  ;; Forward the unnormalized status so a noncanonical true cannot pass.
  (func (export "scan") (param (ref $bytes)) (result i32)
    local.get 0
    call $scan))
