(module
  (global $cell (mut i32) (i32.const 3))
  (global $other (@name "cell") (mut i32) (i32.const 7))
  (tag $signal (@name "cell") (param i32))
  (export "signal" (tag $signal))
  (func (export "fire") (param $cell i32) (param $tag0 i32)
    local.get $cell global.set $other
    global.get $cell global.get $other i32.add local.get $tag0 i32.add throw $signal))
