(module
  (type $start (func (result i32)))
  (type $reply (func (param i64 f32 i32) (result i32)))
  (type $k (cont $start)) (type $r (cont $reply))
  (import "worker" "ask" (tag $ask (param i32) (result i64 f32 i32)))
  (import "worker" "work" (func $work (type $start)))
  (elem declare func $work)
  (func (export "answer") (result i32) (local $rest (ref $r))
    block $caught (result i32 (ref $r))
      ref.func $work cont.new $k resume $k (on $ask $caught) return
    end
    local.set $rest i64.extend_i32_s f32.const 3 i32.const 2
    local.get $rest resume $r))
