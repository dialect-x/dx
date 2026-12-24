fixture=tests/wasm/native-bindings
build_driver "$suite/check"
"${engine[@]}" --dir "$work::." "$work/check.wasm" >"$work/plan"

cases=()
while read -r name opcode present; do
  if [[ $group == "$suite" ]] && ! grep -Fxq '(module/exports explicit)' "$work/$name.dx"; then
    printf '\n(module/exports explicit)\n' >>"$work/$name.dx"
  fi
  cases+=("$name")
done <"$work/plan"
if [[ $kind == --adapter ]]; then
  for name in "${cases[@]}"; do
    compile_fixture "$name.dx" std/{pair,equal,hash,order,bool}.dx >"$work/$name.wasm"
  done
else
  compile_batch "${cases[@]}"
fi

{
  cat "$fixture/host.wast"
  while read -r name opcode present; do
    wasm-tools print "$work/$name.wasm" >"$work/$name.wat"
    found=false
    if grep -Eq "$opcode" "$work/$name.wat"; then found=true; fi
    if [[ $found != "$present" ]]; then
      echo "$name expected opcode matching $opcode to be present=$present" >&2
      exit 1
    fi
    binary_module "$name"
    cat "$work/$name.wast"
  done <"$work/plan"
} >"$work/bindings.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/bindings.wast"
