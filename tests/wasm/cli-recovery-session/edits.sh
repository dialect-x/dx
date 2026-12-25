# A null byte cannot travel in a positional argument.
wasm-tools parse - -o "$work/escaped.wasm" <<'WAT'
(module (func (export "🙂\22\5c\00\1f\7fend") (result i32) i32.const 42))
WAT
./dx recover --compiler "$selected" --exports-json '["🙂\"\\\u0000\u001f\u007fend"]' "$work/escaped.wasm" >"$work/escaped.dx"
grep -Fq '"🙂\u0022\u005c\u0000\u001f\u007fend"' "$work/escaped.dx"
compile_edit escaped
binary_module escaped-rebuilt >"$work/check.wast"
cat >>"$work/check.wast" <<'WAST'
(assert_return (invoke "🙂\22\5c\00\1f\7fend") (i32.const 42))
WAST

source "$fixtures/private.sh"
source "$fixtures/groups.sh"
source "$fixtures/fields.sh"
source "$fixtures/globals.sh"
source "$fixtures/vectors.sh"
source "$fixtures/reference.sh"

wasm-tools parse - -o "$work/record.wasm" <<'WAT'
(module (type $s (struct (field i32))) (func (export "run") (result i32) i32.const 42 struct.new $s struct.get $s 0))
WAT
recover_edit record run
binary_module record-rebuilt >>"$work/check.wast"
echo '(assert_return (invoke "run") (i32.const 42))' >>"$work/check.wast"

wasm-tools parse - -o "$work/vector.wasm" <<'WAT'
(module (type $a (array (mut v128))) (data $seed "xabcdefghijklmnop")
  (func (export "load") (result i32)
    i32.const 1 i32.const 1 array.new_data $a $seed
    i32.const 0 array.get $a i32x4.extract_lane 3))
WAT
recover_edit vector load
binary_module vector-rebuilt >>"$work/check.wast"
echo '(assert_return (invoke "load") (i32.const 0x706f6e6d))' >>"$work/check.wast"

wasm-tools parse - -o "$work/hook.wasm" <<'WAT'
(module (type $buf (array (mut i8))) (type $hooks (array (mut funcref)))
  (func $read (result i32) i32.const 511 array.new_fixed $buf 1 i32.const 0 array.get_s $buf)
  (elem $entries func $read)
  (func (export "hook") (result funcref)
    i32.const 0 i32.const 1 array.new_elem $hooks $entries i32.const 0 array.get $hooks))
WAT
recover_edit hook hook
grep -Fq byte-array/literal "$work/hook.dx"
binary_module hook-rebuilt >>"$work/check.wast"
cat >>"$work/check.wast" <<'WAST'
(register "hook")
(module
  (type $read (func (result i32)))
  (import "hook" "hook" (func $hook (result funcref)))
  (func (export "read") (result i32) call $hook ref.cast (ref $read) call_ref $read))
(assert_return (invoke "read") (i32.const -1))
WAST

wasm-tools parse - -o "$work/hooks.wasm" <<'WAT'
(module
  (type $step (func (param i32) (result i32)))
  (type $hooks (array (mut (ref null $step))))
  (func $inc (type $step) local.get 0 i32.const 1 i32.add)
  (elem $entries (ref null $step) (ref.func $inc) (ref.null $step))
  (func (export "hooks") (result (ref $hooks))
    i32.const 0 i32.const 2 array.new_elem $hooks $entries)
  (func (export "use") (param (ref $hooks) i32) (result i32)
    i32.const 41 local.get 0 local.get 1 array.get $hooks call_ref $step))
WAT
recover_edit hooks hooks use
binary_module hooks-rebuilt >>"$work/check.wast"
cat "$fixtures/hooks.wast" >>"$work/check.wast"

wasm-tools parse - -o "$work/slots.wasm" <<'WAT'
(module
  (type $step (func (param i32) (result i32)))
  (table $slots (export "slots") 2 (ref null $step))
  (func $double (type $step) local.get 0 i32.const 2 i32.mul)
  (elem (table $slots) (i32.const 0) (ref $step) (ref.func $double))
  (func (export "run") (param i32) (result i32)
    i32.const 21 local.get 0 table.get $slots call_ref $step))
WAT
recover_edit slots slots run
binary_module slots-rebuilt '$slots' >>"$work/check.wast"
cat "$fixtures/slots.wast" >>"$work/check.wast"

wasm-tools parse - -o "$work/copy.wasm" <<'WAT'
(module
  (type $src (array (mut (ref i31))))
  (type $dst (array (mut eqref)))
  (func (export "copy") (param i32) (result eqref) (local (ref $dst))
    i32.const 2 array.new_default $dst local.tee 1 i32.const 1
    i32.const 42 ref.i31 array.new_fixed $src 1 i32.const 0 i32.const 1 array.copy $dst $src
    local.get 1 local.get 0 array.get $dst))
WAT
recover_edit copy copy
binary_module copy-rebuilt >>"$work/check.wast"
cat >>"$work/check.wast" <<'WAST'
(register "copy")
(assert_trap (invoke "copy" (i32.const 2)) "out of bounds array access")
(module
  (import "copy" "copy" (func $copy (param i32) (result eqref)))
  (func (export "empty") (result i32) i32.const 0 call $copy ref.is_null)
  (func (export "value") (result i32) i32.const 1 call $copy ref.cast (ref i31) i31.get_s))
(assert_return (invoke "empty") (i32.const 1))
(assert_return (invoke "value") (i32.const 42))
WAST

wasm-tools parse - -o "$work/packed.wasm" <<'WAT'
(module (type $s (struct (field i8)))
  (func (export "run") (result i32) i32.const 298 struct.new $s struct.get_u $s 0))
WAT
recover_edit packed run
grep -Fq ':packed 8' "$work/packed.dx"
binary_module packed-rebuilt >>"$work/check.wast"
echo '(assert_return (invoke "run") (i32.const 42))' >>"$work/check.wast"
