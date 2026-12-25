(module
  (rec
    (type $parent (sub (func (result (ref null $base)))))
    (type $child (sub $parent (func (result (ref null $task)))))
    (type $work (sub (func (param i32) (result (ref null $task)))))
    (type $base (sub (cont $parent)))
    (type $task (sub $base (cont $child))))
  (type $start (cont $work))
  (type $finish (cont $parent))
  (import "host" "bind" (func $bind (param (ref $start)) (result (ref $finish))))
  (global $total (mut i32) i32.const 0)
  (func $add (type $child)
    global.get $total i32.const 1 i32.add global.set $total ref.null $task)
  (func $make (type $work)
    local.get 0 global.set $total ref.func $add cont.new $task)
  (elem declare func $add $make)
  (func (export "run") (result i32)
    ref.func $make cont.new $start call $bind resume $finish resume $base
    ref.is_null global.get $total i32.add))
