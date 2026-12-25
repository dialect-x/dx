(module
  (rec (type $f (func (result i32))) (type (struct)))
  (rec (type $job (func (result i32))) (type (struct (field (ref $f)) (field (ref $job)))))
  (func $answer (type $job) i32.const 42)
  (global (export "slot") (ref $job) (ref.func $answer)))
