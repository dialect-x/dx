visitor_exports=(dispatch tail keep produce)

prepare_visitors() {
  local name
  for name in visits visits-client visits-import indirect indirect-client chain chain-client {node,pair}-{outside,nested}; do
    wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
    wasm-tools validate "$work/$name.wasm"
  done
  for name in visits-import {node,pair}-{outside,nested}; do
    expect_failure "$name" 'unsupported function signature or mismatched tail call results' run
  done
  # Link each selected export from its own instance.
  sed -E 's/import "lib" "([^"]+)"/import "\1" "\1"/' "$fixtures/visits-client.wat" |
    wasm-tools parse - -o "$work/visits-selected.wasm"
  sed 's/"dispatch"/"tail"/' "$fixtures/indirect-client.wat" |
    wasm-tools parse - -o "$work/indirect-tail.wasm"
  for name in visits indirect chain; do
    queue_recovery "$name" "$name-all"
  done
  queue_recovery indirect indirect-one dispatch
  for name in "${visitor_exports[@]}"; do
    queue_recovery visits "visits-$name" "$name"
  done
  recover_queued
  for name in all "${visitor_exports[@]}"; do
    test "$(grep -o '(struct ' "$work/visits-$name.dx" | wc -l)" = 1
  done
}

check_visitors() {
  local name export_name
  for name in visits selected visits-all visits-again; do
    if [[ $name == selected ]]; then
      for export_name in "${visitor_exports[@]}"; do
        binary_module "visits-$export_name" "\$$export_name"
        echo "(register \"$export_name\")"
      done
      echo '(assert_return (invoke $keep "keep" (ref.null func)) (ref.null func))'
      binary_module visits-selected
    else
      binary_module "$name"
      echo '(register "lib")'
      echo '(assert_return (invoke "keep" (ref.null func)) (ref.null func))'
      binary_module visits-client
    fi
    cat <<'WAST'
(assert_return (invoke "run") (i32.const 42))
(assert_return (invoke "next") (i32.const 42))
(assert_return (invoke "nested") (i32.const 42))
(assert_trap (invoke "missing") "null function reference")
WAST
  done
  for name in indirect indirect-all indirect-all-again indirect-one indirect-one-again; do
    binary_module "$name"
    echo '(register "lib")'
    binary_module indirect-client
    echo '(assert_return (invoke "check") (i32.const 42))'
    if [[ $name != indirect-one* ]]; then
      binary_module indirect-tail
      echo '(assert_return (invoke "check") (i32.const 42))'
    fi
  done
  for name in chain chain-all; do
    binary_module "$name"
    echo '(register "lib")'
    binary_module chain-client
    echo '(assert_return (invoke "check") (i32.const 43))'
  done
}
