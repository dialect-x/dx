source "$work/recovery.sh"
build_checker
inspect() {
  local name=$1
  shift
  "${engine[@]}" --dir "$work::." "$work/check.wasm" "$name.wasm" "$@"
}

cp "$fixtures/cell.dx" "$work/"
compile_fixture cell.dx std/*.dx >"$work/cell.wasm"
wasm-tools parse "$fixtures/nested.wat" -o "$work/nested.wasm"
for name in cell nested; do
  recover_source "$name" "$name-run" run
  recover_source "$name" "$name-all"
done

heaps=(structref eqref anyref)
for heap in "${heaps[@]}"; do
  wasm-tools parse - -o "$work/$heap.wasm" <<WAT
(module (type \$row (struct (field i32)))
  (global (export "row") $heap (struct.new_default \$row)))
WAT
  recover_source "$heap" "$heap-row" row
done

wasm-tools parse - -o "$work/skipped.wasm" <<'WAT'
(module
  (type $box (struct (field funcref)))
  (func $callback)
  (global (ref $box) (struct.new $box (ref.func $callback)))
  (global (export "answer") i32 (i32.const 42)))
WAT
recover_source skipped answer answer
if grep -E 'ref/func|fn/private' "$work/answer.dx"; then exit 1; fi
for module in numeric edit; do
  wasm-tools parse "$fixtures/$module.wat" -o "$work/$module.wasm"
  wasm-tools validate "$work/$module.wasm"
  recover_source "$module" "$module-all"
  test "$(grep -Fo '(struct/private ' "$work/$module-all.dx" | wc -l)" -eq 2
done
recover_source numeric numeric-order order
test "$(grep -Fo '(struct/private ' "$work/numeric-order.dx" | wc -l)" -eq 1
grep -Fq '(field1 i64/T)' "$work/numeric-order.dx"
grep -Fq '(field4 v128/T)' "$work/numeric-order.dx"
grep -Fq '(mut field0 i32/T)' "$work/edit-all.dx"
compile_recovered cell-run cell-all nested-run nested-all "${heaps[@]/%/-row}" answer \
  numeric-all numeric-order edit-all

{
  for module in cell cell-run cell-all; do
    inspect "$module" run
    echo '(module (global (export "seed") i32 (i32.const 39))) (register "env")'
    binary_module "$module" '$first'
    binary_module "$module" '$second'
    cat <<'WAST'
(assert_return (invoke $first "run") (i32.const 42))
(assert_return (invoke $first "run") (i32.const 44))
(assert_return (invoke $second "run") (i32.const 42))
(module (global (export "seed") i32 (i32.const 7))) (register "env")
WAST
    binary_module "$module"
    echo '(assert_return (invoke "run") (i32.const 10))'
  done
  for module in nested nested-all nested-run; do
    binary_module "$module"
    echo '(assert_return (invoke "run") (i32.const 42))'
    if [[ $module == nested-run ]]; then
      inspect "$module" run
    else
      inspect "$module" pair run bits
      cat "$fixtures/nested.wast"
    fi
  done
  for heap in "${heaps[@]}"; do
    for module in "$heap" "$heap-row"; do
      inspect "$module" row
      binary_module "$module"
      cat <<WAST
(register "subject")
(module
  (type \$row (struct (field i32)))
  (import "subject" "row" (global $heap))
  (func (export "read") (result i32) global.get 0 ref.cast (ref \$row) struct.get \$row 0))
(assert_return (invoke "read") (i32.const 0))
WAST
    done
  done
  cat "$fixtures/tick.wast"
  for module in numeric numeric-all numeric-order; do
    binary_module "$module"
    cat <<'WAST'
(invoke $ticks "reset")
(assert_return (invoke "order") (i32.const 41))
(assert_return (get $ticks "count") (i32.const 5))
(invoke $ticks "reset")
WAST
    if [[ $module != numeric-order ]]; then cat "$fixtures/numeric.wast"; fi
  done
  for module in edit edit-all; do
    binary_module "$module"
    cat "$fixtures/edit.wast"
  done
  inspect answer answer
  binary_module answer
  echo '(assert_return (get "answer") (i32.const 42))'
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y "$work/check.wast"

while IFS='|' read -r name input; do
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module (type \$s (struct (field i32)))
  (global (mut i32) (i32.const 1))
  (global (export "bad") (ref \$s) $input struct.new \$s))
WAT
  reject_recovery "$name" bad
  echo 'unsupported global type at index 1' | cmp - "$work/$name.err"
done <<'WAT'
wide|i64.const 1
extra|i32.const 1 i32.const 2
missing|
mutable|global.get 0
self|global.get 1
WAT

index=0
while IFS='|' read -r message body; do
  name="invalid-$index"
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module (type (struct (field i32))) (type (struct (field f32))) (type (struct (field (mut i32))))
  (func (export "bad") (result i32) $body))
WAT
  reject_recovery "$name" bad
  echo "$message" | cmp - "$work/$name.err"
  index=$((index + 1))
done <"$fixtures/invalid.txt"
