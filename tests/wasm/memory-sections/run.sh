build_driver "$suite/check"
check_memory=("${engine[@]}" --dir "$work::." "$work/check.wasm")
"${check_memory[@]}" generate "$group" >"$work/names"
read_fixture_names "$work/names"
[[ ${#fixture_names[@]} == 15 && ${fixture_names[0]} == empty ]] || exit 1
compile_provider "${fixture_names[0]}"
if [[ $kind == --adapter ]]; then
  compile_fixture --modules "${fixture_names[@]:1}" --
else
  compile_batch "${fixture_names[@]:1}"
fi
for name in "${fixture_names[@]}"; do wasm-tools validate "$work/$name.wasm"; done
"${check_memory[@]}" check "$group"

# Skip instantiation when the minimum would allocate 4 GiB.
{
  for entry in empty:0 bounded:1 many:128 zero-minimum:0; do
    binary_module "${entry%:*}"
    echo "(assert_return (invoke \"pages\") (i32.const ${entry#*:}))"
  done
} >"$work/pages.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/pages.wast"
