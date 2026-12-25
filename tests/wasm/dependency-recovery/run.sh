source "$work/recovery.sh"
build_checker
"${engine[@]}" --dir "$work::." "$work/check.wasm"

# Supply a second export under the same client signature.
rename_import() {
  local source=$1 original=$2 alias=$3
  sed "s/\"lib\" \"$original\"/\"lib\" \"$alias\"/" "$source.wat" |
    wasm-tools parse - -o "$work/${source##*/}-$alias.wasm"
}

for file in "$fixtures/"*.wat "$work/"*.wat; do
  name=${file##*/}
  wasm-tools parse "$file" -o "$work/${name%.wat}.wasm"
done
for shape in left right mixed; do
  for client in client wrong; do
    rename_import "$work/$shape-$client" apply tail
  done
done
for alias in again wrong; do
  rename_import "$fixtures/point-client" run "$alias"
done
# Validate rejected inputs to distinguish link errors from malformed modules.
for name in outside {left,right,mixed}-wrong{,-tail} point-client-wrong; do
  wasm-tools validate "$work/$name.wasm"
done

for name in left right mixed point; do
  export_name=apply
  if [[ $name == point ]]; then export_name=run; fi
  recover_source "$name" "$name-one" "$export_name"
  recover_source "$name" "$name-all"
  for variant in one all; do
    pattern='\((struct|type/alias) '
    if [[ $name == point ]]; then pattern='\(struct '; fi
    test "$(grep -Eo "$pattern" "$work/$name-$variant.dx" | wc -l)" = 2
  done
done

recover_source earlier earlier-one run
test "$(grep -o '(struct ' "$work/earlier-one.dx" | wc -l)" = 3
for name in explicit extended; do
  recover_source "$name" "$name-one" run
  grep -Fq '(wasm/rec ' "$work/$name-one.dx"
done
expect_failure outside 'unsupported function signature or mismatched tail call results' outside
for name in private distinct record array; do
  recover_source "$name" "$name-all"
done
test "$(grep -o '(struct/private ' "$work/private-all.dx" | wc -l)" = 2
source "$fixtures/result.sh"
prepare_results
variants=({left,right,mixed,point}-{one,all})
compile_recovered arity-all nullable-all nullable-distinct "${variants[@]}" \
  {earlier,explicit,extended}-one {private,distinct,record,array}-all
for name in "${variants[@]}"; do
  recover_source "$name" "$name-again"
done
recover_source nullable-all nullable-again
compile_recovered nullable-again "${variants[@]/%/-again}"

reject_client() {
  echo '(assert_unlinkable'
  binary_module "$1"
  echo '"incompatible import type")'
}

{
  check_results
  for shape in left right mixed point; do
    for variant in original one one-again all all-again; do
      name=$shape
      if [[ $variant != original ]]; then name=$shape-$variant; fi
      binary_module "$name"
      echo '(register "lib")'
      if [[ $shape == point ]]; then
        binary_module point-client
        echo '(assert_return (invoke "check") (i32.const 42))'
        if [[ $variant != one* ]]; then
          binary_module point-client-again
          echo '(assert_return (invoke "check") (i32.const 43))'
        fi
      else
        binary_module "$shape-client"
        echo '(assert_return (invoke "run") (i32.const 1))'
        reject_client "$shape-wrong"
        if [[ $variant != one* ]]; then
          binary_module "$shape-client-tail"
          echo '(assert_return (invoke "run") (i32.const 1))'
          reject_client "$shape-wrong-tail"
        fi
      fi
    done
  done
  for name in earlier earlier-one; do
    binary_module "$name"
    echo '(register "lib")'
    binary_module earlier-client
    echo '(assert_return (invoke "check") (i32.const 1))'
  done
  for name in private private-all; do
    binary_module "$name"
    echo '(assert_return (invoke "test") (i32.const 1))'
  done
  for name in distinct distinct-all; do
    binary_module "$name"
    echo '(register "lib")'
    binary_module point-client
    echo '(assert_return (invoke "check") (i32.const 42))'
    reject_client point-client-wrong
  done
  for name in record array; do
    for provider in "$name" "$name-all"; do
      binary_module "$provider"
      echo '(register "lib")'
      binary_module "$name-client"
      echo '(assert_return (invoke "run") (i32.const 42))'
    done
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/check.wast"
