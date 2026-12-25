(module
  (func $helper (result i32) i32.const 1)
  (func (export "update") (param $arg i32) (result i32)
    (local $old i32) (local $dup (@name "arg") i32)
    (local $v3 i32) (local $helper i32) (local $zero i32)
    local.get $arg local.set $old
    local.get $old i32.const 3 local.tee $old i32.add
    local.get $arg local.set $dup i32.const 7 local.set $v3 call $helper local.set $helper
    local.get $dup i32.add local.get $v3 i32.add local.get $helper i32.add local.get $zero i32.add)
  (func (export "branch") (param $flag i32) (result i32) (local $score i32)
    i32.const 6 local.set $score local.get $score
    local.get $flag if i32.const 4 local.set $score end
    local.get $score i32.sub)
  (func (export "wide") (result i64) (local $wideZero i64) local.get $wideZero)
  (func (export "empty") (result i32) (local $node eqref) local.get $node ref.is_null))
