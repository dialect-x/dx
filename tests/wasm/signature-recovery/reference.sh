references=(host required peer object callable)

prepare_references() {
  local name
  for name in refs refs-outside positions visitor outside-visit outside-make disconnected ordered reader; do
    wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
    wasm-tools validate "$work/$name.wasm"
  done
  expect_failure refs-outside 'unsupported function signature or mismatched tail call results' keep
  for name in outside-visit outside-make; do
    expect_failure "$name" 'unsupported function signature or mismatched tail call results' outside
  done
  recover_source refs refs-all
  test "$(grep -o '(struct ' "$work/refs-all.dx" | wc -l)" = "${#references[@]}"
  for name in "${references[@]}"; do
    queue_recovery refs "$name-one" "keep_$name"
  done
  queue_recovery positions positions-all
  queue_recovery positions visit-one visit
  queue_recovery positions make-one make
  queue_recovery disconnected disconnected-one outside
  recover_queued
  grep -Fq '(fn/type ' "$work/disconnected-one.dx"
  grep -Fq '(wasm/rec ' "$work/disconnected-one.dx"
  queue_recovery ordered ordered-one sum
  queue_recovery ordered ordered-all
}

check_references() {
  local name current next
  # WAST accepts any non-null function for a ref.func assertion.
  # Exclude replacement functions and also exercise an independent callback with a counter.
  for name in refs refs-all refs-again callable-one; do
    wasm-tools print "$work/$name.wasm" >"$work/$name.print"
    if grep -E '\(import |ref\.func |\(elem ' "$work/$name.print" >&2; then return 1; fi
  done
  for name in refs refs-all refs-again "${references[@]/%/-one}"; do
    binary_module "$name" "\$$name"
  done
  for current in refs refs-all refs-again; do
    case $current in
      refs) next=refs-all ;;
      refs-all) next=refs-again ;;
      refs-again) next=refs ;;
    esac
    echo "(register \"lib\" \$$current) (register \"next\" \$$next)"
    for name in "${references[@]}"; do
      echo "(register \"single\" \$$name-one)"
      cat "$work/$name.wast"
    done
  done
  for name in positions positions-all positions-again visit-one; do
    binary_module "$name"
    echo '(register "lib")'
    if [[ $name == visit-one ]]; then binary_module make-one; fi
    echo '(register "factory")'
    binary_module visitor
    cat <<'WAST'
(assert_return (invoke "run" (ref.extern 42)) (ref.extern 42))
(assert_return (invoke "run" (ref.null extern)) (ref.null extern))
(assert_return (invoke "fresh") (i32.const 1))
WAST
  done
  for name in ordered ordered-one ordered-all; do
    binary_module "$name"
    echo '(register "lib")'
    binary_module reader
    echo '(assert_return (invoke "read") (i32.const 42))'
  done
}
