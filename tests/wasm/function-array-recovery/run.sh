source "$work/recovery.sh"
build_checker
for name in erased typed; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
  wasm-tools validate "$work/$name.wasm"
  recover_source "$name" "$name-all"
done
"${engine[@]}" --dir "$work::." "$work/check.wasm"
recover_source erased widen widen
recover_source typed apply apply
compile_recovered erased-all typed-all widen apply

{
  for name in erased erased-all widen; do
    binary_module "$name" '$api'
    echo '(register "api")'
    cat "$fixtures/widen.wast"
    if [[ $name != widen ]]; then cat "$fixtures/erased.wast"; fi
  done
  for name in typed typed-all apply; do
    cat "$fixtures/inc.wast"
    binary_module "$name" '$api'
    cat "$fixtures/apply.wast"
    if [[ $name != apply ]]; then cat "$fixtures/typed.wast"; fi
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/check.wast"

cases=0
while IFS='|' read -r message body; do
  wasm-tools parse -o "$work/bad-$cases.wasm" <<WAT
(module
  (type (array (mut funcref))) (type (array (mut (ref func))))
  (type (array (mut i32))) (elem funcref (ref.null func)) (data "")
  (func (export "bad") $body))
WAT
  expect_invalid "bad-$cases" "$message" bad
  cases=$((cases + 1))
done <"$fixtures/erased.txt"
test "$cases" = 8
while IFS='|' read -r message entry body; do
  for signature in '(param i64) (result i32)' '(param i32) (result i64)'; do
    wasm-tools parse -o "$work/bad-$cases.wasm" <<WAT
(module
  (type \$step (func (param i32) (result i32))) (type \$other (func $signature))
  (type \$dst (array (mut (ref null \$step)))) (type \$src (array (mut (ref \$other))))
  (type \$full (array (mut (ref \$step))))
  (func \$wrong (type \$other) unreachable)
  (elem $entry) (func (export "bad") $body))
WAT
    expect_invalid "bad-$cases" "$message" bad
    cases=$((cases + 1))
  done
done <"$fixtures/typed.txt"
test "$cases" = 24
