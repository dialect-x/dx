fixture=tests/wasm/startup
cp "$fixture"/{app,counter,boot}.dx "$work/"
echo '(import boot)' >"$work/local.dx"
echo '(import/fn initialize "host" "initialize" [] unit/T) (start initialize)' >"$work/host.dx"
cp "$fixture/entry.dx" "$work/trap.dx"
echo '(export/fn fail [] unit/T (trap)) (start fail)' >>"$work/trap.dx"
for name in local host; do
  cat "$fixture/entry.dx" >>"$work/$name.dx"
  if [[ $group == "$suite" ]]; then echo '(module/exports explicit) (export "_start" main)' >>"$work/$name.dx"; fi
done
compile_provider app counter.dx
compile_provider local boot.dx
compile_provider host
compile_provider trap
build_driver startup/check
"${engine[@]}" --dir "$work::." "$work/check.wasm" "$group"
{
  cat "$fixture/host.wast"
  binary_module app '$app'
  echo '(assert_return (invoke $app "名") (i32.const 4))'
  for name in local host; do
    binary_module "$name" 'definition $source'
    if [[ $name == local ]]; then starts=0 calls=1 last=13; else starts=1 calls=0 last=0; fi
    for instance in 1 2; do
      cat "$fixture/host.wast"
      echo '(module instance $client $source)'
      for step in 0 1 2; do
        if (( step )); then echo '(invoke $client "_start")'; fi
        printf '(assert_return (get $host "starts") (i32.const %d))\n' "$starts"
        printf '(assert_return (get $host "calls") (i32.const %d))\n' "$((calls + step))"
        printf '(assert_return (get $host "last") (i32.const %d))\n' "$((step ? 42 : last))"
      done
    done
  done
  echo '(assert_trap'
  binary_module trap
  echo '"unreachable")'
} >"$work/startup.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/startup.wast"
