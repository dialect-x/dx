# Whole-module recovery sees the earlier group even when the selected export does not.
group_input() {
  printf '(module (func (export "ok") (result i32) i32.const 42) %s)\n' "$2" |
    wasm-tools parse - -o "$work/$1.wasm"
  wasm-tools validate "$work/$1.wasm"
}

prune_group() {
  local name=$1 status=0
  "${engine[@]}" "$work/recover.wasm" <"$work/$name.wasm" >"$work/$name.out" 2>"$work/$name.err" || status=$?
  [[ $status == 1 && ! -s $work/$name.out ]] || exit 1
  printf '%s\n' "$2" | cmp - "$work/$name.err"
  recover_edit "$name" ok
}

opaque='(type $prior (func))
  (rec (type (array (ref null $prior))) (type $open (sub (func))))
  (type $root (sub (struct))) (type $opaque (sub final $root (struct (field (ref null $open)))))'
group_input mixed-table "$opaque"' (table 1 (ref null $opaque))'
group_input mixed-parameter "$opaque"' (func (param (ref null $opaque)) (result (ref null $opaque)) local.get 0)'
group_input mixed-callback '(type $prior (func))
  (rec (type $node (struct (field (ref $cb)))) (type $cb (sub (func (param (ref $node) (ref $prior))))))
  (func (type $cb))'
prune_group mixed-table 'unsupported table at index 0'
for name in mixed-parameter mixed-callback; do
  prune_group "$name" 'unsupported function signature or mismatched tail call results'
done

# A supported group survives whole-module recovery but is absent from a selection.
group_input complete '(rec (type $node (struct (field (ref $cb)))) (type $cb (sub (func)))) (func (type $cb))'
recover_edit complete
grep -Eq '\(export/fn/type [a-zA-Z0-9_]+ \(FnRef \[\]\) :wasm/open\)' "$work/complete.dx"
grep -Fq '(wasm/rec [' "$work/complete.dx"
"${engine[@]}" "$work/recover.wasm" ok <"$work/complete.wasm" >"$work/pruned.dx"
if grep -Eq '\(export/fn/type |\(wasm/rec ' "$work/pruned.dx"; then exit 1; fi
compile_edit pruned
for name in mixed-table mixed-parameter mixed-callback; do
  cmp "$work/pruned.dx" "$work/$name.dx"
done

for name in mixed-table mixed-parameter mixed-callback complete pruned; do
  binary_module "$name-rebuilt"
  echo '(assert_return (invoke "ok") (i32.const 42))'
done >>"$work/check.wast"
