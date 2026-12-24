fixture=tests/wasm/global-cells
cp "$fixture"/{main,check}.dx "$work/"
compile_provider main
compile_fixture check.dx >"$work/check.wasm"
{
  cat "$fixture/host.wast"
  binary_module main '$cells'
  echo '(register "cells" $cells)'
  binary_module check '$check'
  cat "$fixture/check.wast"
} >"$work/cells.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/cells.wast"
