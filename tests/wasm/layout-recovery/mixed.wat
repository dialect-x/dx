(module (rec) (type $u (array (mut i16)))
  (rec
    (type $baseN (sub (struct)))
    (type $leftN (sub final $baseN (struct (field i32))))
    (type $rightN (sub final $baseN (struct (field i32))))
    (type $markerN (func (param f64 i64))))
  (rec
    (type $baseA (sub (struct)))
    (type $leftA (sub final $baseA (struct (field (ref $u)))))
    (type $rightA (sub final $baseA (struct (field (ref $u)))))
    (type $markerA (func (param f64 i64))))
  (rec)
  (rec
    (type $baseB (sub (struct)))
    (type $leftB (sub final $baseB (struct (field (ref $u)))))
    (type $rightB (sub final $baseB (struct (field (ref $u)))))
    (type $markerB (func (param f64 i64))))
  (rec
    (type $baseC (sub (struct)))
    (type $leftC (sub final $baseC (struct (field (ref $u)))))
    (type $rightC (sub final $baseC (struct (field (ref $u)))))
    (type $markerC (func (param f64 f32))))
  ;; extra
  (func $scalar (result (ref $baseN)) i32.const 7 struct.new $leftN)
  (func (export "numeric") (result i32) call $scalar ref.cast (ref $leftN) struct.get $leftN 0)
  (func $make (param i32) (result (ref $baseA))
    local.get 0 if (result (ref $baseA))
      local.get 0 array.new_fixed $u 1 struct.new $leftA
    else local.get 0 array.new_fixed $u 1 struct.new $rightA end)
  (func (export "probe") (param i32) (result i32)
    local.get 0 call $make ref.test (ref $leftB)
    local.get 0 call $make ref.test (ref $leftC) i32.const 10 i32.mul i32.add
    ;; after
  ))
