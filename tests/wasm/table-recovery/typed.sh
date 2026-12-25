typed_names=()
prepare_typed() {
  local name method
  for name in placed typed-provider typed-client mismatch seeded globals erased; do
    wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
    wasm-tools validate "$work/$name.wasm"
    if [[ $name != erased ]]; then
      recover_source "$name" "$name-all"
      typed_names+=("$name-all")
    fi
    case $name in
      placed) method=hooks ;;
      typed-provider) method=call ;;
      typed-client) continue ;;
      mismatch) method=mismatch ;;
      seeded) method=read ;;
      globals|erased) method=slots ;;
    esac
    recover_source "$name" "$name-one" "$method"
    typed_names+=("$name-one")
  done
  if grep -F unused "$work/placed-one.dx" "$work/seeded-one.dx"; then exit 1; fi
  grep -Fq ':init (global/get ' "$work/seeded-one.dx"
  grep -Fq ':wasm/type (FnRef i32/T i64/T)' "$work/mismatch-one.dx"
  grep -Eq '\(table [[:alnum:]_]+ \(Nullable \(FnRef i32/T i32/T\)\) 4 6' "$work/typed-provider-all.dx"
  grep -Eq '\(import/table [[:alnum:]_]+ "p" "full" \(FnRef i32/T i32/T\) 2' "$work/typed-client-all.dx"
}

check_placement() {
  local at stride expected name n
  while read -r at stride expected; do
    cat <<WAST
(module
  (global (export "unused") i32 i32.const 0)
  (global (export "at") i32 i32.const $at)
  (global (export "stride") i32 i32.const $stride))
(register "env")
WAST
    for name in placed placed-one placed-all; do
      if [[ $expected == trap ]]; then
        echo '(assert_trap'
        binary_module "$name"
        echo '"out of bounds table access")'
      else
        binary_module "$name"
        cat "$fixtures/placed.wast"
        echo '(assert_return (invoke "values") (i32.const 5)'
        for n in $expected; do echo "(i32.const $n)"; done
        echo ')'
      fi
    done
  done <<'CASES'
0 2 11 22 -1 -1 -1
1 2 -1 11 -1 22 -1
4 1 -1 -1 -1 -1 22
2 2 trap
-1 1 trap
CASES
}

check_typed() {
  local client provider signature name
  binary_module typed-provider-one
  echo '(assert_return (invoke "call" (i32.const 0) (i32.const 17)) (i32.const -17))'
  for client in typed-client typed-client-all; do
    for provider in typed-provider typed-provider-all; do
      binary_module "$provider" '$p'
      echo '(register "p")'
      binary_module "$client" '$c'
      cat "$fixtures/typed.wast"
    done
    for signature in '(param i64) (result i32)' '(param i32) (result i64)'; do
      cat <<WAST
(module
  (type \$step (func (param i32) (result i32)))
  (type \$other (func $signature))
  (import "p" "full" (table 2 (ref \$step)))
  (export "full" (table 0))
  (table (export "hooks") 4 6 (ref null \$other)))
(register "p")
(assert_unlinkable
WAST
      binary_module "$client"
      echo '"incompatible import type")'
    done
  done
  cat "$fixtures/tick.wast"
  for name in mismatch mismatch-one mismatch-all; do
    binary_module "$name"
    cat "$fixtures/mismatch.wast"
  done
}

check_seeds() {
  local name
  cat <<'WAST'
(module
  (type $step (func (param i32) (result i32)))
  (func $inc (type $step) local.get 0 i32.const 1 i32.add)
  (global (export "unused") i32 i32.const 0)
  (global (export "seed") (ref $step) ref.func $inc)
  (global (export "erased") funcref ref.func $inc))
(register "env")
WAST
  for name in seeded seeded-one seeded-all; do
    binary_module "$name"
    echo '(assert_return (invoke "read" (i32.const 0)) (i32.const 13))'
    echo '(assert_return (invoke "read" (i32.const 1)) (i32.const 13))'
  done
  cat <<'WAST'
(module (import "env" "erased" (global funcref)) (export "seed" (global 0)))
(register "env")
WAST
  for name in globals globals-one globals-all; do
    binary_module "$name" '$global'
    cat "$fixtures/slots.wast"
    cat <<'WAST'
(assert_return (invoke "read" (i32.const 0)) (i32.const 22))
(assert_return (invoke "read" (i32.const 1)) (i32.const 42))
(assert_trap (invoke "read" (i32.const 2)) "uninitialized element")
WAST
    if [[ $name != globals-one ]]; then
      echo '(invoke $global "install")'
      echo '(assert_return (invoke "read" (i32.const 2)) (i32.const 42))'
    fi
  done
  for name in erased erased-one; do
    binary_module "$name"
    cat "$fixtures/slots.wast"
    echo '(assert_return (invoke "read" (i32.const 0)) (i32.const 22))'
  done
  echo '(module (global (export "seed") funcref ref.null func)) (register "env")'
  for name in erased erased-one; do
    binary_module "$name"
    cat "$fixtures/slots.wast"
    echo '(assert_trap (invoke "read" (i32.const 0)) "uninitialized element")'
  done
}
