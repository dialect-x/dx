# These valid downcasts need nominal children the reader cannot yet reconstruct.
reject_child() {
  local name=$1 heap=$2 status label
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module (type \$base (sub $heap)) (type \$leaf (sub final \$base $heap))
  (func (export "parent") (param (ref null \$base)) (result (ref \$leaf))
    local.get 0 br_on_cast 0 anyref (ref \$leaf) unreachable)
  (func (export "erased") (param anyref) (result anyref)
    local.get 0 br_on_cast_fail 0 anyref (ref \$leaf) unreachable))
WAT
  wasm-tools validate "$work/$name.wasm"
  for label in parent erased; do
    status=0
    "${engine[@]}" "$work/recover.wasm" "$label" <"$work/$name.wasm" \
      >"$work/$name-$label.out" 2>"$work/$name-$label.err" || status=$?
    [[ $status == 1 && ! -s $work/$name-$label.out ]] || exit 1
    printf 'unsupported operand type at instruction 1\n' | cmp - "$work/$name-$label.err"
  done
}
reject_child writable '(struct (field (mut i32)))'
reject_child external-field '(struct (field externref))'
reject_child mutable-array '(array (mut i32))'
