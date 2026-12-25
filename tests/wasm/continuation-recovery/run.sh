source "$work/recovery.sh"
validate_recovery+=(--features stack-switching)
build_checker

# The callback reaches point through its continuation parameter even when only id is selected.
first=(direct erased trait selected)
for name in direct erased trait; do cp "$fixtures/$name.dx" "$work/"; done
for name in inherited required nullable point stored global table copy; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
  "${validate_recovery[@]}" "$work/$name.wasm"
  case $name in
    copy) recover_source copy copy-1 run ;;
    point) recover_source point selected id; recover_source point point-1 ;;
    *) recover_source "$name" "$name-1" ;;
  esac
  first+=("$name-1")
done
compile_recovered "${first[@]}"
for name in inherited required nullable; do recover_source "$name-1" "$name-2"; done
recover_source copy-1 copy-2 run
compile_recovered inherited-2 required-2 nullable-2 copy-2
"${engine[@]}" --dir "$work::." "$work/check.wasm"

# Mutable fields are invariant and narrowing immutable fields must preserve continuation identity.
bad_field() {
  local name=$1 parent=$2 child=$3
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module
  (type \$step (func (param i32) (result i32)))
  (type \$wide (func (param i64) (result i32)))
  (type \$k (cont \$step))
  (type \$other (cont \$wide))
  (type \$root (sub (struct (field $parent))))
  (type \$leaf (sub final \$root (struct (field $child))))
  (func (export "run") (param (ref \$leaf))))
WAT
  reject_recovery "$name" run
  printf '%s\n' 'unsupported function signature or mismatched tail call results' | cmp - "$work/$name.err"
}
bad_field bad-erased '(mut contref)' '(mut (ref null $k))'
bad_field bad-mutability '(mut (ref null $k))' '(mut (ref $k))'
bad_field bad-null '(ref $k)' '(ref null $k)'
bad_field bad-width '(ref $k)' '(ref $other)'
bad_field bad-function '(ref null $k)' funcref
bad_field bad-any contref anyref

# Wasmtime cannot yet compile these GC operations with stack switching.
node --v8-options >"$work/options"
if grep -Fq -- '--experimental-wasm-wasmfx' "$work/options"; then
  node --experimental-wasm-wasmfx tests/continuation-recovery.mjs "$work"
else
  echo 'Validated GC continuations without execution (V8 lacks WasmFX)' >&2
fi
