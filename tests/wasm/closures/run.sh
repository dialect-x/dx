build_driver closures/check
"${engine[@]}" --dir "$work::." "$work/check.wasm" >"$work/plan"
cases=()
while read -r name reference entry argument expected; do
  export_provider "$name" "$entry"
  cases+=("$name")
done <"$work/plan"
if [[ $kind == --adapter ]]; then
  for name in "${cases[@]}"; do compile_provider "$name"; done
else
  compile_batch "${cases[@]}"
fi
{
  cat <<'EOF'
(module $logger
  (global $n (export "count") (mut i32) (i32.const 0))
  (func (export "log") (param i32)
    (if (i32.ne (local.get 0) (i32.const 1)) (then unreachable))
    (global.set $n (i32.add (global.get $n) (i32.const 1)))))
(register "host" $logger)
EOF
  count=0
  while read -r name reference entry argument expected; do
    if [[ $group != "$suite" && $reference != - ]]; then
      cmp "$work/$name.wasm" "$work/$reference.wasm" >&2
    fi
    binary_module "$name"
    if [[ $argument == - ]]; then argument=; else argument="(i32.const $argument)"; fi
    echo "(assert_return (invoke \"$entry\" $argument) (i32.const $expected))"
    if [[ $name == logged-* ]]; then
      count=$((count + 1))
      echo "(assert_return (get \$logger \"count\") (i32.const $count))"
    fi
  done <"$work/plan"
} >"$work/calls.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/calls.wast"
source tests/wasm/closures/effects.sh
source tests/wasm/closures/native.sh
