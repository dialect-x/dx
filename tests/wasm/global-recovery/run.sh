source "$work/recovery.sh"
build_checker
inspect() {
  local name=$1
  shift
  "${engine[@]}" --dir "$work::." "$work/check.wasm" "$name.wasm" "$@"
}
reject_slots() {
  local name index declaration
  while IFS='|' read -r name index declaration; do
    echo "(module $declaration)" | wasm-tools parse - -o "$work/$name.wasm"
    reject_recovery "$name" slot
    echo "unsupported global type at index $index" | cmp - "$work/$name.err"
  done
}
check_exports() {
  local name=$1
  shift
  for module in "$name" "$name-rebuilt"; do
    inspect "$module" "$@"
  done
}

wasm-tools parse "$fixtures/collision.wat" -o "$work/collision.wasm"
recover_module collision collision-rebuilt
check_exports collision signal fire
for fragment in '(global (mut cell)' '(global (mut g1)' '(tag tag0 ' \
    '[(p0 i32/T) (p1 i32/T)]' '(global/set g1 ' '(throw tag0 '; do
  grep -Fq "$fragment" "$work/collision-rebuilt.dx"
done
for module in collision collision-rebuilt; do
  {
    binary_module "$module"
    cat <<'WAST'
(register "subject")
(module
  (import "subject" "signal" (tag $signal (param i32)))
  (import "subject" "fire" (func $fire (param i32 i32)))
  (func (export "payload") (result i32)
    block (result i32)
      try_table (catch $signal 0) i32.const 5 i32.const 11 call $fire end
      unreachable
    end))
(assert_return (invoke "payload") (i32.const 19))
WAST
  } >>"$work/check.wast"
done

wasm-tools parse "$fixtures/globals.wat" -o "$work/globals.wasm"
recover_module globals globals-rebuilt
check_exports globals counter alias seed wide fixed large add
for fragment in '(import/global seed ' '(global (mut local) i32/T (global/get seed))' \
    '(global/set local ' '(global/get local)' '(export "alias" (global local))'; do
  grep -Fq "$fragment" "$work/globals-rebuilt.dx"
done
for module in globals globals-rebuilt; do
  {
    cat <<'WAST'
(module $env
  (global (export "seed") i32 (i32.const 40))
  (global (export "wide") (mut i64) (i64.const 1)))
(register "env")
WAST
    binary_module "$module" '$subject'
    cat "$fixtures/globals.wast"
    binary_module "$module"
    echo '(assert_return (get "counter") (i32.const 40))'
    echo '(assert_return (get "wide") (i64.const 9007199254740995))'
  } >>"$work/check.wast"
done

source "$fixtures/function.sh"
source "$fixtures/reference.sh"
source "$fixtures/fields.sh"
source "$fixtures/memory.sh"
source "$fixtures/table.sh"
source "$fixtures/imports.sh"
source "$fixtures/positional.sh"
source "$fixtures/elements.sh"
source "$fixtures/segment.sh"
wasmtime wast -W gc=y,function-references=y,exceptions=y,threads=y,multi-memory=y "$work/check.wast"
