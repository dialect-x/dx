prepare_results() {
  local name
  for name in required field result both; do
    rename_import "$fixtures/nullable-link" read "read_$name"
  done
  for name in empty single pair wide; do
    wasm-tools validate "$work/$name-out.wasm"
    expect_failure "$name-out" 'unsupported function signature or mismatched tail call results' outside
  done
  wasm-tools validate "$work/nullable-out.wasm"
  expect_failure nullable-out 'unsupported function signature or mismatched tail call results' same
  recover_source nullable-out nullable-distinct distinct
  for name in arity nullable; do
    recover_source "$name" "$name-all"
    test "$(grep -o '(struct ' "$work/$name-all.dx" | wc -l)" = 4
  done
}

check_arity() {
  local name=$1 expected=$2 path
  binary_module "$name"
  for path in {original,rebuilt}-{apply,visit,cross}; do
    echo "(assert_return (invoke \"$path\" (ref.extern 37)) $expected)"
  done
}

check_results() {
  local name field
  binary_module arity
  echo '(register "original")'
  binary_module arity-all
  echo '(register "rebuilt")'
  check_arity empty ''
  check_arity single '(i32.const 17)'
  check_arity pair '(ref.extern 37) (i32.const 23)'
  check_arity wide '(ref.extern 37) (i64.const 29)'

  for name in nullable nullable-all nullable-again; do
    binary_module "$name"
    echo '(register "lib")'
    binary_module nullable-client
    echo '(assert_return (invoke "run") (i32.const 1))'
    binary_module nullable-link-read_result
    for field in required field both; do
      reject_client "nullable-link-read_$field"
    done
  done
}
