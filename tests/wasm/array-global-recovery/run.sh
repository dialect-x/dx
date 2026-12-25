source "$work/recovery.sh"
build_checker
cp "$fixtures/row.dx" "$work/"
# A nonuniform literal in an initializer must remain a constant expression.
cat >"$work/fixed.dx" <<'DX'
(global items byte-array/T (byte-array/literal 64 65 66 67 68 69 70))
(fn last [] i32/T (byte-array/get (global/get items) 6))
DX
for family in words bytes; do
  for size in full over; do
    "${engine[@]}" "$work/check.wasm" "$family" "$size" >"$work/$family-$size.dx"
  done
  reject_fixture 'initializer array literal exceeds 10000 elements' "$family-over.dx" std/*.dx
done
compile_recovered fixed words-full bytes-full row
recover_source fixed fixed-last last
recover_source words-full words-size size
recover_source bytes-full bytes-size size
recover_source row row-run run
recover_source row row-all
wasm-tools parse "$fixtures/packed.wat" -o "$work/packed.wasm"
recover_source packed packed-all
recover_source packed packed-read read
compile_recovered fixed-last words-size bytes-size row-run row-all packed-all packed-read

{
  for module in fixed fixed-last; do
    binary_module "$module"
    echo '(assert_return (invoke "last") (i32.const 70))'
  done
  for module in words-full words-size bytes-full bytes-size; do
    binary_module "$module"
    echo '(assert_return (invoke "size") (i32.const 10000))'
  done
  for module in row row-run row-all; do
    echo '(module (global (export "seed") i32 (i32.const 19))) (register "env")'
    binary_module "$module" '$first'
    binary_module "$module" '$second'
    cat <<'WAST'
(assert_return (invoke $first "run") (i32.const 42))
(assert_return (invoke $first "run") (i32.const 46))
(assert_return (invoke $second "run") (i32.const 42))
(module (global (export "seed") i32 (i32.const 7))) (register "env")
WAST
    binary_module "$module"
    echo '(assert_return (invoke "run") (i32.const 18))'
  done
  for module in packed packed-all packed-read; do
    binary_module "$module"
    echo '(assert_return (invoke "read") (i32.const 42))'
    if [[ $module != packed-read ]]; then cat "$fixtures/packed.wast"; fi
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y "$work/check.wast"

while IFS='|' read -r name init; do
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module (type \$a (array i32)) (global (mut i32) (i32.const 1))
  (global (export "bad") (ref \$a) $init))
WAT
  reject_recovery "$name" bad
  echo 'unsupported global type at index 1' | cmp - "$work/$name.err"
done <<'WAT'
short|i32.const 1 array.new_fixed $a 2
wrong|i64.const 1 array.new_fixed $a 1
extra|i32.const 1 array.new_fixed $a 0
wide|i64.const 1 array.new_default $a
mutable|i32.const 0 global.get 0 array.new $a
WAT
