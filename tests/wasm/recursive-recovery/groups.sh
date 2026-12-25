# Count declarations even when several members share one source line.
count_forms() {
  local actual
  actual=$(grep -Fo "$2" "$work/$1.dx" | wc -l) || true
  if [[ $actual != "$3" ]]; then
    echo "Expected $3 occurrences of '$2' in $1.dx, found $actual" >&2
    exit 1
  fi
}

prepare_groups() {
  local name
  for name in strict optional open separate larger masks pair different ring self required-links; do
    recover_source "$name" "$name-all"
  done
  for name in strict optional pair; do
    recover_source "$name" "$name-cycle" cycle
  done
  for name in strict optional; do
    count_forms "$name-cycle" '(struct/private ' 1
    count_forms "$name-cycle" '(type/alias/private ' 1
    count_forms "$name-all" '(struct ' 1
    count_forms "$name-all" '(type/alias ' 1
    if grep -E '@[0-9]' "$work/$name-all.dx"; then exit 1; fi
  done
  recover_source self self-loop loop
  count_forms self-loop '(struct/private ' 1
  count_forms self-all '(struct ' 2
  if grep -F '@self' "$work/self-all.dx"; then exit 1; fi
  count_forms required-links-all '(struct ' 2
  expect_failure invalid-default 'unsupported operand type at instruction 0' bad
  expect_failure invalid-forward 'unsupported source recovery for struct.new_default at instruction 0' bad
  recover_source larger larger-empty empty
  count_forms larger-empty '(struct ' 2
  recover_source masks masks-wrap wrap2
  count_forms masks-all '(struct ' 8
  count_forms masks-all ':wasm/open' 4
  recover_source pair pair-left left
  count_forms pair-cycle '(struct/private ' 2
  count_forms pair-left '(struct ' 2
  count_forms pair-all '(struct ' 2
  count_forms different-all '(struct ' 4
  count_forms ring-all '(struct ' 3
  for name in test cast; do
    expect_failure "$name" 'unsupported operand type at instruction 1' run
  done
  for name in imported first-result last-result; do
    expect_failure "$name" 'unsupported function signature or mismatched tail call results' run
  done
}

check_groups() {
  local name make use
  for name in strict optional pair; do
    binary_module "$name-cycle"
    echo '(assert_return (invoke "cycle") (i32.const 1))'
  done
  for name in self-loop self self-all; do
    binary_module "$name"
    echo '(assert_return (invoke "loop") (i32.const 1))'
  done
  for name in strict optional open separate masks pair self; do
    case $name in
      masks) binary_module masks-wrap; echo '(register "single")' ;;
      pair) binary_module pair-left; echo '(register "single")' ;;
    esac
    binary_module "$name" "\$$name"
    binary_module "$name-all" "\$$name-all"
    for make in "$name" "$name-all"; do
      echo "(register \"make\" \$$make)"
      for use in "$name" "$name-all"; do
        echo "(register \"use\" \$$use)"
        case $name in
          strict) cat "$fixtures/mixed.wast" ;;
          optional) sed 's/(;nullable;)/null/g; s/;; optional: //' "$fixtures/mixed.wast" ;;
          *) cat "$fixtures/$name.wast" ;;
        esac
      done
    done
  done
  binary_module larger-empty
  echo '(register "single")'
  for name in larger different ring required-links; do
    binary_module "$name"
    echo '(register "original")'
    binary_module "$name-all"
    echo '(register "rebuilt")'
    cat "$fixtures/$name.wast"
  done
}
