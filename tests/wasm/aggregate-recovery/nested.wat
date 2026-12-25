(module
  (type $box (array anyref))
  (import "env" "seed" (global $seed externref))
  (global $g (ref extern) (extern.convert_any
    (array.new_fixed $box 1 (any.convert_extern (global.get $seed)))))
  (func (export "get") (result externref)
    global.get $g any.convert_extern ref.cast (ref $box)
    i32.const 0 array.get $box extern.convert_any))
