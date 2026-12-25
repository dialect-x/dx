(module
  (type $bytes (array (mut i8)))
  (type $words (array i16))
  (type $floats (array (mut f64)))
  (global $zeros (ref $bytes) i32.const 3 array.new_default $bytes)
  (global $items (ref $words) i32.const 65578 i32.const 99 array.new_fixed $words 2)
  (global $bits (export "bits") arrayref f64.const -0 i32.const 2 array.new $floats)
  (func (export "read") (result i32)
    global.get $zeros i32.const 2 array.get_u $bytes
    global.get $items i32.const 0 array.get_u $words i32.add))
