# A live reference to a duplicate signature occupies the same canonical slot.
conflict() {
  local name=$1 extra=$2 ops=$3 message=$4
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module
  (rec (type (sub (struct (field i32))))
    (type (sub final 0 (struct (field i32 i32)))) (type (func (param f64 i64))))
  (rec (type (sub (struct (field i32))))
    (type (sub final 3 (struct (field i32 i32)))) (type (func (param f64 i64))))
  $extra
  (func (export "both") (param anyref funcref) (result i32) $ops i32.add))
WAT
  wasm-tools validate "$work/$name.wasm"
  expect_failure "$name" "$message" both
}

prepare_markers() {
  local read='local.get 0 ref.cast (ref 1) struct.get 1 1'
  local use='local.get 1 ref.test (ref 5)'
  local wrapper='(type (struct (field (ref 1))))'
  local nested='local.get 0 ref.cast (ref 6) struct.get 6 0 struct.get 1 1'
  local signature='unsupported function signature or mismatched tail call results'
  local operand='unsupported operand type at instruction 3'
  conflict direct '' "$read $use" "$signature"
  conflict reverse '' "$use $read" "$operand"
  conflict nested "$wrapper" "$nested $use" "$signature"
  conflict reverse-nested "$wrapper" "$use $nested" "$operand"
  conflict child '(type (sub final 0 (struct (field i32 i32 i32))))' \
    "local.get 0 ref.cast (ref 6) struct.get 6 2 $use" "$signature"

  recover_source identity identity-one probe
  test "$(grep -Ec '^\(wasm/rec .* \(FnRef f64/T .* \[\]\)\]\)' "$work/identity-one.dx")" = 2
  if grep -F '(export/fn/type ' "$work/identity-one.dx"; then exit 1; fi
  recover_source marker marker-all
  awk '/^\(export\/struct R/ { n++ ; next }
    /^\(export\/fn\/type R/ && n == 2 { n++ ; next }
    /^\(wasm\/rec / && n == 3 { found=1 }
    { n=0 }
    END { exit !found }' "$work/marker-all.dx"
  sed 's/f64 i64/f64 f32/' "$fixtures/reader.wat" | wasm-tools parse - -o "$work/changed.wasm"
  recover_source reader reader-all
  recover_source changed changed-all
}

check_markers() {
  local name make use
  for name in identity identity-one identity-again; do
    binary_module "$name"
    echo '(assert_return (invoke "probe" (i32.const 42)) (i32.const 42))'
    echo '(assert_return (invoke "probe" (i32.const -1)) (i32.const -1))'
  done
  for make in marker marker-all; do
    binary_module "$make"
    echo '(register "lib")'
    for use in reader reader-all changed changed-all; do
      binary_module "$use"
      echo '(register "reader")'
      cat "$fixtures/marker.wast"
      if [[ $use == reader* ]]; then
        echo '(assert_return (invoke "run") (i32.const 42))'
      else
        echo '(assert_trap (invoke "run") "cast failure")'
      fi
    done
  done
}
