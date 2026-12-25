(module
  (type $f (func))
  (type $k (cont $f))
  (type $wide (func (param (ref func))))
  (type $narrow (func (param (ref $f))))
  (type $in (cont $wide)) (type $out (cont $narrow))
  (tag $ask (param (ref $in)) (result (ref func)))
  (func (export "bad") (param (ref $k))
    block (result (ref $out) (ref $out))
      local.get 0 resume $k (on $ask 0) return
    end drop drop))
