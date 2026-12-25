# Equivalent recursion groups share a signature only at corresponding slots.
wasm-tools parse - -o "$work/siblings.wasm" <<'WAT'
(module
  (rec (type $s (struct (field i32))) (type $t (struct (field i32))))
  (rec (type $a (struct (field i32))) (type $b (struct (field i32))))
  (type $f (func (result (ref null $a))))
  (func $same (result (ref null $s)) i32.const 42 struct.new $s)
  (func $other (result (ref null $t)) i32.const -1 struct.new $t)
  (table 2 funcref) (elem (i32.const 0) func $same $other)
  (func (export "run") (param i32) (result i32)
    local.get 0 call_indirect (type $f) struct.get $s 0))
WAT
recover_module siblings merged run
[[ $(grep -Fo ':wasm/structural' "$work/merged.dx" | wc -l) -eq 2 ]]
[[ $(grep -Fo '(wasm/rec ' "$work/merged.dx" | wc -l) -eq 1 ]]
for module in siblings merged; do
  binary_module "$module"
  echo '(assert_return (invoke "run" (i32.const 0)) (i32.const 42))'
  echo '(assert_trap (invoke "run" (i32.const 1)) "indirect call type mismatch")'
done >>"$work/check.wast"

# This signature is valid Wasm but the reader cannot recover its mutable record.
wasm-tools parse - -o "$work/mutable.wasm" <<'WAT'
(module
  (type $s (struct (field (mut i32))))
  (type $f (func (result (ref null $s))))
  (table 1 funcref)
  (func (export "run") i32.const 0 call_indirect (type $f) drop))
WAT
wasm-tools validate "$work/mutable.wasm"
status=0
"${engine[@]}" "$work/recover.wasm" run <"$work/mutable.wasm" >"$work/mutable.out" 2>"$work/mutable.err" || status=$?
[[ $status == 1 && ! -s $work/mutable.out ]]
printf 'unsupported call target or signature at index 1\n' | cmp - "$work/mutable.err"
