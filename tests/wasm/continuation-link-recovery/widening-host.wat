(module
  (rec
    (type $parent (sub (func (result (ref null $base)))))
    (type $child (sub $parent (func (result (ref null $task)))))
    (type $work (sub (func (param i32) (result (ref null $task)))))
    (type $base (sub (cont $parent)))
    (type $task (sub $base (cont $child))))
  (type $start (cont $work))
  (type $finish (cont $parent))
  (func (export "bind") (param (ref $start)) (result (ref $finish))
    i32.const 40 local.get 0 cont.bind $start $finish))
