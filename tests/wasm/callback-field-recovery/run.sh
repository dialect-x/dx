source "$work/recovery.sh"
build_checker
"${engine[@]}" --dir "$work::." "$work/check.wasm"
pending=()
for shape in record array; do
  for name in "$shape" "$shape"-{clear,valid,invoke,mutable,reverse,holder,client,import}; do
    wasm-tools parse "$work/$name.wat" -o "$work/$name.wasm"
    case $name in
      *-mutable|*-reverse)
        reject_recovery "$name" run
        echo 'unsupported function signature or mismatched tail call results' | cmp - "$work/$name.err" ;;
      *) wasm-tools validate "$work/$name.wasm" ;;
    esac
  done
  recover_source "$shape" "$shape-all"
  recover_source "$shape-valid" "$shape-run" run
  recover_source "$shape-holder" "$shape-id" id
  recover_source "$shape-holder" "$shape-whole"
  expect_failure "$shape-import" 'unsupported function signature or mismatched tail call results' run
  pending+=("$shape-all" "$shape-run" "$shape-id" "$shape-whole")
done
compile_recovered "${pending[@]}"
for shape in record array; do recover_source "$shape-all" "$shape-again"; done
compile_recovered record-again array-again
"${engine[@]}" --dir "$work::." "$work/check.wasm" check

{
  for shape in record array; do
    binary_module "$shape-clear"
    echo '(register "client")'
    for name in "$shape" "$shape-all" "$shape-again"; do
      binary_module "$name"
      echo '(register "host")'
      echo '(module'
      cat "$work/$shape-types.wat" "$fixtures/mutation.wast"
      # The rebuilt reader checks null before calling the field.
      trap='null reference'
      if [[ $name == "$shape" ]]; then trap='null function reference'; fi
      echo "(assert_trap (invoke \"read\") \"$trap\")"
      echo '(assert_return (invoke "reset"))'
      echo '(assert_return (invoke "read") (i32.const 42))'
    done
    for name in "$shape-valid" "$shape-run"; do
      binary_module "$name"
      echo '(register "host")'
      binary_module "$shape-invoke"
      cat <<'WAST'
(register "reader")
(module
  (import "reader" "invoke" (func $invoke (result anyref)))
  (func (export "read") (result i32) call $invoke ref.cast (ref i31) i31.get_s))
(assert_return (invoke "read") (i32.const 42))
WAST
    done
    for name in "$shape-holder" "$shape-id" "$shape-whole"; do
      binary_module "$name"
      echo '(register "host")'
      if [[ $name != "$shape-id" ]]; then echo '(assert_return (invoke "run") (i32.const 42))'; fi
      binary_module "$shape-client"
      echo '(assert_return (invoke "invoke") (i32.const 42))'
    done
  done
} >"$work/check.wast"
wasmtime wast "$work/check.wast"
