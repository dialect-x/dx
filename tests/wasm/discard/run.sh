build_trace
build_driver discard/check module
pure=(aliases callback arithmetic arrays)
providers=(elements nullable numeric caught nested shadow)
for name in "${pure[@]}" "${providers[@]}"; do cp "tests/wasm/discard/$name.dx" "$work/"; done
echo '(fn main [] unit/T ())' >"$work/empty.dx"
sed '/(dead "never")/d;s@(if false (text/code-unit-length dead) (+ n x))@(+ n x)@' "$work/nested.dx" >"$work/trimmed.dx"
if grep -q dead "$work/trimmed.dx" || cmp -s "$work/nested.dx" "$work/trimmed.dx"; then
  echo 'Expected to remove the unused text capture' >&2
  exit 1
fi
export_provider elements run early
export_provider nullable check
export_provider numeric execute
export_provider caught execute
export_provider nested nested
export_provider trimmed nested
export_provider shadow read
compile_provider empty
cases=("${pure[@]}" "${providers[@]}" trimmed)
if [[ $kind == --adapter ]]; then
  for name in "${cases[@]}"; do compile_provider "$name"; done
else
  compile_batch "${cases[@]}"
fi
if [[ $group != "$suite" ]]; then
  for name in "${pure[@]}"; do cmp "$work/empty.wasm" "$work/$name.wasm"; done
  cmp "$work/trimmed.wasm" "$work/nested.wasm"
fi
{
  binary_module trace '$trace'
  echo '(register "host" $trace)'
  binary_module check '$checks'
  for name in "${pure[@]}"; do
    if [[ $group == "$suite" ]]; then
      params=
      if [[ $name == arrays ]]; then params='(param i32)'; fi
      echo "(module (func (export \"missing\") $params (result i32) unreachable)) (register \"absent\")"
    fi
    binary_module "$name"
    if [[ $group == "$suite" ]]; then echo '(assert_return (invoke "main") (i32.const 0))'
    else echo '(assert_return (invoke "_start"))'; fi
  done
  if [[ $group == "$suite" ]]; then
    echo '(module (func (export "missing") (result i32) unreachable)) (register "absent")'
  fi
  for name in "${providers[@]}"; do binary_module "$name" "\$$name"; done
  cat tests/wasm/discard/calls.wast
} >"$work/discard.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/discard.wast"
