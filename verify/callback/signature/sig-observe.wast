(module
  @actual@
  @expected@
  @invoke@
  @use@
  (rec (type $test (func (param funcref) (result i32))) (type (func (param i32 i64))))
  (import "direct" "direct" (func $direct (type $actual)))
  (import "p" "factory" (func $factory (result (ref $expected))))
  (import "p" "inferred" (func $inferred (result (ref $expected))))
  (import "client" "use" (func $use (type $use)))
  (import "client" "accepts" (func $accepts (type $test)))
  (import "client" "optional" (func $optional (param funcref) (result (ref null $expected))))
  (import "client" "recover" (func $recover (param funcref) (result (ref $expected))))
  (import "client" "invoke" (func $invoke (type $invoke)))
  @table@
  (elem declare func $direct)
  (func (export "inferred") (result i32) (call $use (call $inferred)))
  (func (export "accepts") (result i32) (call $accepts (ref.func $direct)))
  (func (export "optional") (drop (call $optional (ref.func $direct))))
  (func (export "recover") (drop (call $recover (ref.func $direct))))
  (func (export "invoke") (result i32) (call $invoke (ref.func $direct)))
  (func (export "install") (table.set (i32.const 0) (ref.func $direct)))
  (func (export "populate") (table.set (i32.const 0) (call $factory))))
