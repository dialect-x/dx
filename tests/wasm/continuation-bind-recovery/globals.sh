# Observe a consumed reference and then a cleared slot on the same instance.
for name in globals globals-selected globals-rebuilt; do
  binary_module "$name"
  cat <<'WAST'
(assert_trap (invoke "before") "null reference")
(assert_return (invoke "after") (i32.const 42))
(assert_trap (invoke "before") "continuation already consumed")
(assert_return (invoke "overwrite") (i32.const 42))
(assert_trap (invoke "before") "null reference")
(assert_trap (invoke "again") "continuation already consumed")
WAST
done >>"$work/check.wast"

# A block-local continuation needs no cell, while an assignment escaping its arm needs one in dX.
queue_recovery scoped-1 scoped-2 scoped
queue_recovery nested-1 nested-2 nested
compile_recovered scoped-2 nested-2
for suffix in -1 -2; do
  if grep -Fq 'array/literal' "$work/scoped$suffix.dx"; then
    echo "Unnecessary cell in scoped$suffix.dx" >&2
    exit 1
  fi
  grep -Fq 'array/literal (Nullable (cont/T ' "$work/nested$suffix.dx"
  wasm-tools print "$work/nested$suffix.wasm" >"$work/nested$suffix.wat"
  if grep -Eq '\(array[[:space:]]|(^|[^[:alnum:]_])array\.' "$work/nested$suffix.wat"; then
    echo "Expected the local cell to disappear from nested$suffix.wasm" >&2
    exit 1
  fi
done
for suffix in '' -1 -2; do
  for name in scoped nested; do
    binary_module "$name$suffix"
    echo "(assert_return (invoke \"$name\") (i32.const 42))"
  done
done >>"$work/check.wast"

index=0
while IFS='|' read -r selection declaration message; do
  name=global-$index
  {
    echo '(module'
    cat "$fixtures/continuation-types.wat"
    echo "$declaration"
    echo ')'
  } | wasm-tools parse - -o "$work/$name.wasm"
  reject_recovery "$name" bad
  printf '%s\n' "$message" | cmp - "$work/$name.err"
  case $selection in
    both) expect_failure "$name" "$message" ;;
    selected) ;;
    *) exit 1 ;;
  esac
  index=$((index + 1))
done <<'CASES'
both|(global (export "bad") (ref $two) (ref.null $two))|unsupported global type at index 0
both|(global (export "bad") (ref null $two) (ref.null $binary))|unsupported global type at index 0
both|(global (export "bad") (ref null $two) (ref.null $one))|unsupported global type at index 0
both|(global (export "bad") (ref null $two) (ref.func $digits))|unsupported global type at index 0
both|(global (export "bad") (ref null $two) (global.get 0))|unsupported global type at index 0
both|(global (mut (ref null $two)) (ref.null $two)) (global (export "bad") (ref null $two) (global.get 0))|unsupported global type at index 1
selected|(global (ref null $two) (ref.null $two)) (func (export "bad") (type $empty) ref.null $two global.set 0 i32.const 0)|cannot write an immutable global
selected|(global (mut (ref null $two)) (ref.null $two)) (func (export "bad") (type $empty) ref.null $one global.set 0 i32.const 0)|unsupported operand type at instruction 1
CASES
