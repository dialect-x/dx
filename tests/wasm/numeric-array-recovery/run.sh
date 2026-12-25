source "$work/recovery.sh"

build_checker
"${engine[@]}" --dir "$work::." "$work/check.wasm"

for type in exnref i32; do
  echo "(module (type (sub (array (mut $type))))
    (func (export \"run\") (result i32) i32.const 1 array.new_default 0 array.len))" >"$work/open-$type.wat"
done
for file in "$fixtures/"*.wat "$work/"*.wat; do
  name=${file##*/}
  wasm-tools parse "$file" -o "$work/${name%.wat}.wasm"
  wasm-tools validate "$work/${name%.wat}.wasm"
done

for name in operations bytes data i64 f32 f64 v128; do
  recover_source "$name" "$name-all"
done
test "$(grep -Fo '(type/alias/private ' "$work/operations-all.dx" | wc -l)" = 1
test "$(grep -Eo '\(type/alias/private [[:alnum:]_]+ byte-array/T\)' "$work/bytes-all.dx" | wc -l)" = 1
for method in literal length get-signed; do grep -Fq "byte-array/$method" "$work/bytes-all.dx"; done
recover_source bytes bytes-length length
recover_source operations length length
if grep -F 'ref/cast' "$work/length.dx"; then exit 1; fi
grep -Fq 'array/from-data v128/T seed' "$work/data-all.dx"
grep -Fq 'array/init-data seed' "$work/data-all.dx"
for name in open-exnref open-i32 disconnected; do
  recover_source "$name" "$name-run" run
done
for type in exnref i32; do grep -Fq '(array/type/private ' "$work/open-$type-run.dx"; done
grep -Fq '(wasm/rec ' "$work/disconnected-run.dx"
compile_recovered bytes-length {operations,bytes,data,i64,f32,f64,v128}-all length {open-exnref,open-i32,disconnected}-run

{
  for name in operations operations-all length; do
    cat "$fixtures/tick.wast"
    binary_module "$name"
    cat "$fixtures/length.wast"
    if [[ $name != length ]]; then cat "$fixtures/operations.wast"; fi
  done
  for name in bytes bytes-all; do
    cat "$fixtures/byte-tick.wast"
    binary_module "$name" '$bytes'
    cat "$fixtures/bytes.wast"
  done
  binary_module bytes-length
  echo '(assert_return (invoke "length") (i32.const 0))'
  for name in data data-all; do
    binary_module "$name"
    cat "$fixtures/data.wast"
  done
  for type in i64 f32 f64 v128; do
    for name in "$type" "$type-all"; do
      binary_module "$name"
      cat "$work/$type.wast"
    done
  done
  for name in open-exnref open-i32 disconnected; do
    for version in "$name" "$name-run"; do
      binary_module "$version"
      echo '(assert_return (invoke "run") (i32.const 1))'
    done
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/check.wast"

cases=0
invalid_array() {
  local name="invalid-$cases" status=0
  cases=$((cases + 1))
  wasm-tools parse -o "$work/$name.wasm" <<<"(module $1 (func (export \"bad\") $2))"
  wasm-tools validate "$work/$name.wasm" 2>"$work/$name.err" || status=$?
  if [[ $status != 1 || ! -s $work/$name.err ]]; then
    echo "Expected validation failure for $1 $2" >&2
    exit 1
  fi
  expect_failure "$name" "$message" bad
}

while IFS='|' read -r message body; do
  invalid_array '(type (array (mut i32))) (type (array (mut i64))) (type (struct))' "(result i32) $body"
done <"$fixtures/operand.txt"
while IFS='|' read -r message body; do
  for width in 8 16 32; do
    invalid_array "(type \$a (array i$width)) (data \"abcd\")" "(param (ref \$a)) local.get 0 $body"
  done
done <"$fixtures/immutable.txt"
while IFS='|' read -r message body; do
  invalid_array '(type (array (mut i32))) (data "abcd")' "$body"
done <"$fixtures/segment.txt"
test "$cases" = 26
while IFS='|' read -r message body; do
  invalid_array '(type (array (mut i8))) (type (array (mut i32))) (type (array (mut i16))) (type (array i16))' "(result i32) $body"
done <"$fixtures/packed.txt"
test "$cases" = 35
