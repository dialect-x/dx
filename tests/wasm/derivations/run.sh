build_driver derivations/generate
"${engine[@]}" --dir "$work::." "$work/generate.wasm"
small=(plain values equality hashing ordering expanded expanded-values)
for name in "${small[@]}"; do export_provider "$name" choose; done
export_provider large values size at code
export_provider ordered compare code make same
compile_provider plain
programs=("${small[@]:1}" large ordered)
if [[ $group != "$suite" ]]; then
  cp tests/wasm/derivations/unused.dx "$work/"
  echo '(fn main [] unit/T ())' >"$work/empty.dx"
  programs+=(unused empty)
fi
if [[ $kind == --adapter ]]; then
  for name in "${programs[@]}"; do
    case $name in
      expanded) compile_provider "$name" ;;
      equality|hashing|ordering) compile_provider "$name" std/{bool,equal,hash,order}.dx ;;
      *) compile_provider "$name" std/{array,ascii,bitset,bool,character,decimal,enum,equal,hash,iter,list,map,option,order,pair,queue,result,set,text,vector}.dx ;;
    esac
  done
else
  compile_batch "${programs[@]}"
fi
for name in values equality hashing ordering; do cmp "$work/plain.wasm" "$work/$name.wasm"; done
cmp "$work/expanded.wasm" "$work/expanded-values.wasm"
if [[ $group != "$suite" ]]; then cmp "$work/empty.wasm" "$work/unused.wasm"; fi
build_driver derivations/check module
{
  binary_module large
  echo '(register "provider")'
  cat tests/wasm/derivations/array.wast
  binary_module ordered
  echo '(register "ordered")'
  binary_module check
  echo '(assert_return (invoke "fresh") (i32.const 1))'
  echo '(assert_return (invoke "pairs") (i32.const 1))'
} >"$work/derivations.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/derivations.wast"
