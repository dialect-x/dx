# Compare both dispatch signatures before and after recovering the chosen exports.
build_checker
wasm-tools parse "tests/wasm/$group/input.wat" -o "$work/original.wasm"
"${engine[@]}" --dir tools::. --dir std::std "$selected" --std-preopen --entry recover.dx build >"$work/recover.wasm"
assert_slot() {
  local name=$1 slot=$2
  printf '(assert_return (invoke "%s" (i32.const %d)) (i32.const %d))\n' "$name" "$slot" "$((41+slot))"
  printf '(assert_trap (invoke "%s" (i32.const %d)) "indirect call type mismatch")\n' "$name" "$((1-slot))"
  printf '(assert_trap (invoke "%s" (i32.const 2)) "out of bounds table access")\n' "$name"
}
for choice in all named ordinary; do
  labels=()
  if [[ $choice != all ]]; then labels=("$choice"); fi
  "${engine[@]}" "$work/recover.wasm" "${labels[@]}" <"$work/original.wasm" >"$work/$choice.dx"
  compile_fixture "$choice.dx" >"$work/$choice.wasm"
  for file in original "$choice"; do
    binary_module "$file"
    if [[ $choice != ordinary ]]; then assert_slot named 0; fi
    if [[ $choice != named ]]; then assert_slot ordinary 1; fi
  done >>"$work/check.wast"
done
"${engine[@]}" --dir "$work::." "$work/check.wasm"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/check.wast"

# A final function with identical slots must fail an open import.
fixtures=tests/wasm/cli-indirect-recovery
cp "$fixtures"/{open,parent}.dx "$work/"
compile_fixture open.dx >"$work/open.wasm"
compile_fixture parent.dx >"$work/parent.wasm"
wasm-tools validate "$work/parent.wasm"
wasm-tools print "$work/open.wasm" | grep -F '(sub (func (param i32) (result i32)))' >/dev/null
{
  binary_module open
  cat "$fixtures/open.wast"
  binary_module parent
  cat "$fixtures/parent.wast"
} >"$work/clients.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/clients.wast"

# An explicit recursion group must still put the parent before its child.
cp "$work/parent.dx" "$work/grouped.dx"
echo '(wasm/rec [Parent Child])' >>"$work/grouped.dx"
compile_fixture grouped.dx >"$work/grouped.wasm"
wasm-tools validate "$work/grouped.wasm"
wasm-tools print "$work/grouped.wasm" | grep -F '(sub final 0 (func (param anyref) (result eqref)))' >/dev/null
echo '(wasm/rec [Child Parent])' >>"$work/parent.dx"
reject_fixture 'parent before its child' parent.dx
cat >"$work/cycle.dx" <<'DX'
(fn/type Root (FnRef i32/T) :wasm/open :wasm/parent Child)
(fn/type Child (FnRef i32/T) :wasm/open :wasm/parent Root)
DX
reject_fixture '^cycle\.dx:2:54: cycle in WasmGC parents' cycle.dx

# Exercise erased, anonymous and named table signatures with the same call sites.
for layout in erased anonymous named; do
  annotation=
  case $layout in
    erased) element=funcref ;;
    anonymous) element='(Nullable (FnRef i32/T i32/T))' ;;
    named) element='(Nullable Read)'; annotation=':wasm/type Read' ;;
  esac
  cat >"$work/table-$layout.dx" <<DX
(fn/type Read (FnRef i32/T i32/T))
(fn/private read [(n i32/T)] i32/T $annotation (+ n 1))
(table slots $element 2)
(elements slots 0 [read])
(fn run [(i i32/T)] i32/T (table/call slots i [i32/T] i32/T :wasm/type (FnRef i32/T i32/T) 41))
(fn wrong [] i32/T (table/call slots 0 [bool/T] i32/T :wasm/type (FnRef bool/T i32/T) true))
DX
  compile_fixture "table-$layout.dx" >"$work/table-$layout.wasm"
  binary_module "table-$layout" >>"$work/tables.wast"
  cat >>"$work/tables.wast" <<'WAST'
(assert_return (invoke "run" (i32.const 0)) (i32.const 42))
(assert_trap (invoke "run" (i32.const 1)) "uninitialized element")
(assert_trap (invoke "run" (i32.const 2)) "out of bounds table access")
(assert_trap (invoke "wrong") "indirect call type mismatch")
WAST
done

# Identical fields in different modules must still give distinct dispatch signatures.
for name in alpha beta; do printf '(struct Value [(n i32/T)])' >"$work/$name.dx"; done
cp "$fixtures/record.dx" "$work/"
compile_fixture record.dx >"$work/record.wasm"
binary_module record >>"$work/tables.wast"
cat >>"$work/tables.wast" <<'WAST'
(assert_return (invoke "same") (i32.const 42))
(assert_trap (invoke "different") "indirect call type mismatch")
WAST
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/tables.wast"

# A native unit result contributes one i32, even beside an empty result list.
cp "$fixtures/unit.dx" "$work/"
compile_fixture unit.dx >"$work/unit.wasm"
wasm-tools validate "$work/unit.wasm"
binary_module unit >"$work/unit.wast"
cat >>"$work/unit.wast" <<'WAST'
(assert_return (invoke "notify"))
(assert_return (invoke "single") (i32.const 0))
(assert_return (invoke "boxed") (i32.const 0))
(assert_return (invoke "no-result" (i32.const 0)) (i32.const 0))
(assert_return (invoke "one-result" (i32.const 1)) (i32.const 0))
(assert_trap (invoke "no-result" (i32.const 1)) "indirect call type mismatch")
(assert_trap (invoke "one-result" (i32.const 0)) "indirect call type mismatch")
WAST
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/unit.wast"
cat >"$work/single.dx" <<'DX'
(fn/type Single (FnRef unit/T))
(fn/private single [] unit/T :wasm/type Single ())
(export/values "single" single)
DX
reject_fixture 'use export for a single native result' single.dx
