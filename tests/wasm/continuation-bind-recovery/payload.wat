(module
  (type $start (func (result i32)))
  (type $reply (func (param i64) (result i32)))
  (type $k (cont $start)) (type $r (cont $reply))
  (tag $ask (param i32) (result i64))
  (func $work (type $start)
    i32.const 40 suspend $ask i32.wrap_i64 i32.const 1 i32.add)
  (elem declare func $work)
  (func (export "answer") (result i32) (local $rest (ref $r))
    block $caught (result i32 (ref $r))
      ref.func $work cont.new $k resume $k (on $ask $caught) return
    end
    local.set $rest i64.extend_i32_s i64.const 1 i64.add
    local.get $rest resume $r)
  (func (export "twice") (result i32) (local $rest (ref $r))
    block $caught (result i32 (ref $r))
      ref.func $work cont.new $k resume $k (on $ask $caught) return
    end
    local.set $rest i64.extend_i32_s local.get $rest resume $r drop
    i64.const 0 local.get $rest resume $r))
