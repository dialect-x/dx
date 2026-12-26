build_driver "$suite/check"
check_memory=("${engine[@]}" --dir "$work::." "$work/check.wasm")
"${check_memory[@]}" generate "$group" >"$work/names"
mapfile -t names <"$work/names"
[[ ${#names[@]} == 15 && ${names[0]} == empty ]]
compile_provider "${names[0]}"
if [[ $kind == --adapter ]]; then
  compile_fixture --modules "${names[@]:1}" --
else
  compile_batch "${names[@]:1}"
fi
for name in "${names[@]}"; do wasm-tools validate "$work/$name.wasm"; done
"${check_memory[@]}" check "$group"

# Skip instantiation when the minimum would allocate 4 GiB.
{
  for entry in empty:0 bounded:1 many:128 zero-minimum:0; do
    binary_module "${entry%:*}"
    echo "(assert_return (invoke \"pages\") (i32.const ${entry#*:}))"
  done
} >"$work/pages.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/pages.wast"
