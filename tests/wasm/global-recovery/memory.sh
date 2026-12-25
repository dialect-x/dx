# The parameter needs a fresh name when the memory has the same identifier.
wasm-tools parse - -o "$work/shadow.wasm" <<'WAT'
(module (memory $x 1)
  (data (i32.const 4) "A")
  (func (export "f") (param $x i32) (result i32) (i32.load $x (local.get $x))))
WAT
recover_module shadow shadow-rebuilt
check_exports shadow f
for fragment in '(memory x 1)' '(p0 i32/T)' '(memory/load-i32 x '; do
  grep -Fq "$fragment" "$work/shadow-rebuilt.dx"
done
for module in shadow shadow-rebuilt; do
  {
    binary_module "$module"
    echo '(assert_return (invoke "f" (i32.const 0)) (i32.const 0))'
    echo '(assert_return (invoke "f" (i32.const 4)) (i32.const 65))'
  } >>"$work/check.wast"
done

wasm-tools parse "$fixtures/memory.wat" -o "$work/memory.wasm"
recover_module memory memory-rebuilt local external alias read
"${engine[@]}" --dir "$work::." "$work/check.wasm" memory-rebuilt.wasm local external alias read
for fragment in '(import/memory host ' '(memory local ' '(data d0 local ' \
    '(memory/load-byte local ' '(export "external" (memory host))' '(export "alias" (memory local))'; do
  grep -Fq "$fragment" "$work/memory-rebuilt.dx"
done
for module in memory memory-rebuilt; do
  {
    echo '(module (memory (export "heap") 1 2)) (register "env")'
    binary_module "$module" '$subject'
    cat "$fixtures/memory.wast"
  } >>"$work/check.wast"
done

wasm-tools parse "$fixtures/bulk.wat" -o "$work/bulk.wasm"
recover_module bulk bulk-rebuilt
check_exports bulk run
for fragment in '(memory/init src bytes ' '(memory/fill src ' '(memory/copy dest src ' \
    '(memory/grow dest ' '(memory/store-byte m2 ' '(memory/size m3)'; do
  grep -Fq "$fragment" "$work/bulk-rebuilt.dx"
done
for module in bulk bulk-rebuilt; do
  {
    binary_module "$module"
    echo '(assert_return (invoke "run") (i32.const 0x4246))'
  } >>"$work/check.wast"
done
