# Runs pure test tables with an isolated Wasmtime instance per case.
portable_case() {
  local index=$1 seed=$first_seed step=0 property=false reason= kind= actual= expected= code
  local -a row=() kinds=('' '' i32 i64 f32 f64 bool text validation)
  while :; do
    if "${wasm_runner[@]}" --preload suite=suite.wasm --invoke run case.wat "$index" "$seed" \
        </dev/null >| result 2>| error; then
      mapfile -t row < result || return 2
      [[ ${#row[@]} == 4 || ${#row[@]} == 6 ]] || return 2
      code=${row[-3]}
      [[ $code =~ ^[0-8]$ ]] || return 2
    else
      mapfile -t row < result || return 2
      [[ ${#row[@]} == 1 ]] || return 2
      case $(<error) in
        *unreachable*) reason=unreachable ;;
        *'integer divide by zero'*) reason='divide by zero' ;;
        *'integer overflow'*) reason='divide result unrepresentable' ;;
        *'call stack exhausted'*) reason='Maximum call stack size exceeded' ;;
        *) return 2 ;;
      esac
      code=1
    fi
    [[ ${row[0]} == 0 || ${row[0]} == 1 ]] || return 2
    if [[ ${row[0]} == 1 ]]; then property=true; fi
    if (( code )); then
      reason=${reason:-returned false}
      kind=${kinds[code]}
      if (( code >= 7 )); then
        [[ ${#row[@]} == 6 && ${row[1]} =~ ^[0-9a-f]*$ && ${row[2]} =~ ^[0-9a-f]*$ ]] || return 2
        actual=${row[1]} expected=${row[2]}
      elif (( code >= 2 )); then
        actual=${row[2]} expected=${row[3]}
        [[ $actual =~ ^-?[0-9]+$ && $expected =~ ^-?[0-9]+$ ]] || return 2
        if [[ $kind == bool ]]; then
          if [[ $actual == 0 ]]; then actual=false; else actual=true; fi
          if [[ $expected == 0 ]]; then expected=false; else expected=true; fi
        fi
      fi
      break
    fi
    if [[ $property == false ]] || (( step + 1 == cases )); then step=0; break; fi
    step=$((step + 1))
    seed=$(((first_seed + step + 2147483648) % 4294967296 - 2147483648))
  done
  printf '[%s,%d,"%s","%s","%s","%s"]' "$property" "$step" "$reason" "$kind" "$actual" "$expected"
}

portable_suite() (
  local count i
  cd -- "$1" || exit 2
  count=$("${wasm_runner[@]}" --dir .::. "$repo/lib/test-wrapper.wasm" < "$repo/tools/test-case.wat" 2>/dev/null) || exit 2
  [[ $count =~ ^[0-9]+$ ]] || exit 2
  cat listing || exit 2
  printf '\n['
  for ((i=0; i<count; i++)); do
    if (( i )); then printf ','; fi
    portable_case "$i" || exit 2
  done
  printf ']\n'
)

# Stage all rows before reporting so an unsupported module can redirect the entire request.
portable_report() {
  local suite
  if [[ $1 == --batch ]]; then shift 4; else set -- "$stage"; fi
  : >| "$stage/rows" || return 2
  for suite in "$@"; do
    portable_suite "$suite" >> "$stage/rows" || return 2
  done
  "${wasm_runner[@]}" --dir "$stage::." "$repo/lib/test-output.wasm" "${report[@]}" < "$stage/rows"
}
