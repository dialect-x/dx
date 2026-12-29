mkdir -p "$work/pkg"
echo '(export/passive-data seed [11 22 255])' >"$work/pkg/blobs.dx"
cp tests/wasm/array-data/{packed,packed-check}.dx "$work/"
export_provider packed make patch local drop byte size early
compile_provider packed pkg/blobs.dx
compile_fixture packed-check.dx >"$work/packed-check.wasm"
{
  binary_module packed 'definition $source'
  binary_module packed-check 'definition $client'
  cat tests/wasm/array-data/packed.wast
} >"$work/packed.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/packed.wast"
