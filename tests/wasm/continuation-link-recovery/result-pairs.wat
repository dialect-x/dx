;; An outer block widens a continuation beside a number without running it.
(module
  (type $f (func (result i32)))
  (type $k (cont $f))
  (func (export "typed") (param nullcontref) (result i32 (ref null $k))
    (block (result i32 (ref null $k)) (block (result i32 nullcontref) i32.const 7 local.get 0)))
  (func (export "empty") (param nullcontref) (result i32 contref)
    (block (result i32 contref) (block (result i32 nullcontref) i32.const 7 local.get 0)))
  (func (export "erased") (param (ref null $k)) (result i32 contref)
    (block (result i32 contref) (block (result i32 (ref null $k)) i32.const 7 local.get 0))))
