# A valid sibling confirms the common declarations work before checking diagnostics.
handler() {
  printf '(tag stop []) (tag payload [i32/T]) (export/fn run [] i32/T %s)\n' "$2" >"$work/$1.dx"
  if [[ $# == 2 ]]; then
    compile_fixture "$1.dx" >"$work/$1.wasm"
  else
    reject_fixture "$3$" "$1.dx"
  fi
}
handler valid '(try 0 (catch/ref payload [x e] x) (catch/all 2))'
handler empty '(try 0)' 'try expects a body and at least one handler'
handler order '(try 0 (catch/all 1) (catch stop [] 2))' 'catch/all must be the last handler'
handler duplicate '(try 0 (catch/all [e] 1) (catch/all 2))' 'catch/all must be the last handler'
handler binding '(try 0 (catch stop [] 1) (catch/all [] 2))' "'catch/all' expects 1 binding, got 0"
handler missing '(try 0 (catch stop [] 1) (catch/ref payload [x] x))' "'catch/ref' expects 2 bindings including the exception, got 1"
handler scope '(try 0 (catch payload [x] x) (catch stop [] x))' "unbound name 'x'"
handler result '(try (throw stop) (catch stop [] 1) (catch/all false))' 'catch/all handler expects i32/T, got bool/T'

build_driver exceptions/generate
"${engine[@]}" "$work/generate.wasm" >"$work/wide.dx"
cp tests/wasm/exceptions/{local,quotient,check}.dx "$work/"
for name in local quotient wide check; do
  compile_fixture "$name.dx" >"$work/$name.wasm"
done
{
  for name in local quotient wide; do
    binary_module "$name"
    echo "(register \"$name\")"
  done
  binary_module check
  echo '(assert_return (invoke "exits") (i32.const 1))'
  echo '(assert_return (invoke "many") (i32.const 1))'
  echo '(assert_trap (invoke "trap-before-throw") "integer divide by zero")'
} >"$work/local.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/local.wast"

source tests/wasm/exceptions/ordered.sh
source tests/wasm/exceptions/rethrow.sh
