step_types='(type $step (func (param i64 i32) (result i64)))
  (type $relay (func (param (ref null $step) i32) (result (ref null $step))))
  (type $invoke (func (param (ref $step) i64) (result i64)))
  (type $factory (func (result (ref $step))))'
nested_types="$step_types
  (type \$outer (func (param (ref \$relay)) (result i32)))
  (type \$make (func (result (ref \$relay))))"

prepare_nested() {
  local name arg result nullable layout
  wasm-tools parse -o "$work/numbers.wasm" <<WAT
(module $step_types
  (func \$step (export "step") (type \$step)
    local.get 0 local.get 1 i64.extend_i32_s i64.add)
  (func (export "relay") (type \$relay)
    local.get 0 ref.null \$step local.get 1 select (result (ref null \$step)))
  (func (export "invoke") (type \$invoke)
    local.get 1 i32.const 3 local.get 0 return_call_ref \$step)
  (func (export "factory") (type \$factory) ref.func \$step))
WAT
  wasm-tools parse -o "$work/nested.wasm" <<WAT
(module $step_types
  (type \$same (func (param i64 i32) (result i64)))
  (type \$copy (func (param (ref null \$same) i32) (result (ref null \$same))))
  (func (export "forward") (param (ref null \$relay) (ref null \$step) i32) (result (ref null \$step))
    local.get 1 local.get 2 local.get 0 return_call_ref \$copy)
  (func (export "chain") (param (ref \$factory) i64) (result i64)
    local.get 1 i32.const 4 local.get 0 call_ref \$factory call_ref \$step)
  (func (export "invoke") (param (ref \$invoke) (ref \$step) i64) (result i64)
    local.get 1 local.get 2 local.get 0 call_ref \$invoke)
  (func (export "saved") (param (ref \$factory)) (result (ref \$factory)) (local (ref \$factory))
    local.get 0 local.set 1 local.get 1)
  (func (export "empty") (result (ref null \$relay)) ref.null \$relay))
WAT
  nested_exports=(forward chain invoke saved empty)
  nested_builds=()
  for name in "${nested_exports[@]}"; do
    recover_source nested "nested-$name" "$name"
    grep -q 'FnRef .*FnRef' "$work/nested-$name.dx"
    nested_builds+=("nested-$name")
  done

  for name in required-arg required-result bad-arg bad-result; do
    arg='(ref null $step)'
    result=$arg
    case $name in
      required-arg) arg='(ref $step)' ;;
      required-result) result='(ref $step)' ;;
      bad-arg) arg='(ref null $bad)' ;;
      bad-result) result='(ref null $bad)' ;;
    esac
    wasm-tools parse -o "$work/$name.wasm" <<WAT
(module $step_types
  (type \$bad (func (param i64 i64) (result i64)))
  (type \$wrong (func (param $arg i32) (result $result)))
  (func (export "run") (param (ref \$wrong) (ref null \$step)) (result (ref null \$step))
    local.get 1 i32.const 1 local.get 0 call_ref \$relay))
WAT
    reject_recovery "$name" run
    echo 'unsupported operand type at instruction 3' | cmp - "$work/$name.err"
  done

  wasm-tools parse -o "$work/factories.wasm" <<WAT
(module $nested_types
  (func \$keep (type \$relay) local.get 0)
  (elem declare func \$keep)
  (func (export "apply") (type \$outer)
    i32.const 41 ref.null \$step i32.const 1 local.get 0 call_ref \$relay ref.is_null i32.add)
  (func (export "make") (type \$make) ref.func \$keep))
WAT
  wasm-tools parse -o "$work/deep.wasm" <<WAT
(module $nested_types
  (func (export "apply") (param (ref null \$outer) (ref \$relay)) (result i32)
    local.get 1 local.get 0 return_call_ref \$outer)
  (func (export "make") (param (ref \$make)) (result (ref \$relay))
    local.get 0 call_ref \$make))
WAT
  queue_recovery deep deep-apply apply
  queue_recovery deep deep-make make
  nested_builds+=(deep-apply deep-make)

  # Change just the innermost parameter, result or nullability.
  for name in leaf leaf-arg leaf-result leaf-required; do
    arg=i32
    result=i64
    nullable='null '
    case $name in
      leaf-arg) arg=i64 ;;
      leaf-result) result=i32 ;;
      leaf-required) nullable='' ;;
    esac
    wasm-tools parse -o "$work/$name.wasm" <<WAT
