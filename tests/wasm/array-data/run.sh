source tests/wasm/array-data/packed.sh

build_driver array-data/check
mkdir "$work/samples"
echo '(passive-data source [99 1 2 3 4 5 6 240 191 0 0 0 128 0 0 0 128])' >"$work/samples/data.dx"
"${engine[@]}" --dir "$work::." "$work/check.wasm" >"$work/assertions.wast"
if [[ $group == array-data-command ]]; then
  {
    echo '(fn main [] unit/T ())'
    for name in drop early {make,patch,get}-{i32,i64,f32,f64,v128}; do
      printf '(export "%s" %s)\n' "$name" "$name"
    done
  } >>"$work/numeric.dx"
fi
compile_provider numeric samples/data.dx
compile_fixture numeric-client.dx >"$work/numeric-client.wasm"
{
  binary_module numeric '$data'
  echo '(register "data")'
  binary_module numeric-client
  cat "$work/assertions.wast"
} >"$work/numeric.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/numeric.wast"
