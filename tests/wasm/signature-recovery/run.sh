source "$work/recovery.sh"
build_checker
"${engine[@]}" --dir "$work::." "$work/check.wasm"

prepare_signatures() {
  local family=$1 callback=$2 distinct=$3 id
  shift 3
  local name
  for name in "$family-original" "$family-separate"; do
    wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
    wasm-tools validate "$work/$name.wasm"
  done
  expect_failure "$family-separate" 'unsupported function signature or mismatched tail call results' bad
  recover_source "$family-separate" "$family-distinct" "$distinct"
  recover_source "$family-original" "$family-all"
  test "$(grep -o '(struct ' "$work/$family-all.dx" | wc -l)" = "$#"
  for id in "$@"; do
    recover_source "$family-original" "$id-one" "${callback}_$id"
  done
}

check_signatures() {
  local family=$1 variant id
  shift
  for variant in original all again; do
    binary_module "$family-$variant"
    echo '(register "lib") (register "single")'
    for id in "$@"; do cat "$work/$id.wast"; done
  done
  # The original provider supplies both dispatch paths for each isolated callback.
  binary_module "$family-original"
  echo '(register "lib")'
  for id in "$@"; do
    binary_module "$id-one"
    echo '(register "single")'
    cat "$work/$id.wast"
  done
}

source "$fixtures/reference.sh"
prepare_references
source "$fixtures/visits.sh"
prepare_visitors
results=(i32 i64 f32 f64 v128)
inputs=(offset delta wide mixed)
prepare_signatures results read wide "${results[@]}"
prepare_signatures inputs compute swapped "${inputs[@]}"
compile_recovered refs-all "${references[@]/%/-one}" positions-all visit-one make-one disconnected-one ordered-one ordered-all \
  visits-all "${visitor_exports[@]/#/visits-}" indirect-all indirect-one chain-all \
  {results,inputs}-{distinct,all} "${results[@]/%/-one}" "${inputs[@]/%/-one}"
recover_source results-all results-again
recover_source inputs-all inputs-again
recover_source refs-all refs-again
recover_source positions-all positions-again
recover_source visits-all visits-again
recover_source indirect-all indirect-all-again
recover_source indirect-one indirect-one-again
compile_recovered results-again inputs-again refs-again positions-again visits-again indirect-{all,one}-again

{
  check_references
  check_visitors
  check_signatures results "${results[@]}"
  check_signatures inputs "${inputs[@]}"
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,simd=y "$work/check.wast"
