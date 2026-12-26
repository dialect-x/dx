prepare_arrays() {
  local name
  for name in abstract{,-client} packed{,-client} callback nested immutable; do
    wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
  done
  for name in callback nested; do
    wasm-tools validate "$work/$name.wasm"
    expect_failure "$name" 'unsupported function signature or mismatched tail call results' run
  done
  reject_recovery immutable run
  echo 'unsupported operand type at instruction 3' | cmp - "$work/immutable.err"

  queue_recovery abstract test test
  queue_recovery abstract-client abstract-client-one read
  queue_recovery packed reader read
  queue_recovery packed-client packed-client-one run
  for name in abstract{,-client} packed{,-client}; do
    queue_recovery "$name" "$name-all"
  done
  recover_queued
  grep -Fq '(immutable-array/T (Nullable eq/T)) :wasm/structural' "$work/test.dx"
  for name in reader packed-client-one; do
    test "$(grep -Fo ':wasm/structural' "$work/$name.dx" | wc -l)" = 4
  done
}

check_arrays() {
  local name make use client
  for name in test reader abstract{,-all} packed{,-all,-all-again}; do
    binary_module "$name" "\$$name"
    echo "(register \"$name\")"
  done
  for make in abstract{,-all}; do
    echo "(register \"api\" \$$make)"
    for use in abstract{,-all}; do
      echo "(register \"use\" \$$use)"
      cat "$fixtures/abstract.wast"
    done
    for client in abstract-client{,-one,-all}; do
      binary_module "$client"
      cat "$fixtures/integer.wast"
    done
    cat <<'WAST'
(module
  (type $root (sub (array anyref)))
  (type $other (sub final $root (array eqref)))
  (import "api" "other" (func $other (param i32) (result (ref $other))))
  (export "make" (func $other)))
(register "api")
WAST
    reject_layouts abstract-client{,-one,-all}
  done

  for make in packed{,-all,-all-again}; do
    echo "(register \"api\" \$$make)"
    cat "$fixtures/packed-values.wast"
    for use in packed{,-all,-all-again}; do
      echo "(register \"use\" \$$use)"
      cat "$fixtures/packed.wast"
    done
    for client in packed-client{,-one,-all,-all-again}; do
      binary_module "$client"
      echo '(assert_return (invoke "run" (i32.const 255)) (i32.const -1))'
      if [[ $client != packed-client-one ]]; then cat "$fixtures/pair.wast"; fi
    done
    cat <<'WAST'
(module
  (rec (type $shape (struct (field i8))) (type $root (sub (array i8))))
  (rec (type $left (sub final $root (array i8))) (type $right (sub final $root (array i8))))
  (import "api" "swap" (func $swap (param i32) (result (ref $right))))
  (export "make" (func $swap)))
(register "api")
WAST
    reject_layouts packed-client{,-one,-all,-all-again}
  done
}
