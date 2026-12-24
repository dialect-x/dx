;; Plain modules retain both unused imports even though commands prune them.
(module
  (rec
    (type $many (func (result i32 i64 i32 i32)))
    (type (func (param i64 i32 i64 i32))))
  (func (export "many") (type $many) unreachable)
  (func (export "lost") (result i32) unreachable))
(register "unreachable")

(module
  ;; Keep the native boolean signatures while passing noncanonical integers to the client.
  (rec
    (type $read (func (param i32 i32) (result i32 i64 i32 i32)))
    (type (func (param i64 i32 i64 i32 i64 i32))))
  (rec
    (type $flag (func (param i32) (result i32)))
    (type (func (param i64 i64))))
  (import "trace" "mark" (func $log (param i32) (result i32)))
  (func (export "mark") i32.const -1 call $log drop)
  (func (export "flag") (type $flag)
    local.get 0 call $log
    if (result i32) i32.const -5 else i32.const 0 end)
  (func (export "read") (type $read)
    local.get 0 call $log drop
    local.get 1 call $log drop
    i32.const -7 i64.const 40
    local.get 1 if (result i32) i32.const 9 else i32.const 0 end
    local.get 1))
(register "host")
