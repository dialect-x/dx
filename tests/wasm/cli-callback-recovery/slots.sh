# Compare default locals and name collisions before and after source recovery.
for name in local-names named-slots; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
  recover "$name" "$name-rebuilt"
  for module in "$name" "$name-rebuilt"; do
    binary_module "$module"
    if [[ $name == local-names ]]; then
      echo '(assert_return (invoke "f") (i32.const 3))'
    else
      cat <<'WAST'
(assert_return (invoke "update" (i32.const 10)) (i32.const 31))
(assert_return (invoke "branch" (i32.const 0)) (i32.const 0))
(assert_return (invoke "branch" (i32.const 1)) (i32.const 2))
(assert_return (invoke "wide") (i64.const 0))
(assert_return (invoke "empty") (i32.const 1))
WAST
    fi
  done >>"$work/check.wast"
done

grep -Fq '(x 2)' "$work/local-names-rebuilt.dx"
for binding in '(old arg)' '(score (array/literal i32/T 6))' '(array/set score 0 4)' '(zero 0)' '(wideZero ' '(node (ref/null '; do
  grep -Fq "$binding" "$work/named-slots-rebuilt.dx"
done
if grep -Fq '(array/set score 0 6)' "$work/named-slots-rebuilt.dx"; then exit 1; fi
