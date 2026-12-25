source "$work/recovery.sh"
build_checker fixture.dx single.dx multiple.dx
"${engine[@]}" --dir "$work::." "$work/check.wasm" >"$work/cases"

pending=()
while read -r name opcode forbidden; do
  wasm-tools parse "$work/$name.wat" -o "$work/$name.wasm"
  if [[ $opcode == invalid ]]; then
    reject_recovery "$name" run
    echo 'unsupported function signature or mismatched tail call results' | cmp - "$work/$name.err"
  else
    recover_source "$name" "$name-rebuilt" run
    pending+=("$name-rebuilt")
  fi
done <"$work/cases"
compile_recovered "${pending[@]}"

while read -r name opcode forbidden; do
  if [[ $opcode == invalid ]]; then continue; fi
  wat=$work/$name-rebuilt.wat
  wasm-tools print "$work/$name-rebuilt.wasm" >"$wat"
  if [[ $opcode != - ]]; then grep -Eq "^[[:space:]]+$opcode " "$wat"; fi
  case $forbidden in
    struct) pattern='struct\.(new|get)' ;;
    cast) pattern='ref\.cast' ;;
    -) pattern= ;;
    *) echo "Unknown exclusion for $name" >&2; exit 1 ;;
  esac
  if [[ -n $pattern ]] && grep -Eq "$pattern" "$wat"; then
    echo "Unexpected $forbidden operation in $name" >&2
    exit 1
  fi

  # Use a distinct provider instance even when testing the original module.
  binary_module "$name"
  echo '(register "provider")'
  for subject in "$name" "$name-rebuilt"; do
    binary_module "$subject"
    echo '(register "subject")'
    cat "$work/$name.wast"
  done
done <"$work/cases" >"$work/check.wast"
wasmtime wast "$work/check.wast"
