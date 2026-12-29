prepare_cycles() {
  local name count
  wasm-tools parse "$fixtures/hidden.wat" -o "$work/hidden.wasm"
  wasm-tools validate "$work/hidden.wasm"
  expect_failure hidden 'unsupported operand type at instruction 1' run
  for name in self mutual; do
    wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
    recover_source "$name" "$name-all"
    count=1
    if [[ $name == mutual ]]; then count=2; fi
    test "$(grep -c '^(export/fn/type ' "$work/$name-all.dx")" = "$count"
    queue_recovery "$name" "$name-run" run
  done
}

# Link each consumer to the same independent instance of the original module.
check_cycles() {
  local family types next version name client
  for family in self mutual; do
    types='(type $left (func (result (ref $left))))'
    next='$left'
    if [[ $family == mutual ]]; then
      types='(rec (type $left (func (result (ref $right)))) (type $right (func (result (ref $left)))))'
      next='$right'
    fi
    for version in '' -all -again; do
      name=$family$version
      {
        binary_module "$family"
        echo '(register "provider")'
        binary_module "$name"
        echo '(register "subject")'
        binary_module "$name-run"
        echo '(register "selected")'
        cat <<WAST
(module
  $types
  (import "provider" "left" (func \$input (type \$left)))
  (import "subject" "left" (func \$left (type \$left)))
  (import "subject" "slot" (func \$slot (result (ref $next))))
  (import "subject" "run" (func \$run (param (ref \$left)) (result (ref $next))))
  (import "selected" "run" (func \$selected (param (ref \$left)) (result (ref $next))))
  (elem declare func \$input)
  (func (export "cycle") (result i32) call \$left call_ref $next ref.test (ref \$left))
  (func (export "slot") (result i32) call \$slot ref.test (ref $next))
  (func (export "whole") (result i32) ref.func \$input call \$run ref.test (ref $next))
  (func (export "selected") (result i32) ref.func \$input call \$selected ref.test (ref $next)))
(assert_return (invoke "cycle") (i32.const 1))
(assert_return (invoke "slot") (i32.const 1))
(assert_return (invoke "whole") (i32.const 1))
(assert_return (invoke "selected") (i32.const 1))
WAST
        if [[ $family == mutual ]]; then
          cat "$fixtures/mismatch.wast"
          for client in subject selected; do
            cat <<WAST
(assert_unlinkable
  (module $types
    (import "$client" "run" (func (param (ref \$right)) (result (ref \$right)))))
  "incompatible import type")
WAST
          done
        fi
      } >"$work/$name.wast"
      scripts+=("$work/$name.wast")
    done
  done
}
