# Compare the original and recovered modules using independent Wasm clients.
build_checker
source "$work/recovery.sh"
inspect() {
  "${engine[@]}" --dir "$work::." "$work/check.wasm" "$@"
}
recover() {
  local original=$1 rebuilt=$2
  shift 2
  recover_module "$original" "$rebuilt" "$@"
  inspect "$original.wasm" "$rebuilt.wasm" "$@"
}

check_unboxed() {
  local pattern='struct\.new'
  if [[ ${2-} == strict ]]; then pattern='\(struct([^[:alnum:]_]|$)|struct\.(new|get)'; fi
  wasm-tools print "$work/$1.wasm" >"$work/$1.wat"
  if grep -Eq "$pattern" "$work/$1.wat"; then
    echo "Unexpected boxed result in $1" >&2
    exit 1
  fi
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
source "$fixtures/bindings.sh"
source "$fixtures/vectors.sh"
source "$fixtures/exceptions.sh"
source "$fixtures/wide.sh"
source "$fixtures/open.sh"
source "$fixtures/shared.sh"
source "$fixtures/slots.sh"
source "$fixtures/reexports.sh"
source "$fixtures/siblings.sh"
source "$fixtures/tags.sh"
source "$fixtures/tag-alias.sh"
source "$fixtures/throw.sh"
source "$fixtures/invalid-throw.sh"
source "$fixtures/non-null.sh"
source "$fixtures/wide-block.sh"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y,memory64=y "$work/check.wast"
