(module
  (type $start (func (result i32 i64)))
  (type $reply (func (param i32) (result i32 i64)))
  (type $k (cont $start)) (type $rest (cont $reply))
  (tag $pause (param i32) (result i32))
  (global $count (mut i32) (i32.const 0))
  (func $work (type $start)
    i32.const 44 suspend $pause
    global.get $count i32.const 1 i32.add global.set $count
    i64.const 3)
  (elem declare func $work)
  (func (export "finish") (result i32) (local $saved (ref $rest))
    block $caught (result i32 (ref $rest))
      ref.func $work cont.new $k resume $k (on $pause $caught)
      i32.wrap_i64 i32.sub return
    end
    local.set $saved
    i32.const 2 i32.sub global.get $count i32.sub)
  (func (export "continue") (result i32) (local $saved (ref $rest))
    block $caught (result i32 (ref $rest))
      ref.func $work cont.new $k resume $k (on $pause $caught)
      i32.wrap_i64 i32.sub return
    end
    local.set $saved
    local.get $saved resume $rest
    i32.wrap_i64 i32.sub global.get $count i32.add)
  (func (export "reuse") (result i32) (local $saved (ref $rest))
    block $caught (result i32 (ref $rest))
      ref.func $work cont.new $k resume $k (on $pause $caught)
      i32.wrap_i64 i32.sub return
    end
    local.set $saved
    local.get $saved resume $rest drop drop
    i32.const 0 local.get $saved resume $rest drop))
