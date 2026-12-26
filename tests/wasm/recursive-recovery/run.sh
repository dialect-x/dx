source "$work/recovery.sh" --batch
build_checker
"${engine[@]}" --dir "$work::." "$work/check.wasm"
for file in "$work/"*.wat "$fixtures/"*.wat; do
  name=${file##*/}
  wasm-tools parse "$file" -o "$work/${name%.wat}.wasm"
  case $name in
    invalid-default.wat) expect_invalid invalid-default 'unsupported operand type at instruction 0' bad ;;
    invalid-matrix.wat) expect_invalid invalid-matrix 'unsupported operand type at instruction 5' bad ;;
    invalid-forward.wat) expect_invalid invalid-forward 'unsupported source recovery for struct.new_default at instruction 0' bad ;;
    *) wasm-tools validate "$work/${name%.wat}.wasm" ;;
  esac
done

recover_source links local-only local
test "$(grep -Fo '(type/alias/private ' "$work/local-only.dx" | wc -l)" = 4
recover_source links links-all
test "$(grep -Eo '\(type/alias R[0-9]+ ' "$work/links-all.dx" | wc -l)" = 4
test "$(grep -Eo '\(struct R[0-9]+ ' "$work/links-all.dx" | wc -l)" = 1
queue_recovery links rows rows
queue_recovery twins twins-all
orders=(reverse inner outer first required)
for name in "${orders[@]}"; do queue_recovery "$name" "$name-run" run; done
source "$fixtures/groups.sh"
prepare_groups
source "$fixtures/nested.sh"
prepare_nested
source "$fixtures/element.sh"
prepare_elements
compile_recovered self-loop self-all required-links-all {strict,optional,pair}-cycle larger-empty masks-wrap pair-left \
  {strict,optional,open,separate,larger,masks,pair,different,ring}-all \
  local-only links-all rows twins-all "${orders[@]/%/-run}" "${nested_names[@]}" "${element_names[@]}"

{
  check_groups
  check_nested
  check_elements
  binary_module local-only
  echo '(assert_return (invoke "local") (i32.const 1))'
  binary_module rows
  echo '(register "single")'
  for name in links links-all twins twins-all; do binary_module "$name" "\$$name"; done
  for group_name in links twins; do
    for make in "$group_name" "$group_name-all"; do
      echo "(register \"make\" \$$make)"
      for use in "$group_name" "$group_name-all"; do
        echo "(register \"use\" \$$use)"
        cat "$fixtures/$group_name.wast"
      done
    done
  done
  for name in "${orders[@]}"; do
    for version in "$name" "$name-run"; do
      binary_module "$version"
      echo '(register "api")'
      binary_module "$name-client"
      echo '(assert_return (invoke "empty") (i32.const 1))'
    done
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/check.wast"
