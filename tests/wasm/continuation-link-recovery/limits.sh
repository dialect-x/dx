# A public record exposes all three continuation declarations, including private ancestors.
assemble box
prepare box run
test "$(grep -Fo '(export/cont/type ' "$work/box-1.dx" | wc -l)" -eq 3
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
expect_failure queue "$unsupported" run
expect_failure private "$unsupported" run
expect_failure hidden 'unsupported Wasm tag at index 0' run
expect_failure sibling 'unsupported Wasm tag at index 0' notify

{
  echo '(module (rec (type $entry (func))'
  for ((i = 0; i < 4096; i++)); do echo '(type (func))'; done
  echo ') (func (export "run") (param (ref $entry))))'
} | wasm-tools parse - -o "$work/expansion.wasm"
"${validate_recovery[@]}" "$work/expansion.wasm"
expect_failure expansion 'callback expansion exceeds the recovery limit of 4096 signature nodes and slots' run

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
expect_failure depth-17 'callback nesting exceeds the recovery limit of 16 signatures' run

# Alternate callback and continuation parameters, then use a single callback for a parent chain.
for depth in 16 17; do
  {
    echo '(module (type $f0 (func (result i32)))'
    for ((i = 0; i < depth - 1; i++)); do
      target=k
      if ((i % 2)); then target=f; fi
      echo "(type \$k$i (cont \$f$i)) (type \$f$((i+1)) (func (param (ref null \$$target$i))))"
    done
    echo "(func (export \"pass\") (param (ref null \$f$i)) (result (ref null \$f$i)) local.get 0))"
  } | wasm-tools parse - -o "$work/mixed-$depth.wasm"
  {
    echo '(module (type $f (func)) (type $k0 (sub (cont $f)))'
    for ((i = 1; i < depth; i++)); do echo "(type \$k$i (sub \$k$((i-1)) (cont \$f)))"; done
    echo "(func (export \"run\") (param (ref \$k$((depth-1))))))"
  } | wasm-tools parse - -o "$work/chain-$depth.wasm"
done
prepare mixed-16
test "$(grep -Fo 'cont/T ' "$work/mixed-16-1.dx" | wc -l)" -eq 16
prepare chain-16 run
"${validate_recovery[@]}" "$work/mixed-17.wasm"
"${validate_recovery[@]}" "$work/chain-17.wasm"
expect_failure mixed-17 'callback nesting exceeds the recovery limit of 16 signatures'
expect_failure chain-17 'callback nesting exceeds the recovery limit of 16 signatures' run

# Each occurrence consumes the shared budget even when its sibling has already been expanded.
wide_signature() {
  local name=$1 extra=$2 i
  {
    echo '(module'
    if [[ $name != wide-plain ]]; then echo '(rec'; fi
    echo '(type $f (func (param'
    for ((i = 0; i < 510; i++)); do echo i32; done
    if [[ $name == wide-plain ]]; then
      echo 'i32))) (type $k (cont $f))'
    else
      echo '(ref null $k)))) (type $k (cont $f)))'
    fi
    echo '(func (export "wide") (param'
    for ((i = 0; i < 4; i++)); do echo '(ref $f) (ref $k)'; done
    echo "$extra)))"
  } | wasm-tools parse - -o "$work/$name.wasm"
}
wide_signature wide ''
wide_signature wide-k '(ref $k)'
wide_signature wide-f '(ref $f)'
wide_signature wide-plain '(ref $k)'
prepare wide wide
for name in wide-k wide-f wide-plain; do
  "${validate_recovery[@]}" "$work/$name.wasm"
  expect_failure "$name" 'callback expansion exceeds the recovery limit of 4096 signature nodes and slots' wide
done
