source "$work/recovery.sh"
source "$fixtures/cycle.sh"
prepare_cycles
source "$fixtures/sibling.sh"
prepare_siblings
source "$fixtures/group.sh"
prepare_groups
source "$fixtures/mixed.sh"
prepare_mixed
source "$fixtures/member.sh"
prepare_members
source "$fixtures/earlier.sh"
prepare_earlier
source "$fixtures/storage.sh"
prepare_storage
# Both branches widen the first value, so the fallthrough call needs a cast.
for name in branch fail; do
  op=br_on_cast
  if [[ $name == fail ]]; then op=br_on_cast_fail; fi
  sed "s/br_on_cast/$op/" "$fixtures/branch.wat" >"$work/$name.wat"
  sed 's/ref.cast (ref $t) //' "$work/$name.wat" | wasm-tools parse -o "$work/$name-invalid.wasm"
  reject_recovery "$name-invalid" run
  echo 'unsupported operand type at instruction 4' | cmp - "$work/$name-invalid.err"
  wasm-tools parse "$work/$name.wat" -o "$work/$name.wasm"
  recover_source "$name" "$name-all"
done
for name in provider foreign mark pair cast read; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
done
recover_source mark mark-all
recover_source pair pair-all
recover_source mark mark-test test
recover_source pair pair-read read
recover_source cast cast-all
recover_source read read-all
cp "$fixtures"/{api,direct}.dx "$work/"
compile_recovered mark-all pair-all mark-test pair-read api direct cast-all branch-all fail-all read-all \
  self-all mutual-all self-run mutual-run "${sibling_builds[@]}" "${group_builds[@]}" "${mixed_builds[@]}" \
  "${member_builds[@]}" "${earlier_builds[@]}" outside-f storage-all storage-run
for name in earlier member mixed mark storage; do
  recover_source "$name-all" "$name-again"
done
recover_source direct direct-all
for name in self mutual; do
  recover_source "$name-all" "$name-again"
  recover_source "$name-all" "$name-all-run" run
done
compile_recovered earlier-again member-again mixed-again mark-again storage-again \
  direct-all self-again mutual-again self-all-run mutual-all-run
for name in self mutual; do recover_source "$name-again" "$name-again-run" run; done
compile_recovered self-again-run mutual-again-run

build_checker
"${engine[@]}" --dir "$work::." "$work/check.wasm"

{
  cat <<'WAST'
(module $host
  (global $calls (export "calls") (mut i32) (i32.const 0))
  (func (export "tick")
    global.get $calls i32.const 1 i32.add global.set $calls))
(register "host")
WAST
  check_siblings
  check_groups
  check_mixed
  check_members
  check_earlier
  check_storage
  binary_module provider '$provider'
  echo '(register "host" $provider)'
  calls=0
  for name in mark mark-all mark-again; do
    binary_module "$name"
    echo '(assert_return (invoke "test") (i32.const 1))'
    for entry in direct stored; do
      calls=$((calls + 1))
      echo "(assert_return (invoke \"$entry\"))"
      echo "(assert_return (get \$host \"calls\") (i32.const $calls))"
    done
    cat <<'WAST'
(register "entry")
(module
  (import "entry" "seed" (global $seed funcref))
  (func (export "missing") (result i32) global.get $seed ref.is_null))
(assert_return (invoke "missing") (i32.const 0))
WAST
  done
  binary_module mark-test
  echo '(assert_return (invoke "test") (i32.const 1))'
  binary_module foreign
  echo '(register "host")'
  for name in pair pair-all pair-read; do
    binary_module "$name"
    echo '(assert_return (invoke "read") (i32.const 7) (i64.const 42))'
  done
  echo '(register "host" $provider)'
  binary_module api
  cat "$fixtures/calls.wast"
} >"$work/check.wast"
scripts=("$work/check.wast")

for name in cast direct cast-all direct-all; do
  {
    cat "$fixtures/cast-host.wast"
    binary_module "$name" '$subject'
    cat "$fixtures/cast.wast"
    case $name in
      direct*) echo '(assert_return (invoke $subject "require") (i32.const 0))' ;;
      *) echo '(assert_return (invoke $subject "require"))' ;;
    esac
    echo '(assert_return (get $source "calls") (i32.const 8))'
    echo '(assert_return (get $source "marks") (i32.const 1))'
  } >"$work/$name.wast"
  scripts+=("$work/$name.wast")
done

for name in branch fail branch-all fail-all read read-all; do
  {
    if [[ $name == read* ]]; then cat "$fixtures/read-host.wast"; fi
    binary_module "$name"
    if [[ $name == read* ]]; then cat "$fixtures/read.wast"; else cat "$fixtures/branch.wast"; fi
  } >"$work/$name.wast"
  scripts+=("$work/$name.wast")
done
check_cycles
wasmtime wast "${scripts[@]}"
