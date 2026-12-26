prepare_layouts() {
  local module result message='unsupported function signature or mismatched tail call results'
  for module in graph leaf client callback array-client multi; do
    wasm-tools parse "$fixtures/$module.wat" -o "$work/$module.wasm"
    wasm-tools validate "$work/$module.wasm"
  done
  # Recover the parent before any child instruction populates the layout cache.
  queue_recovery graph graph-empty empty
  queue_recovery graph graph-all
  queue_recovery leaf leaf-all
  queue_recovery client client-run run
  queue_recovery client client-all
  queue_recovery multi multi-run run
  queue_recovery multi multi-all

  # A direct use must not make a record eligible inside a callback.
  queue_recovery callback callback-first first
  expect_failure callback "$message" both
  expect_failure callback "$message"
  expect_failure array-client "$message" run
  for module in cell-result array-result; do
    result='(ref $cell) i32'
    if [[ $module == array-result ]]; then result='i32 (ref null $items)'; fi
    wasm-tools parse - -o "$work/$module.wasm" <<WAT
(module
  (type \$leaf (struct (field i32)))
  (type \$cell (struct (field (mut i32))))
  (type \$items (array (mut (ref \$leaf))))
  (func (export "run") (result $result) unreachable))
WAT
    wasm-tools validate "$work/$module.wasm"
    expect_failure "$module" "$message" run
  done
  "${engine[@]}" "$work/check.wasm" --chain | wasm-tools parse - -o "$work/chain.wasm"
  wasm-tools validate "$work/chain.wasm"
  queue_recovery chain chain-depth depth
  local group_type name
  while IFS='|' read -r name group_type; do
    wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module $group_type
  (func (export "run") (result (ref 0)) struct.new_default 0))
WAT
    wasm-tools validate "$work/$name.wasm"
    recover_source "$name" "$name-run" run
    grep -Fq '(wasm/rec ' "$work/$name-run.dx"
    groups+=("$name")
    cat >"$work/$name.wast" <<WAST
(register "api")
(module $group_type
  (import "api" "run" (func \$run (result (ref 0))))
  (func (export "test") (result i32) call \$run ref.is_null))
(assert_return (invoke "test") (i32.const 0))
WAST
  done <<'GROUPS'
forward|(rec (type (struct (field (ref null 1)))) (type (struct)))
backward|(rec (type (struct)) (type (struct (field (ref null 0)))))
cycle|(rec (type (struct (field (ref null 1)))) (type (struct (field (ref null 0)))) (type (struct)))
separate|(rec (type (struct (field (ref null 0)))) (type (struct (field (ref null 1)))))
open|(rec (type (struct (field (ref null 1)))) (type (sub (struct))))
subtype|(rec (type $a (sub (struct (field (ref null $b))))) (type $b (sub final $a (struct (field (ref null $b)) (field (ref null $open))))) (type $open (sub (func))))
mixed|(rec (type (struct (field i32))) (type (array i32)))
GROUPS
}

layout_checks() {
  local module lib maker
  for module in graph graph-empty graph-all; do
    binary_module "$module"
    echo '(assert_return (invoke "empty") (i32.const 1))'
    if [[ $module != graph-empty ]]; then cat "$fixtures/graph.wast"; fi
  done
  for module in chain chain-depth; do
    binary_module "$module"
    echo '(assert_return (invoke "depth") (i32.const 1))'
  done
  local name
  for name in "${groups[@]}"; do
    for module in "$name" "$name-run"; do
      binary_module "$module"
      cat "$work/$name.wast"
    done
  done
  binary_module leaf '$leaf'
  binary_module leaf-all '$restored'
  for lib in leaf restored; do
    echo "(register \"lib\" \$$lib)"
    for maker in leaf restored; do
      echo "(register \"maker\" \$$maker)"
      cat "$fixtures/leaf.wast"
    done
    for module in client client-run client-all client-again; do
      binary_module "$module"
      echo '(assert_return (invoke "run" (i32.const -123)) (i32.const -123))'
    done
    for module in multi multi-run multi-all; do
      binary_module "$module"
      cat "$fixtures/multi.wast"
    done
  done
  cat "$fixtures/wrong.wast"
  for module in client client-run client-all client-again; do
    echo '(assert_unlinkable'
    binary_module "$module"
    echo '"incompatible import type")'
  done
}
