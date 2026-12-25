exchange_names=(exchange-{eq,i31}-{required,nullable})
exchange_type() {
  local heap=${1#exchange-}
  heap=${heap%-*}
  if [[ $1 == *-nullable ]]; then echo "(ref null $heap)"; else echo "(ref $heap)"; fi
}

# Prepares both nullable and non-null versions for the shared compilation batch.
prepare_exchange() {
  local name type
  wasm-tools parse "$fixtures/swap.wat" -o "$work/swap.wasm"
  recover_source swap swap-one swap
  grep -Fq '(global (mut saved) eq/T (eq/of-ref (i31/from-i32 0)))' "$work/swap-one.dx"
  for name in "${exchange_names[@]}"; do
    type=$(exchange_type "$name")
    wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module
  (import "m" "seed" (global \$seed i32))
  (global \$cell (mut $type) (ref.i31 (i32.add (global.get \$seed) (i32.const 1))))
  (func (export "exchange") (param $type) (result $type)
    global.get \$cell local.get 0 global.set \$cell))
WAT
    recover_source "$name" "$name-one" exchange
  done
}

exchange_checks() {
  local name type module
  for module in swap swap-one; do
    binary_module "$module"
    cat "$fixtures/swap.wast"
  done
  echo '(module (global (export "seed") i32 (i32.const 1073741823)))'
  echo '(register "m")'
  for name in "${exchange_names[@]}"; do
    type=$(exchange_type "$name")
    for module in "$name" "$name-one"; do
      binary_module "$module"
      cat <<WAST
(register "cell")
(module
  (import "cell" "exchange" (func \$exchange (param $type) (result $type)))
  (func (export "replace") (param i32) (result i32)
    local.get 0 ref.i31 call \$exchange ref.cast (ref i31) i31.get_s))
(assert_return (invoke "replace" (i32.const 13)) (i32.const -1073741824))
WAST
      if [[ $name == *-nullable ]]; then
        cat <<WAST
(module
  (import "cell" "exchange" (func \$exchange (param $type) (result $type)))
  (func (export "clear") (result i32)
    ref.null none call \$exchange ref.cast (ref i31) i31.get_s)
  (func (export "reset") (result eqref)
    i32.const -1 ref.i31 call \$exchange))
(assert_return (invoke "clear") (i32.const 13))
(assert_return (invoke "reset") (ref.null none))
WAST
      else
        echo '(assert_return (invoke "replace" (i32.const -1)) (i32.const 13))'
      fi
    done
  done
}
