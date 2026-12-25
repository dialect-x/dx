source "$work/recovery.sh"
cp "$fixtures/check.dx" "$work/"
cp "$fixtures/identity.dx" "$work/"
compile_recovered check identity
for file in "$fixtures/"*.wat; do
  name=${file##*/}
  wasm-tools parse "$file" -o "$work/${name%.wat}.wasm"
done

# Use the provider's declared layout to import the box before erasing its type.
for name in flags units frozen floats; do
  sed '/(import /,$d' "$fixtures/$name.wat" >"$work/$name-prefix"
  {
    cat "$work/$name-prefix"
    cat <<'WAT'
  (import "lib" "make" (func $make (param i32) (result (ref $box))))
  (global $box (mut eqref) ref.null eq)
  (func $init i32.const 0 call $make global.set $box)
  (start $init)
  (func (export "get") (result eqref) global.get $box))
WAT
  } | wasm-tools parse - -o "$work/$name-get.wasm"
done
for name in flags units; do
  { cat "$work/$name-prefix"; sed -n '/(import /,$p' "$fixtures/client.wat"; } |
    wasm-tools parse - -o "$work/$name-client.wasm"
  wasm-tools validate "$work/$name-client.wasm"
  expect_failure "$name-client" 'unsupported function signature or mismatched tail call results' make
done

sed 's/(mut i8)/i8/' "$fixtures/writer.wat" | wasm-tools parse - -o "$work/frozen-writer.wasm"
sed 's/(ref eq)/(ref any)/' "$fixtures/writer.wat" | wasm-tools parse - -o "$work/any-writer.wasm"
recover_source words words-all
recover_source words selected read
recover_source client client-one make
recover_source ops ops-all
recover_source ops invoke invoke
recover_source writer writer-one write
test "$(grep -Fo ':wasm/structural' "$work/ops-all.dx" | wc -l)" = 4
grep -Fq '(Nullable (FnRef eq/T [i32/T i32/T]))' "$work/ops-all.dx"
source "$fixtures/markers.sh"
prepare_markers
compile_recovered words-all selected client-one ops-all invoke writer-one identity-one marker-all reader-all changed-all
recover_source words-all words-again
recover_source ops-all ops-again
recover_source marker-all marker-stable
cmp "$work/marker-all.dx" "$work/marker-stable.dx"
recover_source identity-one identity-again
compile_recovered words-again ops-again identity-again
recover_source identity-again identity-stable
cmp "$work/identity-again.dx" "$work/identity-stable.dx"

reject_client() {
  echo '(assert_unlinkable'
  binary_module "$1"
  echo '"incompatible import type")'
}

{
  check_markers
  for name in check selected invoke words{,-all,-again} ops{,-all,-again}; do
    binary_module "$name" "\$$name"
    echo "(register \"$name\")"
  done
  for make in words{,-all,-again}; do
    echo "(register \"lib\" \$$make)"
    for client in client client-one; do
      binary_module "$client"
      echo '(register "client")'
      cat "$fixtures/mutation.wast"
    done
  done

  for name in flags units frozen floats; do
    echo '(register "lib" $check)'
    binary_module "$name"
    echo '(register "lib")'
    reject_client client
    reject_client client-one
    binary_module "$name-get"
    echo '(register "wrong")'
    for use in selected words{,-all,-again}; do
      echo "(register \"use\" \$$use)"
      cat "$fixtures/reject.wast"
    done
  done

  # Link both writer clients to each provider before exercising all six on one item.
  for use in ops{,-all,-again}; do
    echo "(register \"lib\" \$$use)"
    for writer in writer writer-one; do
      binary_module "$writer"
      echo "(register \"$use-$writer\")"
    done
    reject_client frozen-writer
    reject_client any-writer
  done
  for make in ops{,-all,-again}; do
    echo "(register \"lib\" \$$make)"
    cat "$fixtures/operations.wast"
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/check.wast"
