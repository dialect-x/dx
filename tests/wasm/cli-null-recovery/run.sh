# Pair each rebuilt module with the original on the other side of the boundary.
source "$work/recovery.sh"
build_checker
rebuild() {
  wasm-tools parse "$fixtures/$1.wat" -o "$work/$1.wasm"
  recover_module "$1" "$1-rebuilt"
  "${engine[@]}" --dir "$work::." "$work/check.wasm" "$1.wasm" "$1-rebuilt.wasm"
}

for family in function external; do
  rebuild "$family-provider"
  rebuild "$family-consumer"
  for consumer in "$family-consumer" "$family-consumer-rebuilt"; do
    provider=$family-provider
    if [[ $consumer == "$family-consumer" ]]; then provider=$family-provider-rebuilt; fi
    {
      binary_module "$provider"
      echo '(register "provider")'
      cat "$fixtures/$family-host.wast"
      binary_module "$consumer"
      echo '(register "consumer")'
      cat "$fixtures/$family.wast"
    } >>"$work/check.wast"
  done
done

rebuild internal
{
  binary_module internal '$original'
  binary_module internal-rebuilt '$rebuilt'
  echo '(register "make" $original) (register "use" $rebuilt)'
  cat "$fixtures/internal.wast"
  echo '(register "make" $rebuilt) (register "use" $original)'
  cat "$fixtures/internal.wast"
} >>"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/check.wast"
