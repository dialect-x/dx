(module
  (type (array i32)) (type $tree (array (mut (ref null $tree))))
  (import "make" "make" (func $make (param i32) (result (ref $tree))))
  (import "put" "put" (func $put (param (ref $tree) (ref null $tree))))
  (import "head" "head" (func $head (param (ref $tree)) (result (ref null $tree))))
  (func (export "cycle") (result i32) (local (ref $tree))
    i32.const 1 call $make local.tee 0 local.get 0 call $put
    local.get 0 call $head local.get 0 ref.eq))
