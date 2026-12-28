portable_wrapper=$repo/lib/test-wrapper.wasm
portable_output=$repo/lib/test-output.wasm

# A successful test script checks every call in a fresh instance.
run_scripts() {
  wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$@" </dev/null >/dev/null 2>&1
}
portable_batch() {
  "${compiler_runner[@]}" --dir .::. "$portable_wrapper" "$@" < case.wat >| batch.wast 2>/dev/null &&
    run_scripts batch.wast
}

# Runs test tables with an isolated Wasmtime instance per case.
portable_case() {
  local index=$1 seed step=0 batch=128 property=false reason= kind= actual= expected= code
  local out= err= frame header at status exit_code
  local -a row=() kinds=('' '' i32 i64 f32 f64 bool text validation)
  while (( step < cases )); do
    seed=$(((first_seed + step + 2147483648) % 4294967296 - 2147483648))
    # Only an import-free property can reach a second seed without capture.
    if (( step && ! capture && batch && cases - step >= 8 )); then
      if (( batch > cases - step )); then batch=$((cases - step)); fi
      if portable_batch --property "$index" "$seed" "$batch"; then
        step=$((step + batch))
        continue
      fi
      # Replay this batch individually for the first failing seed and exact operands.
      batch=0
    fi
    status=0
    "${wasm_runner[@]}" "${preload[@]}" --invoke run case.wat "$index" "$seed" \
      </dev/null >| case.stdout 2>| case.stderr || status=$?
    if (( BASH_VERSINFO[0] >= 4 )); then mapfile -t row < case.stdout || return 2
    else
      row=()
      while IFS= read -r frame; do row+=("$frame"); done < case.stdout
    fi
    # Guest streams span property cases and precede the result, even on a trap.
    if (( capture )); then
      # The linker checks the suite before the first case can send its header.
      if (( status && ! index && ! step && ! ${#row[@]} )); then
        case $(<case.stderr) in
          *'incompatible import type for `wasi_snapshot_preview1::'*|*'incompatible import type for `capture::'*) return 3 ;;
        esac
      fi
      # A module start function can write before the wrapper sends its header.
      at=0 header=
      while (( at < ${#row[@]} )); do
        frame=${row[at]}
        case $frame in
          [0-3]) [[ -z $header ]] || break; header=$frame ;;
          [OE]*)
            [[ ${frame:1} =~ ^[0-9a-f]+$ ]] && (( ${#frame} % 2 == 1 )) || return 2
            if [[ $frame == O* ]]; then out+=${frame:1}; else err+=${frame:1}; fi ;;
          X*)
            [[ ${frame:1} =~ ^[0-9a-f]{8}$ ]] && (( status && at + 1 == ${#row[@]} )) || return 2
            # Wasmtime Preview 1 only exposes statuses 0 through 125 as normal exits.
            exit_code=$((16#${frame:1}))
            if (( exit_code <= 125 )); then reason="exit $exit_code"; else reason='WebAssembly error'; fi ;;
          *) break ;;
        esac
        at=$((at + 1))
      done
      row=("$header" "${row[@]:at}")
    fi
    if (( ! status )); then
      [[ ${#row[@]} == 4 || ${#row[@]} == 6 ]] || return 2
      code=${row[${#row[@]}-3]}
      [[ $code =~ ^[0-8]$ ]] || return 2
    else
      [[ ${#row[@]} == 1 ]] || return 2
      if [[ -z $reason ]]; then
        case $(<case.stderr) in
          *'wasm trap: '*unreachable*) reason=unreachable ;;
          *'integer divide by zero'*) reason='divide by zero' ;;
          *'integer overflow'*) reason='divide result unrepresentable' ;;
          *'call stack exhausted'*) reason='Maximum call stack size exceeded' ;;
          *'invalid conversion to integer'*) reason='float unrepresentable in integer range' ;;
          *'out of bounds memory access'*) reason='memory access out of bounds' ;;
          *'out of bounds array access'*) reason='array element access out of bounds' ;;
          *'out of bounds table access'*) reason='table index is out of bounds' ;;
          *'null reference'*) reason='dereferencing a null pointer' ;;
          *'cast failure'*) reason='illegal cast' ;;
          *'wasm trap: '*) reason='WebAssembly trap' ;;
          *'missing required memory export'*) reason='WebAssembly error' ;;
          *) return 2 ;;
        esac
      fi
      code=1
    fi
    [[ ${row[0]} =~ ^[0-3]$ ]] || return 2
    last=$((row[0] >> 1))
    if (( row[0] & 1 )); then property=true; fi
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
    if [[ $property == false ]]; then break; fi
    step=$((step + 1))
  done
  if (( step == cases )); then step=0; fi
  if (( index )); then printf ','; else printf '['; fi
  printf '[%s,%d,"%s","%s","%s","%s"' "$property" "$step" "$reason" "$kind" "$actual" "$expected"
  if [[ -n $out || -n $err ]]; then printf ',"%s","%s"' "$out" "$err"; fi
  printf ']'
}

prepare_table() (
  cd -- "$1" || exit 2
  shift
  "${compiler_runner[@]}" --dir .::. "$portable_wrapper" "$@" < "$repo/tools/test-case.wat" 2>/dev/null
)

# Each listing or missing import is one complete JSON value.
emit_row() {
  local row
  row=$(<"$1") && printf '%s\n' "$row"
}

# A resident table has no listing and signals its last slot in the case header.
portable_rows() {
  local previous=$PWD status=0
  cd -- "$1" || return 2
  write_table_rows "$2" || status=$?
  cd -- "$previous" || return 2
  return "$status"
}

write_table_rows() {
  local count=$1 i=0 capture=0 last=0 batch=128 end
  local -a preload=(--preload suite=suite.wasm)
  if [[ $count == *" missing" ]]; then
    if [[ $count != "-1 missing" ]]; then
      emit_row listing || return 2
    fi
    emit_row missing || return 2
    return
  fi
  if [[ $count == *" capture" ]]; then
    capture=1 count=${count% capture}
    preload=(--preload "capture=$repo/tools/test-capture.wat" --preload suite=adapted.wasm)
  fi
  if [[ $count != -1 ]]; then
    [[ $count =~ ^[0-9]+$ ]] || return 2
    emit_row listing || return 2
  fi
  if (( ! count )); then printf '[]\n'; return; fi
  while (( ! last && i != count )); do
    # A resident table has no count and captured calls must never be replayed.
    if (( ! capture && batch && count - i >= 8 )); then
      if (( batch > count - i )); then batch=$((count - i)); fi
      if portable_batch --tests "$count" "$i" "$batch"; then
        for ((end=i+batch; i<end; i++)); do
          if (( i )); then printf ','; else printf '['; fi
          printf '[false,0,"","","",""]'
        done
        if (( i == count )); then last=1; fi
        continue
      fi
      # A property, failure or unsupported script needs individual calls.
      batch=0
    fi
    if portable_case "$i"; then :
    elif [[ $? == 3 ]]; then
      # The dX classifier has checked every name, so only the signature is incompatible.
      printf '{"imports":[]}\n'
      return
    else return 2
    fi
    i=$((i + 1))
  done
  (( count == -1 || (i == count && (last || ! count)) )) || return 2
  printf ']\n'
}

# The worker retains locations and consumes only the ordered rows for this revision.
test_worker_reply() {
  local query=$1 action=$2 ack=$3 line size count=0 snapshot= seen= table=$work/table
  send_worker builtin printf '%b\n' "$query" || return 1
  # An older compiler can answer an unknown request with a table for the saved file.
  if [[ -n $ack ]]; then
    IFS= read -r line <&"$receive" && [[ $line == "$ack" ]] || return 3
  fi
  while IFS= read -r line <&"$receive"; do
    case $line in
      '{"status":'*)
        same_session || return 1
        printf '%s\n' "$line"
        return 0 ;;
      'DXSCALAR2 '*) send_worker scalar_reply "$line" <&"$receive" || return 1 ;;
      *) break ;;
    esac
  done
  [[ $action == test && $line =~ ^DXTEST1\ (0|[1-9][0-9]{0,7})$ ]] || return 2
  size=${BASH_REMATCH[1]}
  if (( size )); then
    (( size <= 67108864 )) || return 2
    head -c "$size" <&"$receive" >| "$table/suite.wasm" &&
      [[ $(wc -c < "$table/suite.wasm") -eq $size ]] || return 1
    table_plan=$(prepare_table "$table" --session) || return 2
  fi
  # Zero reuses the last prepared module, never its results.
  [[ -n $table_plan ]] && same_session || return 1
  portable_rows "$table" "$table_plan" >| "$work/rows" || return 1
  send_worker cat "$work/rows" && IFS= read -r line <&"$receive" &&
    [[ $line == '{"status":'* ]] && same_session || return 1
  printf '%s\n' "$line"
}

session_test_request() {
  local query=$1 action ack= status reply
  case $query in
    test|list) action=$query ;;
    results|'results-import '*) action=test; ack=DXRESULTS1 ;;
    'test-import '*) action=test; ack=DXDRAFT1 ;;
    'list-import '*) action=list; ack=DXDRAFT1 ;;
    *)
      printf '%s\n' '{"status":2,"stdout":"","stderr":"expected test, list, results, test-import, list-import or results-import\n"}'
      return ;;
  esac
  if ! same_session && ! open_session 2>/dev/null; then
    close_session
    printf '%s\n' '{"status":1,"stdout":"","stderr":"Cannot open test session inputs\n"}'
    return
  fi
  if test_worker_reply "$query" "$action" "$ack"; then return; else status=$?; fi
  close_session
  if (( status == 3 )); then
    if [[ $ack == DXRESULTS1 ]]; then
      printf '%s\n' '{"status":1,"stdout":"","stderr":"Test worker did not acknowledge the results request.\n"}'
    else
      printf '%s\n' '{"status":1,"stdout":"","stderr":"Test worker did not acknowledge the draft.\n"}'
    fi
    return
  fi
  # Only an unsupported module or protocol before execution can redirect this request.
  local -a test_args=(--compiler "$work/dx.wasm" ${test_workspace:+--workspace "$test_workspace"}
    --filter "$filter" --seed "$first_seed" --cases "$cases" --stdio "$test_label")
  if (( status == 2 )) && [[ -z $ack && -f $repo/tools/test.mjs ]] &&
     reply=$(printf '%s\n' "$query" | test_fallback) && [[ $reply == '{"status":'* ]]; then
    printf '%s\n' "$reply"
  else
    printf '%s\n' '{"status":1,"stdout":"","stderr":"Test worker failed\n"}'
  fi
}

