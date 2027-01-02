# Pair each rebuilt module with the original on the other side of the boundary.
source "$work/recovery.sh"
build_checker
rebuild() {
  wasm-tools parse "$fixtures/$1.wat" -o "$work/$1.wasm"
  recover_module "$1" "$1-rebuilt" "${@:2}"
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

exchange() {
  binary_module "$1" '$original'
  binary_module "$1-rebuilt" '$rebuilt'
  echo '(register "make" $original) (register "use" $rebuilt)'
  if [[ $1 == upcast ]]; then
    # The proven widening leaves just the null check in the recovered module.
    sed '/(invoke "missing")/s/"cast failure"/"null reference"/' "$fixtures/upcast.wast"
  else
    cat "$fixtures/$1.wast"
  fi
  echo '(register "make" $rebuilt) (register "use" $original)'
  cat "$fixtures/$1.wast"
}

# A link error alone can also be caused by a mismatched result type.
reject_null_argument() {
  local target
  for target in '$original' '$rebuilt'; do
    printf '(assert_trap (invoke %s "%s" (ref.null %s)) "argument type mismatch")\n' "$target" "$1" "$2"
  done
}

rebuild internal
exchange internal >>"$work/check.wast"

rebuild conversion
grep -Fq 'any/of-extern' "$work/conversion-rebuilt.dx"
grep -Fq 'extern/of-any' "$work/conversion-rebuilt.dx"
recover_module conversion selected outside
{
  cat "$fixtures/conversion-host.wast"
  binary_module selected
  cat "$fixtures/selected.wast"
  exchange conversion
  reject_null_argument required extern
} >>"$work/check.wast"
for branch in upcast downcast; do
  rebuild "$branch"
  exchange "$branch" >>"$work/check.wast"
done
rebuild any
grep -Fq 'any/of-ref' "$work/any-rebuilt.dx"
grep -Fq 'Nullable any/T' "$work/any-rebuilt.dx"
{
  echo '(module (func (export "echo") (param anyref) (result anyref) local.get 0)) (register "host")'
  exchange any
  reject_null_argument nonNull any
} >>"$work/check.wast"

# Every access through a null-only receiver must still trap after recovery.
rebuild receivers
for module in receivers receivers-rebuilt; do
  binary_module "$module"
  for name in length get packed set fill copy data elements field update \
      checked-length checked-get checked-packed checked-field local-field; do
    echo "(assert_trap (invoke \"$name\" (ref.null none)) \"null\")"
  done
done >>"$work/check.wast"

# A pair keeps the type of each component, so recovery must name the wider reference.
rebuild pairs
for module in pairs pairs-rebuilt; do
  binary_module "$module"
  for name in record array number parent local input select; do echo "(assert_return (invoke \"$name\") (i32.const 7) (ref.null any))"; done
  echo '(assert_return (invoke "function") (i32.const 7) (ref.null func))'
  echo '(assert_return (invoke "external") (i32.const 7) (ref.null extern))'
  echo '(assert_return (invoke "exception") (i32.const 7) (ref.null exn))'
done >>"$work/check.wast"

source "$fixtures/branches.sh"
source "$fixtures/tables.sh"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/check.wast"
