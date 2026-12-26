# Compile the same handlers once for both tag configurations.
cp -R tests/wasm/exceptions/ordered/{host,*.dx} "$work/"
compile_fixture ordered-multi.dx host/tags.dx >"$work/ordered-multi.wasm"
compile_fixture ordered-forward.dx std/*.dx >"$work/ordered-forward.wasm"
for name in event env consumer check; do
  compile_fixture "ordered-$name.dx" >"$work/ordered-$name.wasm"
done

# Swapping fields, returning a captured argument and widening a reference need handler bodies.
wasm-tools print "$work/ordered-forward.wasm" >"$work/ordered-forward.wat"
[[ $(grep -Fc 'try_table (result ' "$work/ordered-forward.wat") == 4 ]] || exit 1
[[ $(grep -Fc 'try_table (catch ' "$work/ordered-forward.wat") == 3 ]] || exit 1

{
  binary_module ordered-event '$first'
  echo '(register "a" $first)'
  binary_module ordered-event '$second'
  for shared in 0 1; do
    if [[ $shared == 1 ]]; then
      echo '(module (tag (export "first") (export "second") (param i32)))'
      echo '(register "host") (register "b" $first)'
    else
      echo '(module (tag (export "first") (param i32)) (tag (export "second") (param i32)))'
      echo '(register "host") (register "b" $second)'
    fi
    for name in multi forward env consumer; do
      binary_module "ordered-$name"
      echo "(register \"$name\")"
    done
    binary_module ordered-check
    for check in dispatches targets; do
      echo "(assert_return (invoke \"$check\" (i32.const $shared)) (i32.const 1))"
    done
  done
} >"$work/ordered.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/ordered.wast"
