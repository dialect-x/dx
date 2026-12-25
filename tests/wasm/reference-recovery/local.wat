(module
  (func (export "choose") (param eqref i32) (result eqref)
    (local $saved eqref)
    local.get 1 if local.get 0 local.set $saved end
    local.get $saved
    ref.null none local.set $saved)
  (func (export "pick") (param eqref i32) (result eqref)
    local.get 0 ref.null none local.get 1 select (result eqref))
  (func (export "tee") (param eqref) (result eqref)
    (local $saved eqref)
    local.get 0 local.tee $saved
    local.get $saved local.get 0 ref.eq i32.eqz if unreachable end
    ref.null none local.set $saved))
