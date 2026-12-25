source "$work/recovery.sh"
build_checker
pending=()
targets=()
for heap in eq i31 struct array; do
  for mode in required nullable; do
    target="$heap-$mode"
    targets+=("$target")
    type="(ref $heap)"
    if [[ $mode == nullable ]]; then type="(ref null $heap)"; fi
    sed "s/(ref eq)/$type/g" "$fixtures/cast.wat" | wasm-tools parse - -o "$work/$target.wasm"
    for name in test branch cast discard; do
      recover_source "$target" "$target-$name" "$name"
      pending+=("$target-$name")
    done
    "${engine[@]}" "$work/check.wasm" "$heap" "$mode" >"$work/$target.wast"
  done
done
for module in length compare; do
  wasm-tools parse "$fixtures/$module.wat" -o "$work/$module.wasm"
done
recover_source length measured length
recover_source length discarded dropLength
recover_source compare compared same
compile_recovered "${pending[@]}" measured discarded compared
{
  cat "$fixtures/host.wast"
  for target in "${targets[@]}"; do
    for version in original recovered; do
      if [[ $version == original ]]; then binary_module "$target"; fi
      for name in test branch cast discard; do
        if [[ $version == recovered ]]; then binary_module "$target-$name"; fi
        echo "(register \"$name\")"
      done
      cat "$fixtures/client.wast" "$work/$target.wast"
    done
  done
  binary_module length
  echo '(register "length")'
  echo '(register "dropLength")'
  cat "$fixtures/length.wast"
  binary_module measured
  echo '(register "length")'
  binary_module discarded
  echo '(register "dropLength")'
  cat "$fixtures/length.wast"
  cat "$fixtures/compare-host.wast"
  for module in compare compared; do
    binary_module "$module"
    cat "$fixtures/compare.wast"
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y "$work/check.wast"
