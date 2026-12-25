source "$work/recovery.sh"
build_checker
"${engine[@]}" --dir "$work::." "$work/check.wasm"
for file in "$work/"*.wat "$fixtures/"*.wat; do
  name=${file##*/}
  wasm-tools parse "$file" -o "$work/${name%.wat}.wasm"
  wasm-tools validate "$work/${name%.wat}.wasm"
done

recover_source links local-only local
test "$(grep -Fo '(type/alias/private ' "$work/local-only.dx" | wc -l)" = 4
recover_source links links-all
test "$(grep -Eo '\(type/alias R[0-9]+ ' "$work/links-all.dx" | wc -l)" = 4
test "$(grep -Eo '\(struct R[0-9]+ ' "$work/links-all.dx" | wc -l)" = 1
recover_source links rows rows
recover_source twins twins-all
orders=(reverse inner outer first required)
for name in "${orders[@]}"; do recover_source "$name" "$name-run" run; done
compile_recovered local-only links-all rows twins-all "${orders[@]/%/-run}"

{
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
