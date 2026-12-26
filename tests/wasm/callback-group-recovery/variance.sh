prepare_variance() {
  local name item message
  message='unsupported function signature or mismatched tail call results'
  variance_names=({struct,array,func}-{pair,first,last} func-later)
  variance_builds=(cycle-run)
  for name in "${variance_names[@]}"; do
    for item in "$name" "$name-client" "$name-null"; do
      wasm-tools parse "$work/$item.wat" -o "$work/$item.wasm"
    done
    queue_recovery "$name" "$name-produce" produce
    queue_recovery "$name" "$name-all"
  done
  recover_queued
  for name in "${variance_names[@]}"; do
    for item in "$name-produce" "$name-all"; do
      grep -q ':wasm/parent ' "$work/$item.dx"
      variance_builds+=("$item")
    done
  done
  for name in final-parent self-parent later-parent narrow-arg nullable-result absent-parent \
    recursive-arg narrow-any wide-any data-parent; do
    wasm-tools parse "$work/$name.wat" -o "$work/$name.wasm"
    if wasm-tools validate "$work/$name.wasm" 2>"$work/$name.validation"; then exit 1; fi
    grep -Eq 'sub type|supertypes' "$work/$name.validation"
    expect_failure "$name" "$message" run
  done
  for name in parent-cycle hidden-import hidden-table hidden-cast parents-16 parents-17 width-3 width-4; do
    wasm-tools parse "$work/$name.wat" -o "$work/$name.wasm"
    wasm-tools validate "$work/$name.wasm"
  done
  recover_source parent-cycle cycle-run run
  expect_failure hidden-import "$message" run
  expect_failure hidden-table 'unsupported call target or signature at index 1' run
  expect_failure hidden-cast 'unsupported operand type at instruction 1' run
  recover_source parents-16 parents-ok run
  expect_failure parents-17 'callback nesting exceeds the recovery limit of 16 signatures' run
  recover_source width-3 width-ok run
  expect_failure width-4 'callback expansion exceeds the recovery limit of 4096 signature nodes and slots' run
}

check_variance() {
  local name provider client
  for name in "${variance_names[@]}"; do
    for provider in "$name" "$name-produce" "$name-all"; do
      binary_module "$provider"
      echo '(register "api")'
      for client in "$name-client" "$name-null"; do
        binary_module "$client"
        echo '(assert_return (invoke "run") (i32.const 1))'
      done
    done
  done
}
