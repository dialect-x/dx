(module
  (type $step (func (result i32)))
  (type $base (sub (cont $step)))
  (type $mid (sub $base (cont $step)))
  (type $leaf (sub final $mid (cont $step)))
  (type $parents (array (mut (ref null $base))))
  (type $children (array (ref null $leaf)))
  (global $seed (ref null $leaf) ref.null $leaf)
  (global $slot (mut (ref null $base)) global.get $seed)
  (table $to 1 (ref null $base))
  (table $from 1 (ref null $leaf))
  (elem (i32.const 0) (ref null $mid) (global.get $seed))
  (elem $items (ref null $leaf) (global.get $seed))
  (func $work (type $step) i32.const 21) (elem declare func $work)
  (func (export "run") (result i32) (local $dst (ref $parents))
    i32.const 0 i32.const 1 array.new_elem $parents $items local.set $dst
    local.get $dst i32.const 0 i32.const 0 i32.const 1 array.init_elem $parents $items
    i32.const 0 i32.const 0 i32.const 1 table.init $to $items
    i32.const 0 ref.func $work cont.new $leaf table.set $from
    i32.const 0 i32.const 0 i32.const 1 table.copy $to $from
    local.get $dst i32.const 0
    ref.func $work cont.new $leaf array.new_fixed $children 1
    i32.const 0 i32.const 1 array.copy $parents $children
    global.get $slot ref.is_null
    if (result i32)
      i32.const 0 table.get $to resume $base
      local.get $dst i32.const 0 array.get $parents resume $base
      i32.add
    else i32.const 0 end))
