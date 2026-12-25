source "$work/recovery.sh"
build_checker
"${engine[@]}" --dir "$work::." "$work/check.wasm"

for shape in record array; do
  for file in original client local nested caller imported; do
    if [[ $shape == array ]]; then
      sed -e 's/(struct (field i32))/(array (mut i32))/g' \
        -e 's/struct.new \$t/array.new_fixed $t 1/g' \
        -e 's/struct.get \$t 0/i32.const 0 array.get $t/g' "$fixtures/$file.wat"
    else
      cat "$fixtures/$file.wat"
    fi | wasm-tools parse - -o "$work/$shape-$file.wasm"
  done
  recover_source "$shape-original" "$shape-all"
  recover_source "$shape-original" "$shape-invoke" invoke
  recover_source "$shape-local" "$shape-empty" empty
  grep -Eq '\((struct|type/alias)/private ' "$work/$shape-empty.dx"
  recover_source "$shape-nested" "$shape-run" run
  for position in first last; do
    for name in "$shape-$position" "$shape-$position-producer"; do
      wasm-tools parse "$work/$name.wat" -o "$work/$name.wasm"
    done
    recover_source "$shape-$position" "$shape-$position-sum" sum
  done
done
for name in bad receiver; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
done
for name in bad record-imported; do
  wasm-tools validate "$work/$name.wasm"
  expect_failure "$name" 'unsupported function signature or mismatched tail call results' run
done
recover_source array-imported array-bridge run
recover_source receiver receiver-run run
compile_recovered {record,array}-{all,invoke,empty,run,first-sum,last-sum} array-bridge receiver-run
for shape in record array; do
  recover_source "$shape-all" "$shape-again"
done
compile_recovered record-again array-again
source "$fixtures/recursive.sh"
prepare_recursive

{
  check_recursive
  for shape in record array; do
    for variant in original all again invoke; do
      if [[ $variant == invoke ]]; then
        binary_module "$shape-original"
        echo '(register "lib")'
        binary_module "$shape-invoke"
      else
        binary_module "$shape-$variant"
        echo '(register "lib")'
      fi
      echo '(register "single")'
      binary_module "$shape-client"
      cat "$fixtures/client.wast"
      if [[ $shape == array ]]; then
        binary_module array-bridge
        echo '(assert_return (invoke "run") (i32.const 42))'
      fi
    done
    for variant in local empty; do
      binary_module "$shape-$variant"
      echo '(assert_return (invoke "empty") (i32.const 1))'
    done
    for variant in nested run; do
      binary_module "$shape-$variant"
      echo '(register "lib")'
      binary_module "$shape-caller"
      echo '(assert_return (invoke "check") (i32.const 53))'
    done
    for position in first last; do
      for name in "$shape-$position" "$shape-$position-sum"; do
        binary_module "$name"
        echo '(register "lib")'
        binary_module "$shape-$position-producer"
        echo '(assert_return (invoke "run") (i32.const 42))'
      done
    done
  done
  for name in receiver receiver-run; do
    binary_module "$name"
    cat "$fixtures/receiver.wast"
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/check.wast"
