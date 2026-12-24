# Compare packed types with an independent WAT provider and with separate dX modules.
cp tests/wasm/packed-refs/*.dx "$work/"
for name in client provider consumer wrong check; do
  compile_fixture "$name.dx" std/*.dx >"$work/$name.wasm"
done
{
  cat tests/wasm/packed-refs/host.wast
  echo '(register "host")'
  binary_module client
  echo '(register "client")'
  binary_module provider '$provider'
  echo '(register "p")'
  for name in saved changed echo first split; do echo "(register \"$name\")"; done
  binary_module consumer
  echo '(register "consumer")'
  binary_module check
  echo '(assert_return (invoke "classify-all") (i32.const 1))'
  for n in 0 1; do
    echo "(assert_return (invoke \"frozen-size\" (i32.const $n)) (i32.const -2))"
    for call in text-case byte-case; do
      echo "(assert_return (invoke \"$call\" (i32.const $n)) (i32.const 1))"
    done
    for call in frozen-text frozen-bytes text-bytes text-call byte-text byte-call; do
      echo "(assert_trap (invoke \"$call\" (i32.const $n)) \"cast failure\")"
    done
  done
  echo '(assert_return (invoke "exchange") (i32.const 1))'

  # Replace exactly one import at a time and restore the original before the next mismatch.
  binary_module wrong '$wrong'
  for name in saved changed echo first split; do
    echo "(register \"$name\" \$wrong)"
    echo '(assert_unlinkable'
    binary_module consumer
    echo '"incompatible import type")'
    echo "(register \"$name\" \$provider)"
  done
} >"$work/packed.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/packed.wast"
