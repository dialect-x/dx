# The second pass must reproduce the same branch instructions and result vector.
wasm-tools parse - -o "$work/choice-0.wasm" <<'WAT'
(module
  (func (export "choose") (param i32) (result i32 i64)
    local.get 0
    if (result i32 i64)
      i32.const 1 i64.const 2
    else
      i32.const 3 i64.const 4
    end))
WAT
for pass in 1 2; do
  recover "choice-$((pass - 1))" "choice-$pass" choose
  check_unboxed "choice-$pass" strict
  binary_module "choice-$pass" >>"$work/check.wast"
  cat >>"$work/check.wast" <<'WAST'
(assert_return (invoke "choose" (i32.const 0)) (i32.const 3) (i64.const 4))
(assert_return (invoke "choose" (i32.const 1)) (i32.const 1) (i64.const 2))
(assert_return (invoke "choose" (i32.const -7)) (i32.const 1) (i64.const 2))
WAST
done
cmp "$work/choice-1.wasm" "$work/choice-2.wasm"

# Full recovery checks the exact exports, including the absence of private helpers.
for visibility in private public; do
  export_clause=
  if [[ $visibility == public ]]; then export_clause='(export "supply")'; fi
  wasm-tools parse - -o "$work/$visibility-0.wasm" <<WAT
(module
  (func \$supply $export_clause (param i32) (result i32 i64)
    local.get 0 i64.const 23)
  (func (export "run") (result i32)
    i32.const 19 call \$supply i32.wrap_i64 i32.add))
WAT
  for pass in 1 2; do
    recover "$visibility-$((pass - 1))" "$visibility-$pass"
    check_unboxed "$visibility-$pass" strict
    {
      binary_module "$visibility-$pass"
      echo '(assert_return (invoke "run") (i32.const 42))'
      if [[ $visibility == public ]]; then
        echo '(assert_return (invoke "supply" (i32.const 17)) (i32.const 17) (i64.const 23))'
      fi
    } >>"$work/check.wast"
  done
done

# Destructuring a vector containing an array must preserve the native callback type.
types='(type $a (array (mut i32)))
  (type $f (func (result i32 (ref null $a) i64)))'
wasm-tools parse - -o "$work/vector-provider.wasm" <<WAT
(module $types
  (func (export "supply") (type \$f)
    i32.const 19 i32.const 23 array.new_fixed \$a 1 i64.const 77))
WAT
wasm-tools parse - -o "$work/vector-0.wasm" <<WAT
(module $types
  (func (export "sum") (param (ref \$f)) (result i32)
    local.get 0 call_ref \$f drop i32.const 0 array.get \$a i32.add))
WAT
binary_module vector-provider >>"$work/check.wast"
echo '(register "vectors")' >>"$work/check.wast"
for pass in 1 2; do
  recover "vector-$((pass - 1))" "vector-$pass" sum
  check_unboxed "vector-$pass"
  binary_module "vector-$pass" >>"$work/check.wast"
  cat >>"$work/check.wast" <<WAST
(register "consumer")
(module $types
  (import "vectors" "supply" (func \$supply (type \$f)))
  (import "consumer" "sum" (func \$sum (param (ref \$f)) (result i32)))
  (elem declare func \$supply)
  (func (export "run") (result i32) ref.func \$supply call \$sum))
(assert_return (invoke "run") (i32.const 42))
WAST
done
