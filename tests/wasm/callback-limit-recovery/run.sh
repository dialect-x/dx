source "$work/recovery.sh"
build_checker expansion.dx fixture.dx group.dx record-field.dx
"${engine[@]}" --dir "$work::." "$work/check.wasm"

for name in provider chain-{16,17} full extra exact overflow \
  record-{depth,deep,size,large} visitors visitors-extra factory factory-deep \
  {outer,inner,ring}-{16,17} {wide,mixed,linked}-{8,9} field-{15,16} \
  record-field-{chain,depth-15,depth-16,width,overflow}; do
  wasm-tools parse "$work/$name.wat" -o "$work/$name.wasm"
  wasm-tools validate "$work/$name.wasm"
  case $name in
    provider) ;;
    record-depth|factory|record-field-chain|record-field-depth-15) recover_source "$name" "$name-run" run ;;
    chain-16) recover_source "$name" rebuilt run ;;
    exact) recover_source "$name" expanded run ;;
    *-17|field-16|*-deep|record-field-depth-16)
      expect_failure "$name" 'callback nesting exceeds the recovery limit of 16 signatures' run ;;
    extra|overflow|*-9|record-large|visitors-extra|record-field-overflow)
      expect_failure "$name" 'callback expansion exceeds the recovery limit of 4096 signature nodes and slots' run ;;
    *) recover_source "$name" "$name" run ;;
  esac
done
compile_recovered rebuilt identity expanded record-depth-run factory-run \
  record-field-chain-run record-field-depth-15-run
"${engine[@]}" --dir "$work::." "$work/check.wasm" check

{
  for name in provider chain-16 rebuilt chain-17 identity; do
    binary_module "$name"
    echo "(register \"$name\")"
  done
  echo '(module'
  cat "$work/types.wat"
  cat "$fixtures/chain.wast"
} >"$work/check.wast"
wasmtime wast "$work/check.wast"
