source "$work/recovery.sh"
validate_recovery+=(--features wide-arithmetic)
build_checker
check_wide=("${engine[@]}" --dir "$work::." "$work/check.wasm")
"${check_wide[@]}" >"$work/projections"
read_fixture_names "$work/projections"
test "${#fixture_names[@]}" -eq 8

# Recover both direct exports separately and check the reversed helper independently.
wasm-tools parse "$fixtures/pair.wat" -o "$work/pair.wasm"
cp "$fixtures/reverse.dx" "$work/"
compile_fixture reverse.dx std/*.dx >"$work/reverse.wasm"
recover_source pair add-rebuilt add
recover_source pair mul-rebuilt mul
recover_source reverse reverse-rebuilt product
pending=(add-rebuilt mul-rebuilt reverse-rebuilt)
calls=(call return tail block branch)
prepare_wide() {
  local label=$1 name
  shift
  for name in "$@"; do
    wasm-tools parse "$work/$name.wat" -o "$work/$name.wasm"
    "${validate_recovery[@]}" "$work/$name.wasm"
    recover_source "$name" "$name-rebuilt" "$label"
    pending+=("$name-rebuilt")
  done
}
prepare_wide read "${calls[@]}"
prepare_wide run "${fixture_names[@]}"
compile_recovered "${pending[@]}"
for name in add mul; do
  recover_source "$name-rebuilt" "$name-again" "$name"
  wasm-tools print "$work/$name-rebuilt.wasm" >"$work/$name-rebuilt.wat"
done
compile_recovered add-again mul-again
for name in add mul; do cmp "$work/$name-rebuilt.wasm" "$work/$name-again.wasm"; done
"${check_wide[@]}" check

# Both the validator and the dX reader must reject a bad word on every exit path.
for name in bad-{low,high}-{end,return,branch} bad-tail; do
  wasm-tools parse "$work/$name.wat" -o "$work/$name.wasm"
  message='unsupported operand type at instruction 2'
  if [[ $name == bad-tail ]]; then message='unsupported function signature or mismatched tail call results'; fi
  expect_invalid "$name" "$message" read
done

{
  cat <<'WAST'
(module $host
  (global $calls (mut i32) (i32.const 0))
  (func (export "words") (result i64 i64)
    global.get $calls i32.const 1 i32.add global.set $calls
    i64.const -7 i64.const 1152921504606846976)
  (func (export "take") (result i32)
    global.get $calls i32.const 0 global.set $calls))
(register "host" $host)
WAST
  for suffix in '' -rebuilt; do
    if [[ -z $suffix ]]; then binary_module pair; else binary_module add-rebuilt; fi
    echo '(assert_return (invoke "add" (i64.const -1) (i64.const 7) (i64.const 1) (i64.const 10)) (i64.const 0) (i64.const 18))'
    if [[ -n $suffix ]]; then binary_module mul-rebuilt; fi
    echo '(assert_return (invoke "mul" (i64.const -1) (i64.const -1)) (i64.const 1) (i64.const -2))'
    binary_module "reverse$suffix"
    echo '(assert_return (invoke "product" (i64.const -3) (i64.const 2)) (i64.const -1) (i64.const -6))'
    for name in "${calls[@]}"; do
      binary_module "$name$suffix"
      echo '(assert_return (invoke $host "take") (i32.const 0))'
      echo '(assert_return (invoke "read") (i64.const -7) (i64.const 1152921504606846976))'
      echo '(assert_return (invoke $host "take") (i32.const 1))'
    done
    # Each projection needs a fresh operand counter for each input.
    for name in "${fixture_names[@]}"; do
      for input in one two; do
        binary_module "$name$suffix"
        cat "$work/$name-$input.wast"
      done
    done
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,wide-arithmetic=y "$work/check.wast"
