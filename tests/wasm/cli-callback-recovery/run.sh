# Compare the original and recovered modules using independent Wasm clients.
build_checker
fixtures=tests/wasm/$group
"${engine[@]}" --dir tools::. --dir std::std "$selected" --std-preopen --entry recover.dx build >"$work/recover.wasm"
inspect() {
  "${engine[@]}" --dir "$work::." "$work/check.wasm" "$@"
}
recover() {
  local original=$1 rebuilt=$2
  shift 2
  "${engine[@]}" "$work/recover.wasm" "$@" <"$work/$original.wasm" >"$work/$rebuilt.dx"
  compile_fixture "$rebuilt.dx" >"$work/$rebuilt.wasm"
  inspect "$original.wasm" "$rebuilt.wasm" "$@"
}

cp "$fixtures/split.dx" "$work/"
compile_fixture split.dx >"$work/split.wasm"
wasm-tools validate "$work/split.wasm"
binary_module split >"$work/check.wast"
cat >>"$work/check.wast" <<'WAST'
(assert_return (invoke "split" (i32.const 20)) (i32.const 20) (i64.const 21))
(assert_return (invoke "read" (i32.const 20)) (i32.const 41))
WAST

source "$fixtures/results.sh"
source "$fixtures/imports.sh"
source "$fixtures/order.sh"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/check.wast"
