cp tests/wasm/active-elements/{copy,active,provider,seed,dead}.dx "$work/"
if [[ $group == "$suite" ]]; then
  for name in copy active seed; do echo '(module/exports explicit)' >>"$work/$name.dx"; done
fi
compile_provider active provider.dx
if [[ $kind == --adapter ]]; then
  for name in copy seed dead; do compile_provider "$name"; done
else
  compile_batch copy seed dead
fi
build_driver active-elements/check
"${engine[@]}" --dir "$work::." "$work/check.wasm"

{
  echo '(module (table (export "slots") 4 5 funcref)) (register "env")'
  binary_module copy '$copy'
  echo '(register "copy" $copy)'
  cat tests/wasm/active-elements/copy.wast
  binary_module seed 'definition $source'
  cat tests/wasm/active-elements/seed.wast
  for layout in separate shared; do
    echo "(module \$$layout (type \$read (func (result i32)))"
    if [[ $layout == shared ]]; then
      echo '(table $left (export "left") (export "right") 3 funcref)'
      right='$left'
      expected=42
    else
      echo '(table $left (export "left") 3 funcref) (table $right (export "right") 3 funcref)'
      right='$right'
      expected=11
    fi
    cat <<EOF
(global (export "base") i32 (i32.const 1))
(func (export "left-at") (result i32) i32.const 0 call_indirect \$left (type \$read))
(func (export "right-at") (param i32) (result i32) local.get 0 call_indirect $right (type \$read)))
(register "env")
EOF
    binary_module active
    echo '(assert_return (get "initialized") (i32.const 1))'
    echo "(assert_return (invoke \$$layout \"left-at\") (i32.const 42))"
    echo "(assert_return (invoke \$$layout \"right-at\" (i32.const 0)) (i32.const $expected))"
    echo "(assert_return (invoke \$$layout \"right-at\" (i32.const 2)) (i32.const 11))"
  done
  for base in 2 0; do
    echo "(module (table (export \"left\") 3 funcref) (table (export \"right\") 3 funcref) (global (export \"base\") i32 (i32.const $base)))"
    echo '(register "env") (assert_trap'
    binary_module active
    echo '"out of bounds")'
  done
  echo '(assert_trap'
  binary_module dead
  echo '"out of bounds")'
} >"$work/tables.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/tables.wast"
