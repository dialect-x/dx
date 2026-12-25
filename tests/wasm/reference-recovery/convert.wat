(module
  (type $holder (struct (field anyref)))
  (global $item (mut (ref null $holder)) (ref.null $holder))
  (func (export "store") (param externref)
    local.get 0 any.convert_extern struct.new $holder global.set $item)
  (func (export "load") (result externref)
    global.get $item struct.get $holder 0 extern.convert_any))
