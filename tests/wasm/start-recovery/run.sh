source "$work/recovery.sh"
for name in imported local; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
done
cp "$fixtures/shared.dx" "$work/"
compile_fixture shared.dx >"$work/shared.wasm"
for name in imported local shared; do recover_source "$name" "$name-first"; done
compile_recovered imported-first local-first shared-first
for name in imported local shared; do recover_source "$name-first" "$name-again"; done
compile_recovered imported-again local-again shared-again
for name in imported local shared; do cmp "$work/$name-first.wasm" "$work/$name-again.wasm"; done
build_checker
"${engine[@]}" --dir "$work::." "$work/check.wasm"

{
  for name in imported imported-first local local-first; do
    binary_module "$name" 'definition $code'
    cat "$fixtures/host.wast"
    for count in 1 2; do
      echo '(module instance $client $code)'
      echo "(assert_return (get \$host \"calls\") (i32.const $count))"
      echo '(assert_return (get $host "last") (i32.const 7))'
    done
  done
  for name in shared shared-first; do
    binary_module "$name" 'definition $code'
    cat <<'WAST'
(module instance $a $code)
(assert_return (invoke $a "read") (i32.const 1))
(assert_return (invoke $a "boot") (i32.const 0))
(assert_return (invoke $a "read") (i32.const 2))
(module instance $b $code)
(assert_return (invoke $b "read") (i32.const 1))
(assert_return (invoke $a "read") (i32.const 2))
WAST
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/check.wast"
