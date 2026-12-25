# A public record exposes all three continuation declarations, including private ancestors.
assemble box
prepare box run
test "$(grep -Fo '(cont/type ' "$work/box-1.dx" | wc -l)" -eq 3
assemble nested
prepare nested run

unsupported='unsupported function signature or mismatched tail call results'
# Extending a callback alone cannot widen a continuation.
assemble widen
reject_recovery widen run
printf '%s\n' 'unsupported operand type at instruction 1' | cmp - "$work/widen.err"

# Reject a final parent, a function parent and a cycle.
for name in final function cycle; do
  assemble "$name"
  reject_recovery "$name" run
  printf '%s\n' "$unsupported" | cmp - "$work/$name.err"
done

# Each parent must be a previously checked continuation in the group.
invalid_parent() {
  local name=$1 parent=$2
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module
  (rec
    (type \$parent (sub (func (result (ref null \$base)))))
    (type \$child (sub \$parent (func (result (ref null \$task)))))
    (type \$work (sub (func (param i32) (result (ref null \$task)))))
    (type \$base (sub $parent (cont \$parent)))
    (type \$task (sub \$base (cont \$child))))
  (type \$start (cont \$work))
  (type \$finish (cont \$parent))
  (func (export "run") (param (ref \$task))))
WAT
  reject_recovery "$name" run
  printf '%s\n' "$unsupported" | cmp - "$work/$name.err"
}
invalid_parent self '$task'
invalid_parent forward '$finish'
invalid_parent missing 100

# A private record can be hidden in a callback parent or an otherwise unused sibling.
for name in queue private hidden sibling; do
  assemble "$name"
  "${validate_recovery[@]}" "$work/$name.wasm"
done
expect_failure queue "$unsupported"
expect_failure private "$unsupported"
expect_failure hidden 'unsupported Wasm tag at index 0'
expect_failure sibling 'unsupported Wasm tag at index 0' notify

{
  echo '(module (rec (type $entry (func))'
  for ((i = 0; i < 4096; i++)); do echo '(type (func))'; done
  echo ') (func (export "run") (param (ref $entry))))'
} | wasm-tools parse - -o "$work/expansion.wasm"
"${validate_recovery[@]}" "$work/expansion.wasm"
expect_failure expansion 'callback expansion exceeds the recovery limit of 4096 signature nodes and slots'

# A shared callback does not erase the parent depth.
for depth in 16 17; do
  {
    echo '(module (rec (type $step (func (param'
    for ((i = 0; i < depth; i++)); do echo "(ref null \$k$i)"; done
    echo ')))'
    echo '(type $k0 (sub (cont $step)))'
    for ((i = 1; i < depth; i++)); do echo "(type \$k$i (sub \$k$((i - 1)) (cont \$step)))"; done
    echo ") (func (export \"run\") (param (ref \$k$((depth - 1))))))"
  } | wasm-tools parse - -o "$work/depth-$depth.wasm"
done
prepare depth-16 run
"${validate_recovery[@]}" "$work/depth-17.wasm"
expect_failure depth-17 'callback nesting exceeds the recovery limit of 16 signatures'
