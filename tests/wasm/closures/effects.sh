build_trace
# Compare the two returned closures where their exact function type is available.
cat >>"$work/closure-capture.dx" <<'EOF'

; Compares the identities of independent named closures.
(export/fn same [] bool/T (ref/same (named) (named)))
(export "same" same)
EOF
for name in target capture local immediate; do
  if [[ $group == "$suite" ]]; then
    # Keep the distinct "leave" alias alongside implicit public exports.
    sed '/^(export "leave"/! { /^(export /d; }' "$work/closure-$name.dx" >"$work/$name-module.dx"
    mv "$work/$name-module.dx" "$work/closure-$name.dx"
  fi
done
compile_provider closure-capture
compile_batch closure-target closure-local closure-immediate
build_driver "$suite/effects" module
{
  binary_module trace '$trace'
  echo '(register "host" $trace)'
  for name in target capture local immediate; do
    binary_module "closure-$name" "\$$name"
  done
  binary_module effects '$effects'
  cat "tests/wasm/$suite/effects.wast"
} >"$work/effects.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/effects.wast"
