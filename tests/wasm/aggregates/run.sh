build_trace
cp tests/wasm/aggregates/{layout,mutable,dynamic,sum}.dx "$work/"
if [[ $group == "$suite" ]]; then
  for name in pair record tree exit sequence; do
    sed '/^(export /d' "$work/aggregate-$name.dx" >"$work/$name-module.dx"
    mv "$work/$name-module.dx" "$work/aggregate-$name.dx"
  done
fi
export_provider layout read
export_provider mutable shared delayed copy
export_provider sum sum
sed '/let /s@new pair/T@pair/make@g' "$work/sum.dx" >"$work/factory.dx"
sed 's@(new pair/T 1 2)@(wrap 1 2)@' "$work/sum.dx" >"$work/wrapped.dx"
for name in factory wrapped; do
  if cmp -s "$work/sum.dx" "$work/$name.dx"; then echo "Missing $name comparison" >&2; exit 1; fi
done
pairs=(aggregate-pair aggregate-tree aggregate-exit layout sum factory wrapped)
compile_provider aggregate-record
if [[ $kind == --adapter ]]; then
  for name in "${pairs[@]}"; do compile_provider "$name" std/{pair,equal,hash,order,bool}.dx; done
  for name in aggregate-sequence mutable dynamic; do compile_provider "$name"; done
else
  compile_batch "${pairs[@]}" aggregate-sequence mutable dynamic
fi
cmp "$work/sum.wasm" "$work/factory.wasm"
cmp "$work/sum.wasm" "$work/wrapped.wasm"
build_driver aggregates/check
"${engine[@]}" --dir "$work::." "$work/check.wasm"
build_driver aggregates/effects module
{
  binary_module trace '$trace'
  echo '(register "host" $trace)'
  binary_module effects '$effects'
  for name in pair record tree exit; do binary_module "aggregate-$name" "\$$name"; done
  binary_module mutable '$mutable'
  for name in sum factory wrapped; do
    binary_module "$name"
    echo '(assert_return (invoke "sum" (i32.const 39)) (i32.const 42))'
  done
  binary_module layout
  cat <<'EOF'
(assert_return (invoke "native") (ref.struct) (i32.const 3) (i32.const 4))
(assert_return (invoke "read") (i32.const 124))
(module $logger
  (import "host" "mark" (func $mark (param i32) (result i32)))
  (func (export "trace") (param i32) local.get 0 call $mark drop))
(register "host" $logger)
EOF
  binary_module aggregate-sequence '$sequence'
  binary_module dynamic '$dynamic'
  cat tests/wasm/aggregates/calls.wast
  if [[ $group == "$suite" ]]; then
    echo '(assert_return (invoke $dynamic "main") (i32.const 0))'
  else
    echo '(assert_return (invoke $dynamic "_start"))'
  fi
  echo '(assert_return (invoke $effects "dynamic") (i32.const 1))'
} >"$work/aggregate.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/aggregate.wast"
source tests/wasm/aggregates/slots.sh
source tests/wasm/aggregates/reads.sh
