source "$work/recovery.sh"
source "$fixtures/tables.sh"
build_checker
prepare_tables
for file in "$fixtures/"*.wat "$work/"*.wat; do
  name=${file##*/}
  wasm-tools parse "$file" -o "$work/${name%.wat}.wasm"
  if [[ $name == invalid-field.wat ]]; then
    expect_invalid invalid-field 'unsupported function signature or mismatched tail call results' keep
  else
    wasm-tools validate "$work/${name%.wat}.wasm"
  fi
done
cp "$fixtures/"*-direct.dx "$work/"
groups=(globals active mid required leaf reference)
for name in "${groups[@]}" view size; do recover_source "$name" "$name-all"; done
recover_source globals alias alias
recover_source reference keep keep
test "$(grep -Fo '(struct ' "$work/keep.dx" | wc -l)" = 3
compile_recovered "${groups[@]/%/-all}" view-all size-all alias keep {globals,leaf,reference}-direct
"${engine[@]}" --dir "$work::." "$work/check.wasm"
for name in "${groups[@]}"; do recover_source "$name-all" "$name-again"; done
compile_recovered "${groups[@]/%/-again}"

incompatible() {
  echo '(assert_unlinkable'
  binary_module "$1"
  echo '"incompatible import type")'
}

{
  for name in globals globals-direct globals-all globals-again; do
    for client in view view-all; do
      binary_module "$name"
      echo '(register "env")'
      binary_module "$client"
      echo '(register "client")'
      cat "$fixtures/globals.wast"
      incompatible "$client"
      echo '(assert_return (invoke $globals "after") (i32.const 1) (i32.const 42) (i32.const 42) (i32.const 7))'
    done
  done
  binary_module alias
  echo '(assert_return (get "alias") (ref.struct))'
  for name in active active-all active-again; do
    binary_module "$name"
    echo '(register "api")'
    cat "$fixtures/active.wast"
  done
  check_tables
  binary_module keep
  echo '(register "single")'
  versions=(reference reference-direct reference-all reference-again)
  for name in "${versions[@]}"; do binary_module "$name" "\$$name"; done
  for writer in "${versions[@]}"; do
    echo "(register \"writer\" \$$writer)"
    for reader in "${versions[@]}"; do
      echo "(register \"reader\" \$$reader)"
      cat "$fixtures/reference.wast"
    done
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/check.wast"

cases=0
while IFS='|' read -r message source init; do
  sed "s/@source@/$source/; s/@init@/$init/" "$fixtures/bad-global.wat.in" | wasm-tools parse -o "$work/bad-$cases.wasm"
  expect_invalid "bad-$cases" "$message" bad
  cases=$((cases + 1))
done <"$fixtures/globals.txt"
test "$cases" = 4
while IFS='|' read -r message body; do
  sed "s/@body@/$body/" "$fixtures/bad-operation.wat.in" | wasm-tools parse -o "$work/bad-$cases.wasm"
  expect_invalid "bad-$cases" "$message" run
  cases=$((cases + 1))
done <"$fixtures/operations.txt"
test "$cases" = 9
