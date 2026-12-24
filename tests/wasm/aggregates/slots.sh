# Keep the explicit multi-result exports without duplicating implicit module exports.
if [[ $group == "$suite" ]]; then
  for name in field local; do
    sed -E '/^\(export /d;s@^\(fn (choose|fresh|early|split) @(fn/private \1 @' \
      "$work/aggregate-$name.dx" >"$work/slots-$name.dx"
    mv "$work/slots-$name.dx" "$work/aggregate-$name.dx"
  done
fi
# Compare entire modules so an unused local type cannot hide behind a correct result.
printf '%s\n' '(fn main [] unit/T (if false (let x "never" ()) ()))' >"$work/slots-dead.dx"
printf '%s\n' '(fn main [] unit/T ())' >"$work/slots-empty.dx"
sed 's/(let dead "unused" 0)/0/g;s/(let dead "unused" (pair\/make 0 0))/(pair\/make 0 0)/' \
  "$work/aggregate-local.dx" >"$work/slots-baseline.dx"
if cmp -s "$work/aggregate-local.dx" "$work/slots-baseline.dx" || grep -Fq '(let dead ' "$work/slots-baseline.dx"; then
  echo 'Expected to remove all dead bindings from aggregate-local.dx' >&2
  exit 1
fi
if [[ $kind == --adapter ]]; then
  for name in aggregate-field aggregate-local slots-baseline; do
    compile_provider "$name" std/{pair,equal,hash,order,bool}.dx
  done
  for name in slots-dead slots-empty; do compile_provider "$name"; done
else
  compile_batch aggregate-field aggregate-local slots-baseline slots-dead slots-empty
fi
cmp "$work/slots-dead.wasm" "$work/slots-empty.wasm"
cmp "$work/aggregate-local.wasm" "$work/slots-baseline.wasm"
build_driver aggregates/slots module
{
  binary_module trace '$trace'
  echo '(register "host" $trace)'
  binary_module aggregate-field '$field'
  echo '(register "field" $field)'
  binary_module aggregate-local '$local'
  binary_module slots '$slots'
  cat tests/wasm/aggregates/slots.wast
} >"$work/slots.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/slots.wast"
