(module
  (type $start (func (param i32) (result i32)))
  (type $reply (func (param i64) (result i32)))
  (type $k (cont $start)) (type $r (cont $reply))
  (tag $first (result i64)) (tag $second (result i64))
  (func $work (type $start)
    local.get 0 i32.eqz if i32.const 7 return end
    local.get 0 i32.const 1 i32.eq
    if (result i64) suspend $first else suspend $second end
    i32.wrap_i64 i32.const 1 i32.add)
  (elem declare func $work)
  (func $dispatch (type $start)
    i64.const 41
    block $outer (result (ref $r))
      i64.const 20
      block $inner (result (ref $r))
        local.get 0 ref.func $work cont.new $k
        resume $k (on $first $inner) (on $second $outer) (on $first $outer) return
      end
      resume $r return
    end
    resume $r)
  (func (export "plain") (result i32) i32.const 0 call $dispatch)
  (func (export "inner") (result i32) i32.const 1 call $dispatch)
  (func (export "outer") (result i32) i32.const 2 call $dispatch))
