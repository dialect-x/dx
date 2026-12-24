# Exercise the same providers as modules and as commands with explicit exports.
cp tests/wasm/extern-refs/*.dx "$work/"
command_provider() {
  local name=$1 label
  shift
  {
    cat "$work/$name.dx"
    echo '(fn main [] unit/T ())'
    for label in "$@"; do echo "(export \"$label\" $label)"; done
  } >"$work/$name-main.dx"
  "${engine[@]}" --dir "$work::." "$selected" --entry "$name-main.dx" build >"$work/$name.wasm"
  printf 'build\n' | ./dx build --compiler "$selected" --stdio "$work/$name-main.dx" -o "$work/$name-resident.wasm" |
    grep -Fx '{"ok":true}' >/dev/null
  cmp "$work/$name.wasm" "$work/$name-resident.wasm"
}

if [[ $group == extern ]]; then
  command_provider table size read write fixed-entry copy widen fill grow init drop seed-array from-array
  command_provider value identity relay store empty read first
else
  compile_fixture table.dx >"$work/table.wasm"
  compile_fixture value.dx >"$work/value.wasm"
fi
compile_fixture check.dx >"$work/check.wasm"
{
  cat tests/wasm/extern-refs/host.wast
  binary_module table
  echo '(register "table")'
  binary_module value
  echo '(register "value")'
  echo '(assert_return (invoke "identity" (ref.extern 17)) (ref.extern 17))'
  echo '(assert_return (invoke "first" (ref.extern 23)) (ref.extern 23))'
  binary_module check
  cat tests/wasm/extern-refs/check.wast
  for name in table value; do
    echo '(assert_unlinkable'
    binary_module "$name"
    echo '"incompatible import type")'
  done
} >"$work/extern.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/extern.wast"
