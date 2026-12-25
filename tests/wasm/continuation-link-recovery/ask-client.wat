(module
  (rec (type (func (param i32) (result i32)))
    (type $query (func (param i32) (result i32))))
  (type $work (func (result i32)))
  (type $job (cont $work))
  (type $reply (func (param i32) (result i32)))
  (type $rest (cont $reply))
  (import "host" "ask" (tag $ask (type $query)))
  (func $worker (type $work) i32.const 41 suspend $ask)
  (elem declare func $worker)
  (func (export "run") (result i32) (local $k (ref null $rest))
    block $answer (result i32 (ref $rest))
      ref.func $worker cont.new $job resume $job (on $ask $answer) return
    end
    local.set $k i32.const 1 i32.add local.get $k resume $rest))