(module $nested_types
  (type \$leaf (func (param i64 $arg) (result $result)))
  (type \$middle (func (param (ref $nullable\$leaf) i32) (result (ref null \$step))))
  (type \$actual (func (param (ref \$middle)) (result i32)))
  (func (export "run") (param (ref \$actual) (ref \$relay)) (result i32)
    local.get 1 local.get 0 call_ref \$outer))
WAT
    if [[ $name == leaf ]]; then
      wasm-tools validate "$work/leaf.wasm"
      queue_recovery leaf leaf-run run
      nested_builds+=(leaf-run)
    else
      reject_recovery "$name" run
      echo 'unsupported operand type at instruction 2' | cmp - "$work/$name.err"
    fi
  done

  for name in closed open mixed; do
    case $name in
      closed) layout='(type $data (struct))' ;;
      open) layout='(type $data (sub (struct)))' ;;
      mixed) layout='(rec (type (array (ref null $open))) (type $open (sub (func))))
        (type $root (sub (struct)))
        (type $data (sub final $root (struct (field (ref null $open)))))' ;;
    esac
    layout="$layout (type \$mid (func (param (ref \$data)))) (type \$outer (func (param (ref \$mid))))"
    echo "$layout" >"$work/$name-types.wat"
    wasm-tools parse -o "$work/$name-accept.wasm" <<WAT
(module $step_types $layout
  (func (export "run") (param (ref \$outer)) (result i32) i32.const 0))
WAT
    wasm-tools parse -o "$work/$name-supply.wasm" <<WAT
(module $layout (func (export "supply") (type \$outer)))
WAT
    queue_recovery "$name-accept" "$name-run" run
    nested_builds+=("$name-run")
  done
  # Only the array element changes nullability in the incompatible group.
  sed 's/array (ref null/array (ref/' "$work/mixed-types.wat" >"$work/required-types.wat"
  wasm-tools parse -o "$work/required-supply.wasm" <<WAT
(module $(cat "$work/required-types.wat") (func (export "supply") (type \$outer)))
WAT
}

check_nested() {
  local version name trap layout
  binary_module numbers
  echo '(register "numbers")'
  binary_module factories
  echo '(register "factories")'
  for version in original selected; do
    trap='null function reference'
    if [[ $version == selected ]]; then trap='null reference'; else binary_module nested; fi
    for name in "${nested_exports[@]}"; do
      if [[ $version == selected ]]; then binary_module "nested-$name"; fi
      echo "(register \"$name\")"
    done
    if [[ $version == original ]]; then binary_module deep; fi
    for name in apply make; do
      if [[ $version == selected ]]; then binary_module "deep-$name"; fi
      echo "(register \"$name\")"
    done
    if [[ $version == original ]]; then binary_module leaf; else binary_module leaf-run; fi
    echo '(register "leaf")'
    echo "(module $nested_types"
    cat "$fixtures/nested.wast"
    echo "(assert_trap (invoke \"missing\") \"$trap\")"
    echo "(assert_trap (invoke \"missing-outer\") \"$trap\")"
  done
  for name in closed open mixed; do
    layout=$(cat "$work/$name-types.wat")
    for version in accept run; do
      binary_module "$name-$version"
      echo '(register "consumer")'
      binary_module "$name-supply"
      cat <<WAST
(register "supplier")
(module $layout
  (import "consumer" "run" (func \$run (param (ref \$outer)) (result i32)))
  (import "supplier" "supply" (func \$supply (type \$outer)))
  (elem declare func \$supply)
  (func (export "run") (result i32) ref.func \$supply call \$run))
(assert_return (invoke "run") (i32.const 0))
WAST
      if [[ $name == mixed ]]; then
        binary_module required-supply
        cat <<WAST
(register "supplier")
(assert_unlinkable
  (module $(cat "$work/required-types.wat")
    (import "supplier" "supply" (func (type \$outer)))
    (import "consumer" "run" (func (param (ref \$outer)) (result i32))))
  "incompatible import type")
WAST
      fi
    done
  done
}
