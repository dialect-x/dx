(module
  (type $f (func (result i32)))
  (type $source (func (result i32 (ref $f) i64)))
  (type $target (func (param i64 (ref $f) i32) (result i32 (ref func) i64)))
  (type $job (cont $source))
  (type $reply (cont $target))
  (tag $ask (param i32) (result i64 (ref func) i32))
  (func $answer (type $f) i32.const 40)
  (func $work (type $source) (local i32) (local (ref $f))
    i32.const 3 suspend $ask local.set 0 ref.cast (ref $f) local.set 1
    i32.wrap_i64 local.get 0 i32.sub local.get 1 i64.const 7)
  (elem declare func $answer $work)
  (func (export "run") (result i32) (local (ref $reply))
    block $captured (result i32 (ref $reply))
      ref.func $work cont.new $job resume $job (on $ask $captured) drop drop return
    end
    local.set 0 i64.extend_i32_s ref.func $answer i32.const 1 local.get 0
    resume $reply drop ref.cast (ref $f) call_ref $f i32.add))
