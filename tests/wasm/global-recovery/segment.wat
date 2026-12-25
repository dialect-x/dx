(module
  (type $read (func (result i32)))
  (memory $heap 1)
  (table $slots 2 funcref)
  (func $value (result i32) i32.const 2)
  (data $prefix (i32.const 0) "A")
  (data $payload "B")
  (data $value "C")
  (elem $initial (i32.const 0) func $value)
  (elem $entries func $value)
  (elem $payload func $value)
  (func (export "run") (result i32)
    i32.const 1 i32.const 0 i32.const 1 memory.init $payload
    i32.const 1 i32.const 0 i32.const 1 table.init $entries
    data.drop $payload elem.drop $entries data.drop $value elem.drop $payload
    i32.const 0 i32.load16_u i32.const 1 call_indirect (type $read) i32.add)
  (func (export "retry") i32.const 1 i32.const 0 i32.const 1 table.init $entries))
