# Compile private definitions in the resident session, then recover selected exports separately.
bytes='255 1 128 3 4 0 6 7 8 11 10 9 12 13 14 254'
reverse='254 14 13 12 9 10 11 8 7 6 0 4 3 128 1 255'
fields="
  (global \$fixed v128 (v128.const i8x16 $bytes))
  (global \$cell (mut v128) (v128.const i8x16 $reverse))"
printf '(module %s)' "$fields" | wasm-tools parse - -o "$work/vectors.wasm"
"${engine[@]}" "$work/recover.wasm" <"$work/vectors.wasm" >"$work/vectors.dx"
compile_edit vectors --empty
{
  cat "$work/vectors.dx"
  printf '\n(export "fixed" (global fixed)) (export "cell" (global cell))'
} >"$work/vector-probe.dx"
compile_edit vector-probe
printf '(module %s (export "fixed" (global $fixed)) (export "cell" (global $cell)))' "$fields" |
  wasm-tools parse - -o "$work/exported.wasm"
wasm-tools parse - -o "$work/alias.wasm" <<'WAT'
(module
  (import "env" "fixed" (global $a v128)) (import "env" "cell" (global $b (mut v128)))
  (export "fixed" (global $a)) (export "cell" (global $b)))
WAT
recover_module exported exported-rebuilt cell fixed
recover_module alias alias-rebuilt cell fixed
wasm-tools parse - -o "$work/memory.wasm" <<'WAT'
(module
  (import "env" "fixed" (global $fixed v128)) (import "env" "cell" (global $cell (mut v128)))
  (memory (export "memory") 1)
  (func (export "read")
    (v128.store (i32.const 0) (global.get $fixed))
    (v128.store (i32.const 16) (global.get $cell)))
  (func (export "write") (global.set $cell (v128.load (i32.const 32)))))
WAT

# Both aliases share one provider and use a separate direct observer.
for provider in vector-probe-rebuilt exported exported-rebuilt; do
  binary_module "$provider" '$cells'
  for alias in alias alias-rebuilt; do
    echo '(register "env" $cells)'
    binary_module "$alias"
    echo '(register "env")'
    binary_module memory
    echo '(register "indirect") (register "env" $cells)'
    binary_module memory
    echo '(register "direct")'
    cat "$fixtures/vectors.wast"
  done
done >>"$work/check.wast"

# Truncate the subopcode and the last byte of the vector immediate separately.
printf '\x00asm\x01\x00\x00\x00\x06\x05\x01\x7b\x00\xfd\x8c' >"$work/bad-15.wasm"
printf '\x00asm\x01\x00\x00\x00\x06\x14\x01\x7b\x00\xfd\x0c\xff\x01\x80\x03\x04\x00\x06\x07\x08\x0b\x0a\x09\x0c\x0d\x0e' >"$work/bad-30.wasm"
for offset in 15 30; do
  reject_recovery "bad-$offset"
  echo "truncated Wasm global declaration at byte $offset" | cmp - "$work/bad-$offset.err"
done
