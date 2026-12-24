fixture=tests/wasm/linked-globals
cp "$fixture/main.dx" "$work/"
if [[ $group == "$suite" ]]; then
  echo '(module/exports explicit) (export "_start" main)' >>"$work/main.dx"
fi
compile_provider main
build_driver linked-globals/check
"${engine[@]}" --dir "$work::." "$work/check.wasm"
{
  for type in '(mut i32)' i32; do
    cat <<EOF
(module \$host
  (global (export "count") $type (i32.const 3))
  (global (export "initial") i32 (i32.const 40))
  (global (export "unused") i64 (i64.const 12)))
(register "外" \$host)
EOF
    if [[ $type == i32 ]]; then
      echo '(assert_unlinkable'
      binary_module main
      echo '"incompatible import type for `外::count`")'
    else
      binary_module main '$client'
      cat "$fixture/check.wast"
    fi
  done
} >"$work/linked.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/linked.wast"
