(module
  (type $start (func (result i32)))
  (type $reply (func (param i64) (result i32)))
  (type $k (cont $start)) (type $r (cont $reply))
  (import "worker" "ask" (tag $ask (param i32 i64) (result i64)))
  (import "worker" "pause" (tag $pause))
  (import "worker" "work" (func $work (type $start)))
  (import "worker" "wait" (func $wait (type $start)))
  (elem declare func $work $wait)
  (func (export "answer") (result i32) (local $rest (ref $r)) (local $last i64)
    block $caught (result i32 i64 (ref $r))
      ref.func $work cont.new $k resume $k (on $ask $caught) return
    end
    local.set $rest local.set $last i64.extend_i32_s i64.const 10 i64.mul
    local.get $last i64.add local.get $rest resume $r)
  (func (export "continue") (result i32)
    block $caught (result (ref $k))
      ref.func $wait cont.new $k resume $k (on $pause $caught) return
    end
    resume $k i32.const 1 i32.add))
