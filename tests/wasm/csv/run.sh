build_checker
cp tests/csv-fixture.dx "$work/"
compile_fixture csv-fixture.dx std/*.dx >"$work/csv.wasm"
"${engine[@]}" --preload "csv=$work/csv.wasm" "$work/check.wasm" | python3 tests/csv-reference.py

# The prefix parser must validate the discarded rows without decoding their fields.
{
  binary_module csv
  echo '(assert_return (invoke "prefix-error" (i32.const 16384)) (i32.const 196615))'
} >"$work/prefix.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y -C collector=null \
  -O gc-heap-initial-size=4194304,gc-heap-reservation=4194304,gc-heap-may-move=n "$work/prefix.wast"

# Leave enough space for the source and record but not a temporary string for every quote.
cp tests/wasm/csv/writer.dx "$work/"
compile_fixture writer.dx std/*.dx >"$work/writer.wasm"
{
  binary_module writer
  echo '(assert_return (invoke "dense") (i32.const 393218))'
  echo '(assert_return (invoke "repeated" (i32.const 2)) (i32.const 131072))'
  echo '(assert_trap (invoke "repeated" (i32.const 32768)) "unreachable")'
  echo '(assert_trap (invoke "invalid" (i32.const 55296)) "unreachable")'
  echo '(assert_trap (invoke "invalid" (i32.const 57343)) "unreachable")'
} >"$work/writer.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y \
  -O gc-heap-initial-size=4194304,gc-heap-reservation=4194304,gc-heap-may-move=n "$work/writer.wast"
