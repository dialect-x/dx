source "$work/recovery.sh" --batch
cp "$fixtures/"*.dx "$work/"
probes=(list joined indices bodies page)
programs=(check bits "${probes[@]}")
compile_recovered "${programs[@]}" suffix names
for name in "${probes[@]}"; do queue_recovery "$name" "$name-one" probe; done
queue_recovery bits bits-one count
queue_recovery check check-one suffix
queue_recovery suffix suffix-one suffix
queue_recovery suffix suffix-all

variant() {
  local source=$1 name=$2 extra=$3 after=${4-}
  local words='array.new_fixed $words 0'
  if [[ $name == imported ]]; then words='call $in'; fi
  sed -e "s/;; extra/$extra/" -e "s/;; after/$after/" -e "s/array.new_fixed \$words 0/$words/" \
    "$fixtures/$source.wat" | wasm-tools parse - -o "$work/$name.wasm"
  wasm-tools validate "$work/$name.wasm"
}

# Only references to the packed arrays can cross the private layout boundary.
variant mixed nullable '(import "host" "maybe" (func (param (ref null $u)) (result (ref null $u))))'
variant mixed byte '(type $bytes (array (mut i8))) (import "host" "echo" (func (param (ref null $bytes)) (result (ref null $bytes))))'
for name in nullable byte; do queue_recovery "$name" "$name-one" probe; done
variant mixed host '(import "host" "leak" (func (param eqref)))'
variant mixed export '(func (export "leak") (result (ref $baseA)) i32.const 1 call $make)'
variant mixed global '(global (export "leak") (ref null $baseA) ref.null $baseA)'
variant mixed table '(table (export "leak") 1 eqref)'
variant mixed tag '(tag (export "leak") (param (ref $baseA)))'
variant mixed func '(func (type $markerB))'
for name in host export global table tag func; do
  expect_failure "$name" 'unsupported operand type at instruction 2' probe
done
variant mixed call '' 'f64.const 0 i64.const 0 ref.null $markerB call_ref $markerB'
expect_failure call 'unsupported function signature or mismatched tail call results' probe

variant numeric imported '(import "lib" "words" (func $in (result (ref $words))))'
variant numeric ignored '(import "lib" "ignore" (func (param (ref $words))))'
variant numeric unused '(func (export "unused") (result eqref) call $make)'
variant numeric stored '(global (ref $words) array.new_fixed $words 0)'
for name in imported ignored unused stored; do
  expect_failure "$name" 'unsupported operand type at instruction 1' size
done

for name in mixed sibling parents numeric; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
done
queue_recovery numeric numeric-one size
queue_recovery mixed mixed-scalar numeric
queue_recovery mixed mixed-one probe
queue_recovery mixed mixed-all
queue_recovery sibling sibling-all
queue_recovery sibling sibling-one read
queue_recovery parents parents-all
queue_recovery parents record record
queue_recovery parents array array
recover_queued

for name in check-one suffix-one bits-one mixed-one mixed-all numeric-one nullable-one byte-one; do
  grep -Fq '(namespace recovered-layout' "$work/$name.dx"
done
grep -Fq '(array/T i32/T)' "$work/bits-one.dx"
grep -Fq ':wasm/structural' "$work/mixed-scalar.dx"
if grep -F 'recovered-layout' "$work/"{mixed-scalar,list-one}.dx; then exit 1; fi
if grep -E ':wasm/structural|\(fn/type |\(wasm/rec ' "$work/"mixed-{one,all}.dx; then exit 1; fi
test "$(grep -Fo ':wasm/structural' "$work/list-one.dx" | wc -l)" = 6
test "$(grep -Fo '(wasm/rec ' "$work/list-one.dx" | wc -l)" = 2

source "$fixtures/cycles.sh"
prepare_cycles
source "$fixtures/arrays.sh"
prepare_arrays
compile_recovered cycle-all apply client-one family-all selected \
  test reader {abstract,packed}-client-one {abstract,packed}{,-client}-all \
  "${programs[@]/%/-one}" suffix-{one,all} mixed-{scalar,one,all} numeric-one \
  nullable-one byte-one sibling-{all,one} parents-all record array
for name in "${programs[@]}"; do queue_recovery "$name-one" "$name-again"; done
repeat=(mixed-one mixed-all cycle-all family-all packed-all packed-client-all)
for name in "${repeat[@]}"; do queue_recovery "$name" "$name-again"; done
compile_recovered "${programs[@]/%/-again}" "${repeat[@]/%/-again}"

{
  check_cycles
  check_arrays
  check_scalar_calls check suffix again -1:-1 0:2
  check_scalar_calls bits count again -1:1 0:2 31:2 32:1 33:2 64:2 65:1
  for name in list joined; do check_scalar_calls "$name" probe again -1:-1 0:0 1:1 42:42; done
  check_scalar_calls indices probe again 0:0 1:1 127:127 -1:-15
  check_scalar_calls bodies probe again 2:29 1:16 3:-15
  check_scalar_calls page probe again 0:-10 2:42 3:27
  binary_module names
  echo '(register "names")'
  for name in suffix suffix-one suffix-all; do
    binary_module "$name"
    echo '(register "lib")'
    cat "$fixtures/suffix.wast"
  done
  binary_module mixed-scalar
  echo '(assert_return (invoke "numeric") (i32.const 7))'
  for name in mixed mixed-{one,all}{,-again} nullable-one byte-one; do
    binary_module "$name"
    echo '(assert_return (invoke "probe" (i32.const 0)) (i32.const 0))'
    echo '(assert_return (invoke "probe" (i32.const 1)) (i32.const 1))'
    if [[ $name == mixed || $name == mixed-all* ]]; then
      echo '(assert_return (invoke "numeric") (i32.const 7))'
    fi
  done
  binary_module numeric-one
  echo '(assert_return (invoke "size") (i32.const 0))'
  for name in sibling sibling-all sibling-one; do
    binary_module "$name"
    echo '(assert_return (invoke "read" (i32.const 42)) (i32.const 42))'
    if [[ $name != sibling-one ]]; then echo '(assert_return (invoke "other") (i32.const 0))'; fi
  done
  for name in parents parents-all record array; do binary_module "$name" "\$$name"; done
  for make in parents parents-all; do
    echo "(register \"make\" \$$make)"
    for use in parents parents-all; do
      echo "(register \"records\" \$$use) (register \"arrays\" \$$use)"
      cat "$fixtures/parents.wast"
    done
    echo '(register "records" $record) (register "arrays" $array)'
    cat "$fixtures/parents.wast"
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/check.wast"
