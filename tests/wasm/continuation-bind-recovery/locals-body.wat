  (func (export "saved") (type $empty) (local $k (ref $two)) (local $bound (ref null $one))
    i32.const 2 i32.const 4 ref.func $digits cont.new $two local.set $k
    local.get $k cont.bind $two $one local.tee $bound drop local.get $bound resume $one)
  (func (export "branch") (type $empty) (local $k (ref $two))
    ref.func $digits cont.new $two local.set $k
    i32.const 4 i32.const 2
    block (result (ref $two)) local.get $k end resume $two)
  (type $same (cont $binary))
  (func (export "present") (type $empty) (local $k (ref null $two))
    ref.func $digits cont.new $two local.set $k
    i32.const 4 i32.const 2
    block (result (ref $two))
      ref.null $same br_on_non_null 0
      local.get $k br_on_non_null 0 unreachable
    end resume $two)
  (func (export "choice") (type $empty) (local $k (ref $two))
    ref.func $digits cont.new $two local.set $k
    i32.const 4 i32.const 2 local.get $k ref.null $two i32.const 1
    select (result (ref null $two)) resume $two)
  (func (export "alias") (type $empty) (local $k (ref $two)) (local $other (ref $two))
    ref.func $digits cont.new $two local.tee $k local.set $other
    i32.const 4 i32.const 2 local.get $k resume $two drop
    i32.const 1 i32.const 2 local.get $other resume $two)
  (func (export "default") (type $empty) (local (ref null $zero))
    local.get 0 ref.is_null)
  (func (export "unset") (type $empty) (local (ref null $zero))
    local.get 0 resume $zero)
  (func (export "reset") (type $empty) (local (ref null $zero))
    ref.null $zero local.set 0 local.get 0 resume $zero)
  (func (export "directnull") (type $empty)
    ref.null nocont resume $zero)