# Prepare bounded groups before starting any cases so a failed group can fall back safely.
prepare_tables() {
  local i lines line
  local -a dirs=("${@#"$stage/"}")
  for (( i=0; i<${#dirs[@]}; i+=32 )); do
    set -- "${dirs[@]:i:32}"
    lines=$(prepare_table "$stage" --tables "$@") || return 1
    while IFS= read -r line; do plans+=("$line"); done <<< "$lines"
    (( ${#plans[@]} == i + $# )) || return 1
  done
}

# A failed assertion or a property sends just this group back through the individual runner.
check_single_cases() {
  local first=$1 stride=$2 i j slot
  if (( ${#plans[@]} < 8 )); then return 0; fi
  local -a slots=() scripts=()
  for ((i=first; i<${#suites[@]}; i+=16*stride)); do
    slots=() scripts=()
    for ((j=i; j<i+16*stride && j<${#suites[@]}; j+=stride)); do
      if [[ ${plans[j]} == 1 && -f ${suites[j]}/case.wast ]]; then
        slots+=("$j")
        scripts+=("${suites[j]}/case.wast")
      fi
    done
    if (( ${#scripts[@]} >= 4 )) && run_scripts "${scripts[@]}"; then
      for slot in "${slots[@]}"; do plans[slot]=passed; done
    fi
  done
}

portable_suite() {
  local dir=${suites[$1]} plan=${plans[$1]-}
  if [[ $plan == passed ]]; then
    emit_row "$dir/listing" || return 2
    printf '[[false,0,"","","",""]]\n'
    return
  fi
  if [[ -z $plan ]]; then plan=$(prepare_table "$dir") || return 2; fi
  portable_rows "$dir" "$plan" || return 2
}
# Older Bash waits for a whole batch, so let each worker advance independently.
portable_worker() {
  local slot=$1
  check_single_cases "$slot" "$limit"
  while (( slot < ${#suites[@]} )); do
    portable_suite "$slot" >| "${parts[slot]}" || return 2
    slot=$((slot + limit))
  done
}
# Stage all rows before reporting so an unsupported module can redirect the entire request.
portable_report() {
  local limit=1 retry=0 failed=0 i=0
  local -a pids=() parts=() plans=()
  if [[ $1 == --batch || $1 == --page ]]; then limit=$4; shift 4; else set -- "$stage"; fi
  local -a suites=("$@")
  if (( $# >= 4 )); then prepare_tables "$@" || plans=(); fi
  : >| "$stage/rows" || return 2
  if (( limit < 2 || $# < 2 )); then
    check_single_cases 0 1
    for ((i=0; i<$#; i++)); do portable_suite "$i" >> "$stage/rows" || return 2; done
  else
    for ((i=0; i<$#; i++)); do parts+=("$stage/rows.$i"); done
    if can_wait_for_any; then
      check_single_cases 0 1
      for ((i=0; i<$#; i++)); do
        portable_suite "$i" >| "${parts[i]}" &
        pids+=("$!")
        if (( ${#pids[@]} == limit )); then collect_listing_slot || return 2; fi
      done
    else
      for ((i=0; i<limit && i<$#; i++)); do
        portable_worker "$i" &
        pids+=("$!")
      done
    fi
    collect_listings && (( ! failed )) || return 2
    # Read the results in request order with a bounded argument list.
    for ((i=0; i<${#parts[@]}; i+=64)); do
      cat "${parts[@]:i:64}" >> "$stage/rows" || return 2
    done
  fi
  "${compiler_runner[@]}" --dir "$stage::." "$portable_output" "${report[@]}" < "$stage/rows"
}
