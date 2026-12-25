recover_module locals locals-rebuilt
grep -Fq '(ref/null (cont/T i32/T))' "$work/locals-rebuilt.dx"
if grep -Fq 'array/literal' "$work/locals-rebuilt.dx"; then
  echo 'An array literal replaced a continuation local' >&2
  exit 1
fi

for name in locals locals-rebuilt; do
  binary_module "$name"
  cat <<'WAST'
(assert_return (invoke "saved") (i32.const 42))
(assert_return (invoke "branch") (i32.const 42))
(assert_return (invoke "present") (i32.const 42))
(assert_return (invoke "choice") (i32.const 42))
(assert_return (invoke "default") (i32.const 1))
(assert_trap (invoke "alias") "continuation already consumed")
(assert_trap (invoke "unset") "null reference")
(assert_trap (invoke "reset") "null reference")
(assert_trap (invoke "directnull") "null reference")
WAST
done >>"$work/check.wast"

recover_module helpers helpers-selected via absent reuse
recover_module helpers helpers-rebuilt
for name in helpers helpers-selected helpers-rebuilt; do
  binary_module "$name"
  cat <<'WAST'
(assert_return (invoke "via") (i32.const 42))
(assert_trap (invoke "absent") "null reference")
(assert_trap (invoke "reuse") "continuation already consumed")
WAST
done >>"$work/check.wast"
