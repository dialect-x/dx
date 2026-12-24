cp tests/wasm/indirect-calls/table.dx "$work/"
export_provider table step call predicate flag
compile_provider table std/*.dx
{
  echo '(module (table (export "slots") 2 funcref))'
  echo '(register "host")'
  binary_module table '$table'
  cat tests/wasm/indirect-calls/table.wast
} >"$work/table.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/table.wast"
