# Recover twice to detect boxing or signature changes introduced by the first rebuild.
check_unboxed() {
  wasm-tools print "$work/$1.wasm" >"$work/$1.wat"
  if grep -Fq struct.new "$work/$1.wat"; then
    echo "Unexpected boxed result in $1" >&2
    exit 1
  fi
}
wasm-tools parse - -o "$work/import-0.wasm" <<'WAT'
(module
  (import "host" "supply" (func $supply (result i32 i64)))
  (func (export "run") (result i32)
    call $supply i32.wrap_i64 i32.add))
WAT
for pass in 1 2; do
  recover "import-$((pass - 1))" "import-$pass" run
  inspect direct "import-$pass.wasm"
  check_unboxed "import-$pass"
  {
    cat <<'WAST'
(module $host
  (global $count (mut i32) (i32.const 0))
  (func (export "supply") (result i32 i64)
    global.get $count i32.const 1 i32.add global.set $count
    i32.const 19 i64.const 4294967319)
  (func (export "calls") (result i32) global.get $count))
(register "host")
WAST
    binary_module "import-$pass"
    echo '(assert_return (invoke "run") (i32.const 42))'
    echo '(assert_return (invoke $host "calls") (i32.const 1))'
  } >>"$work/check.wast"
done

for kind in i64 array; do
  if [[ $kind == i64 ]]; then
    result=i64
    produce='i64.const 23'
    consume=i32.wrap_i64
  else
    result='(ref null $a)'
    produce='i32.const 23 array.new_fixed $a 1'
    consume='i32.const 0 array.get $a'
  fi
  types="(type \$a (array (mut i32))) (type \$f (func (result i32 $result)))"
  wasm-tools parse - -o "$work/$kind-provider.wasm" <<WAT
(module $types
  (func (export "supply") (type \$f) i32.const 19 $produce))
WAT
  wasm-tools parse - -o "$work/$kind-0.wasm" <<WAT
(module $types
  (table (export "slots") 1 funcref)
  (func (export "run") (result i32)
    i32.const 0 call_indirect (type \$f) $consume i32.add))
WAT
  recover "$kind-0" "$kind-1"
  recover "$kind-1" "$kind-2" slots run
  for pass in 0 1 2; do
    if [[ $pass != 0 ]]; then
      if [[ $kind == array ]]; then
        grep -Eq '\(type/alias/private [^ ]+ \(array/T i32/T\)\)' "$work/$kind-$pass.dx"
      fi
      check_unboxed "$kind-$pass"
    fi
    {
      binary_module "$kind-provider"
      echo '(register "provider")'
      binary_module "$kind-$pass" '$consumer'
      echo '(register "consumer")'
      echo '(assert_trap (invoke "run") "uninitialized element")'
      cat <<WAST
(module $types
  (import "provider" "supply" (func \$supply (type \$f)))
  (import "consumer" "slots" (table 1 funcref))
  (elem (i32.const 0) func \$supply))
(assert_return (invoke \$consumer "run") (i32.const 42))
WAST
    } >>"$work/check.wast"
  done
done
