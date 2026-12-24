cp tests/wasm/indirect-calls/{callbacks,flags,client,procedures}.dx "$work/"
if [[ $group == indirect-command ]]; then
  exports() {
    local file=$1 name
    shift
    {
      for name in "$@"; do printf '(export "%s" %s)\n' "$name" "$name"; done
      echo '(fn main [] unit/T ())'
    } >>"$work/$file.dx"
  }
  exports callbacks first second run score
  exports procedures install
  exports flags send direct exact nested value
fi
compile_provider callbacks std/*.dx
compile_provider flags
compile_provider procedures
compile_fixture client.dx std/*.dx >"$work/client.wasm"
build_driver indirect-calls/check
"${engine[@]}" --dir "$work::." "$work/check.wasm"
{
  cat tests/wasm/indirect-calls/host.wast
  binary_module callbacks '$callbacks'
  echo '(register "callbacks")'
  binary_module client
  echo '(assert_return (invoke "empty") (i32.const 1))'
  echo '(assert_return (invoke $callbacks "score") (i32.const 0))'
  echo '(assert_return (invoke "install") (i32.const 1))'
  echo '(assert_return (invoke $callbacks "score") (i32.const 42))'
  binary_module flags
  cat tests/wasm/indirect-calls/flags.wast
  binary_module procedures '$procedures'
  cat tests/wasm/indirect-calls/procedures.wast
} >"$work/indirect.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/indirect.wast"
source tests/wasm/indirect-calls/table.sh
