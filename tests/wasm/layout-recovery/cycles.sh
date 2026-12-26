prepare_cycles() {
  local name
  for name in cycle cycle-client family family-client; do
    wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
  done
  sed 's/field (ref null $right)/field (ref null $left)/' "$fixtures/cycle-client.wat" |
    wasm-tools parse - -o "$work/edge.wasm"
  sed 's/field (ref null $left)/field (ref $left)/' "$fixtures/cycle-client.wat" |
    wasm-tools parse - -o "$work/required.wasm"
  sed 's/param i32/param i64/' "$fixtures/cycle-client.wat" |
    wasm-tools parse - -o "$work/wide.wasm"
  sed 's/field (ref null $left)/field (mut (ref null $left))/' "$fixtures/cycle-client.wat" |
    wasm-tools parse - -o "$work/mutable.wasm"
  sed 's/final $left/final $right/' "$fixtures/family-client.wat" |
    wasm-tools parse - -o "$work/other.wasm"
  sed 's/field i16/field i8/' "$fixtures/family-client.wat" |
    wasm-tools parse - -o "$work/short.wasm"
  sed 's/field anyref/field eqref/' "$fixtures/family-client.wat" |
    wasm-tools parse - -o "$work/eq.wasm"
  for name in edge required wide mutable other short eq; do
    wasm-tools validate "$work/$name.wasm"
  done
  expect_failure mutable 'unsupported function signature or mismatched tail call results' left
  queue_recovery cycle cycle-all
  queue_recovery cycle apply apply
  queue_recovery cycle-client client-one left
  queue_recovery family family-all
  queue_recovery family selected read
  recover_queued
  test "$(grep -Fo ':wasm/structural' "$work/selected.dx" | wc -l)" = 5
}

reject_layouts() {
  local name
  for name in "$@"; do
    echo '(assert_unlinkable'
    binary_module "$name"
    echo '"incompatible import type")'
  done
}

check_cycles() {
  local name make client use
  for name in cycle{,-all,-all-again} family{,-all,-all-again} apply selected; do
    binary_module "$name" "\$$name"
  done
  for make in cycle{,-all,-all-again}; do
    echo "(register \"lib\" \$$make)"
    cat "$fixtures/tail.wast"
    for client in cycle-client client-one; do
      binary_module "$client"
      echo '(register "client")'
      cat "$fixtures/head.wast"
      for use in apply cycle{,-all,-all-again}; do
        echo "(register \"use\" \$$use)"
        if [[ $use != apply ]]; then cat "$fixtures/cycle.wast"; fi
        cat "$fixtures/apply.wast"
      done
    done
    reject_layouts edge required wide
  done
  echo '(register "selected" $selected)'
  for make in family{,-all,-all-again}; do
    echo "(register \"api\" \$$make)"
    binary_module family-client
    reject_layouts other short eq
    cat "$fixtures/value.wast"
    for use in family{,-all,-all-again}; do
      echo "(register \"use\" \$$use)"
      cat "$fixtures/family.wast"
    done
  done
}
