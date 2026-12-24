(module $host
  ;; Preserve the dX signatures for boolean result and parameter positions.
  (rec
    (type $reply (func (param i32) (result i32 i64 i32 i32 i32)))
    (type (func (param i32 i64 i32 i64 i32 i64))))
  (rec
    (type $record (func (param i32 i64 i32 i32 i32)))
    (type (func (param i64 i32 i64 i32 i64))))
  (import "trace" "mark" (func $mark (param i32) (result i32)))
  (import "checks" "record" (func $verify (param i32 i64 i32 i32 i32) (result i32)))
  (table (export "slots") 1 funcref)
  (elem declare func $raw)
  (func $raw (type $reply)
    local.get 0 i32.eqz if unreachable end
    i32.const -7 i64.const 4294967297 i32.const 0 local.get 0 i32.const 9)
  (func (export "supply") (type $reply)
    i32.const -2 call $mark drop
    local.get 0 call $raw)
  (func (export "index") (result i32)
    i32.const -1 call $mark drop
    i32.const 0 ref.null func table.set
    i32.const 0)
  (func (export "argument") (param i32) (result i32)
    local.get 0 call $mark
    i32.const 0 ref.func $raw table.set)
  (func (export "record") (type $record)
    local.get 0 local.get 1 local.get 2 local.get 3 local.get 4 call $verify drop))
(register "host" $host)
