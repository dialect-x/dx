cp tests/wasm/indirect-calls/table.dx "$work/"
if [[ $group == indirect-command ]]; then
  {
    for name in step call predicate flag; do printf '(export "%s" %s)\n' "$name" "$name"; done
    echo '(fn main [] unit/T ())'
  } >>"$work/table.dx"
fi
compile_provider table std/*.dx
{
  echo '(module (table (export "slots") 2 funcref))'
  echo '(register "host")'
  binary_module table '$table'
  cat tests/wasm/indirect-calls/table.wast
} >"$work/table.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/table.wast"
