(module (rec
  (type $root (sub (struct (field (mut (ref null $leaf))))))
  (type $leaf (sub final $root (struct (field (mut (ref null $leaf))) (field i32))))) (rec
  (type $base (sub (struct (field (mut (ref null $copy))))))
  (type $copy (sub final $base (struct (field (mut (ref null $copy))) (field i32)))))
  (func (export "make") (param i32) (result (ref $leaf))
    ref.null $leaf local.get 0 struct.new $leaf)
  (func (export "link") (param (ref $base) (ref $copy))
    local.get 0 local.get 1 struct.set $base 0)
  (func (export "next") (param (ref $leaf)) (result (ref null $leaf))
    local.get 0 struct.get $leaf 0))
