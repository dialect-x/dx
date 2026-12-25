(module
  (type $point (struct (field i32)))
  (type $step (func (param (ref $point)) (result i32)))
  (type $k (cont $step))
  (import "host" "slot" (global $slot (mut (ref null $k))))
  (func $read (type $step) local.get 0 struct.get $point 0)
  (elem declare func $read)
  (func (export "run") (result i32)
    global.get $slot ref.is_null
    ref.func $read cont.new $k global.set $slot
    i32.const 41 struct.new $point global.get $slot resume $k i32.add))
