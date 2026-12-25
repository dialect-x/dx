for name in order null nofunc; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
  "${validate_recovery[@]}" "$work/$name.wasm"
done

recover_module order selected direct
recover_module order all
for name in selected all; do
  grep -Fq '(cont/new ' "$work/$name.dx"
  grep -Fq '(cont/resume ' "$work/$name.dx"
done
if grep -Fq '(cont/bind ' "$work/selected.dx"; then
  echo 'A bind survived selection of the direct call' >&2
  exit 1
fi
grep -Fq '(cont/bind ' "$work/all.dx"

for name in order selected all; do
  binary_module "$name"
  echo '(assert_return (invoke "direct") (i32.const 12))'
  if [[ $name != selected ]]; then
    for entry in partial all mixed; do
      echo "(assert_return (invoke \"$entry\") (i32.const 42))"
    done
  fi
  # The next call must see the two prior increments on this instance.
  echo '(assert_return (invoke "direct") (i32.const 34))'
done >>"$work/check.wast"

cp "$fixtures/direct.dx" "$work/"
compile_fixture direct.dx std/*.dx >"$work/direct.wasm"
"${validate_recovery[@]}" "$work/direct.wasm"
{
  binary_module direct
  echo '(assert_return (invoke "run") (i64.const 42))'
} >>"$work/check.wast"

recover_module null null-1 null
recover_module nofunc nofunc-1
wasm-tools print "$work/nofunc-1.wasm" >"$work/nofunc-1.wat"
test "$(grep -ow 'table\.get' "$work/nofunc-1.wat" | wc -l)" -eq 1
for suffix in '' -1; do
  binary_module "null$suffix"
  echo '(assert_trap (invoke "null") "null reference")'
  binary_module "nofunc$suffix"
  cat <<'WAST'
(assert_trap (invoke "parameter") "null reference")
(assert_trap (invoke "slot") "null reference")
(assert_trap (invoke "past") "out of bounds table access")
(assert_return (get "seen") (i32.const 0))
(assert_trap (invoke "once") "null reference")
(assert_return (get "seen") (i32.const 1))
WAST
done >>"$work/check.wast"
