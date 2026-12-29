# Exercise both explicit compiler selection and inherited selection across a pipe.
build_checker
bash tests/commands/recover-format.sh --compiler "$selected"
printf '\n  (fn scale [(x i32/T)] i32/T (* x 5))\n  (export/fn answer [] i32/T (- (scale 9) 3))' >"$work/inline.dx"
compile_fixture inline.dx >"$work/inline.wasm"
(
  dx=$PWD/dx
  compiler=$selected
  if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
  fixtures=$PWD/tests/wasm/$group
  recover() {
    "$dx" recover --compiler "$compiler" "$@"
  }
  cd "$work"
  status=0
  recover "$PWD/inline.wasm" answer missing >missing.out 2>missing.err || status=$?
  [[ $status == 1 && ! -s missing.out ]] || exit 1
  printf 'unknown export missing\n' | cmp - missing.err
  recover "$PWD/inline.wasm" answer >recovered.dx
  recover --exports-json '["answer","answer"]' - <inline.wasm | cmp - recovered.dx
  case_id=0
  for invalid in '[]' '["answer",null]' '{"name":"answer"}' '['; do
    case_id=$((case_id+1))
    status=0
    recover --exports-json "$invalid" inline.wasm >"invalid-$case_id.out" 2>"invalid-$case_id.err" || status=$?
    [[ $status == 1 && ! -s "invalid-$case_id.out" ]] || exit 1
    echo 'Expected a nonempty JSON array of export names.' | cmp - "invalid-$case_id.err"
  done
  for suffix in mixed duplicate; do
    options=(--exports-json '["answer"]')
    if [[ $suffix == mixed ]]; then options+=(inline.wasm answer)
    else options+=(--exports-json '["answer"]' inline.wasm)
    fi
    status=0
    recover "${options[@]}" >"names-$suffix.out" 2>"names-$suffix.err" || status=$?
    [[ $status == 2 && ! -s "names-$suffix.out" ]] || exit 1
    grep -Fq 'Usage: dx recover ' "names-$suffix.err"
  done
  source "$fixtures/casts.sh"

  export DX_COMPILER=$compiler
  printf '%s\n%s' '(export/fn answer [] i32/T 42)' '(export/fn other [] i32/T 0)' >"pipe source.dx"
  for format in wasm wat; do
    request=(recover)
    if [[ $format == wat ]]; then request+=(--wat); fi
    {
      "$dx" build --module "pipe source.dx" --format "$format" -o - |
        "$dx" "${request[@]}" - answer |
        "$dx" build --module - -o - >"$format.wasm"
    } 2>"$format.err" || { cat "$format.err" >&2; exit 1; }
    [[ ! -s $format.err ]] || exit 1
    "${engine[@]}" --dir . check.wasm "$format.wasm"
  done

  status=0
  {
    "$dx" build --module "pipe source.dx" -o - |
      "$dx" recover - missing |
      "$dx" build --module - -o -
  } >failed.out 2>failed.err || status=$?
  [[ $status == 1 && ! -s failed.out ]] || exit 1
  grep -Fq 'unknown export missing' failed.err
  grep -Fq '<stdin>: empty source stream' failed.err

  status=0
  printf '(module (func bogus))' | "$dx" recover --wat - >malformed.out 2>malformed.err || status=$?
  [[ $status == 1 && ! -s malformed.out ]] || exit 1
  grep -Fq bogus malformed.err
  printf '%s' '(module (func (export "--wat") (result i32) i32.const 42))' >no-extension
  recover --wat "$PWD/no-extension" --wat >named.dx
  grep -Fq '(export "--wat" ' named.dx
)
compile_fixture casts.dx >"$work/rebuilt.wasm"
compile_fixture recovered.dx >"$work/out.wasm"
{
  for module in inline out wasm wat; do
    binary_module "$module"
    echo '(assert_return (invoke "answer") (i32.const 42))'
  done
  binary_module rebuilt
  cat <<'WAST'
(register "casts")
(module
  (import "casts" "make" (func $make (result structref)))
  (import "casts" "--custom-descriptors" (func $cast (param structref) (result i32)))
  (import "casts" "fail" (func $fail (param structref) (result i32)))
  (func (export "cast") (result i32 i32)
    ref.null struct call $cast call $make call $cast)
  (func (export "fail") (result i32 i32)
    ref.null struct call $fail call $make call $fail))
(assert_return (invoke "cast") (i32.const 1) (i32.const 0))
(assert_return (invoke "fail") (i32.const 1) (i32.const 0))
WAST
} >"$work/pipeline.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/pipeline.wast"
