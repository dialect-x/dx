build_trace
build_driver host-bindings/generate
"${engine[@]}" --dir "$work::." "$work/generate.wasm"
cases=({table,import}-{full,discard,suffix})
if [[ $group == "$suite" ]]; then
  for name in "${cases[@]}"; do echo '(module/exports explicit)' >>"$work/$name.dx"; done
fi
if [[ $kind == --adapter ]]; then
  for name in "${cases[@]}"; do compile_provider "$name" std/{pair,equal,hash,order,bool}.dx; done
else
  compile_batch "${cases[@]}"
fi
build_driver host-bindings/check module
{
  binary_module trace '$trace'
  echo '(register "trace" $trace)'
  binary_module check '$checks'
  echo '(register "checks" $checks)'
  cat tests/wasm/host-bindings/host.wast
  for name in "${cases[@]}"; do
    wasm-tools print "$work/$name.wasm" >"$work/$name.wat"
    boxed=no
    if grep -Fq struct.new "$work/$name.wat"; then boxed=yes; fi
    if [[ $name == *-suffix ]]; then expected=yes; else expected=no; fi
    if [[ $boxed != "$expected" ]]; then
      echo "$name expected struct.new: $expected" >&2
      exit 1
    fi
    if [[ $name == table-* ]]; then check=indirect; else check=named; fi
    if [[ $name == *-discard ]]; then used=0; else used=1; fi
    binary_module "$name" '$client'
    cat <<EOF
(assert_return (invoke \$client "run" (i32.const 42)) (i32.const 0))
(assert_return (invoke \$checks "$check" (i32.const 42) (i32.const $used)) (i32.const 1))
(assert_trap (invoke \$client "run" (i32.const 0)) "unreachable")
(assert_return (invoke \$checks "$check" (i32.const 0) (i32.const 0)) (i32.const 1))
EOF
  done
} >"$work/bindings.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/bindings.wast"
