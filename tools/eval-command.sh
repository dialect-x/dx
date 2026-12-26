# The launcher loads these functions only for dx eval.
# Wasmtime reports the same trap for division and remainder.
# Inspect the faulting opcode only when that distinction matters.
scalar_trap() {
  local diagnostic offset opcode
  diagnostic=$(<"$work/trap")
  case $diagnostic in
    *'wasm trap: interrupt'*)
      if [[ -n $deadline ]]; then printf 'execution timed out after %s ms\n' "$deadline"
      else cat "$work/trap"; fi ;;
    *'wasm trap: integer divide by zero'*)
      if [[ $diagnostic =~ 0:[[:space:]]+(0x[[:xdigit:]]+)[[:space:]]+- ]]; then
        offset=${BASH_REMATCH[1]}
        opcode=$(od -An -tx1 -j "$offset" -N1 "$work/value.wasm")
        case $opcode in *6f|*70|*81|*82) echo 'remainder by zero'; return ;; esac
      fi
      echo 'divide by zero' ;;
    *'wasm trap: integer overflow'*) echo 'divide result unrepresentable' ;;
    *'wasm trap: wasm `unreachable` instruction executed'*) echo 'unreachable' ;;
    *'wasm trap: out of bounds array access'*) echo 'array element access out of bounds' ;;
    *'wasm trap: out of bounds memory access'*) echo 'memory access out of bounds' ;;
    *'wasm trap: invalid conversion to integer'*) echo 'float unrepresentable in integer range' ;;
    *'wasm trap: call stack exhausted'*) echo 'Maximum call stack size exceeded' ;;
    *'wasm trap: null reference'*) echo 'dereferencing a null pointer' ;;
    *'wasm trap: cast failure'*) echo 'illegal cast' ;;
    *) cat "$work/trap" ;;
  esac
}
# Wait until the launcher has saved both pipe descriptors even for an immediate diagnostic.
expression_compiler() {
  # The terminal editor handles Ctrl+C and sends cancellation over the pipe.
  # Bash versions differ in the signal disposition inherited by a coprocess.
  if [[ -n $terminal ]]; then trap '' INT; fi
  IFS= read -r _ || return 1
  exec "$@"
}
# Read the checked module from stdin and use descriptor 3 only for scalar replies.
expression_reply() {
  local -a guest=("${wasm_runner[@]}")
  if [[ -n $deadline ]]; then guest+=(-W "timeout=${deadline}ms"); fi
  local size value helper limit text_limit label
  IFS=' ' read -r size helper limit text_limit label || return 0
  if [[ $size == helper ]]; then
    [[ -n $helper && " $helpers " == *" $helper "* && $limit =~ ^[1-9][0-9]*$ ]] || return 1
    [[ -z $text_limit || $text_limit =~ ^[1-9][0-9]*$ ]] || return 1
    exec 3>&-
    cat >"$work/value.wasm" || return 1
    if [[ -n $deadline ]]; then
      local status=0
      "$repo/lib/test-host" --timed-display "$deadline" "$repo/lib/eval-$helper.wasm" \
        "$limit" ${text_limit:+"$text_limit"} ${label:+"$label"} <"$work/value.wasm" || status=$?
      if [[ $status == 124 ]]; then
        printf 'execution timed out after %s ms\n' "$deadline" >&2
        return 1
      fi
      return "$status"
    fi
    if ! "${wasm_runner[@]}" --preload "expr=$work/value.wasm" "$repo/lib/eval-$helper.wasm" \
        "$limit" ${text_limit:+"$text_limit"} ${label:+"$label"} </dev/null 2>"$work/trap"; then
      scalar_trap >&2
      return 1
    fi
    return 0
  fi
  if [[ $size == preview ]]; then
    exec 3>&-
    : >"$work/preview"
    if [[ -n $native ]]; then
      cat >/dev/null
      echo 'missing native display helper' >&2
      return 1
    fi
    node "$repo/tools/eval-runtime.mjs" ${deadline:+"$deadline"}
    return $?
  fi
  [[ $size =~ ^[1-9][0-9]{0,8}$ ]] || return 0
  head -c "$size" >"$work/value.wasm" || return 1
  if ! value=$("${guest[@]}" --invoke value "$work/value.wasm" </dev/null 2>"$work/trap"); then
    scalar_trap >&2
    return 1
  fi
  printf %s "$value" >&3
  exec 3>&-
  cat
}
expression_once() {
  local pid input output status=0 reply=0
  local -a statuses
  if (( BASH_VERSINFO[0] >= 5 )); then
    coproc expression_compiler "$@" 2>"$work/error"
    pid=$COPROC_PID
    input=${COPROC[1]}
    output=${COPROC[0]}
    # Own both ends before Bash can reclaim the coprocess descriptors on exit.
    exec 3>&"$input" 4<&"$output"
    exec {input}>&- {output}<&-
    printf '\n' >&3
    expression_reply <&4 4<&- || reply=$?
    # Release both pipes before waiting even when the header is unsupported.
    exec 3>&- 4<&-
    wait "$pid" || status=$?
  else
    mkfifo "$work/reply" || return 0
    if "$@" <"$work/reply" 2>"$work/error" | expression_reply 3>"$work/reply"; then
      statuses=("${PIPESTATUS[@]}")
    else
      statuses=("${PIPESTATUS[@]}")
    fi
    status=${statuses[0]}
    reply=${statuses[1]}
  fi
  if (( reply )); then exit "$reply"; fi
  if [[ -e $work/value.wasm || -e $work/preview || $status == 3 ]]; then
    if [[ -s $work/error ]]; then cat "$work/error" >&2; fi
    if [[ $status == 0 ]]; then exit 0; fi
    exit 1
  fi
}
# Handle Ctrl+C inside Readline so a deferred SIGINT cannot discard the next edit.
expression_edit() {
  local result=0
  editing=1
  stty intr undef eol '^C'
  IFS= read -er -i "$prefix" -d $'\r' -p "$prompt" line 2>&1 || result=$?
  prefix=
  stty "$settings"
  editing=
  if [[ -n $interrupted || $line == *$'\003' ]]; then return 130; fi
  return "$result"
}

# Queue the cancellation after the expression so the watchdog can interrupt that value.
expression_cancel_value() {
  if [[ -z $type && -n $submitted && $interrupted == pending ]]; then
    interrupted=sent
    printf ':cancel\n' >&3
  fi
}

expression_interrupt() {
  if [[ -z $interrupted ]]; then
    interrupted=pending
    expression_cancel_value
  fi
  printf '\n'
}

# Keep one compiler alive and let it own the multiline source and diagnostics.
expression_terminal() {
  local LC_ALL=$terminal_locale pid input output line pasted= reply prompt='dx> ' interrupted= status=0
  local greeting=DXTYPE1
  if [[ -z $type ]]; then greeting=DXVALUE1; fi
  coproc expression_compiler "$@" 2>"$work/error"
  pid=$COPROC_PID
  input=${COPROC[1]}
  output=${COPROC[0]}
  exec 3>&"$input" 4<&"$output"
  exec {input}>&- {output}<&-
  printf '\n' >&3
  if ! IFS= read -r reply <&4 || [[ $reply != "$greeting" ]]; then
    exec 3>&- 4<&-
    wait "$pid" || :
    return 0
  fi
  local settings editing= key prefix= submitted=
  settings=$(stty -g)
  trap 'if [[ -n ${editing:-} ]]; then stty "$settings" || :; fi; cleanup_directories' EXIT
  # Keep interrupts visible across the return from Readline and submission of the line.
  trap expression_interrupt INT
  # Append a quoted interrupt character at the end of the edit and accept it.
  set -o emacs
  bind '"\C-c":"\C-e\C-v\C-c\C-m"'
  while :; do
    submitted=
    if [[ -z $pasted ]]; then
      status=0
      expression_edit || status=$?
      case $status in
        0) if [[ -n $line ]]; then history -s "$line"; fi ;;
        130) interrupted=; line=:cancel ;;
        *) status=0; break ;;
      esac
      # A bracketed paste can deliver several physical lines in one edit.
      pasted=${line//$'\r\n'/$'\n'}
      pasted=${pasted//$'\r'/$'\n'}$'\n'
    fi
    line=${pasted%%$'\n'*}
    pasted=${pasted#*$'\n'}
    printf '%s\n' "$line" >&3 || { status=1; break; }
    submitted=1
    expression_cancel_value
    # Ctrl+C just after Enter may already be queued as a complete terminal record.
    # Preserve complete lines typed ahead while terminal settings were changing.
    while [[ -z $interrupted ]] && read -t 0 && IFS= read -r -n 1 -t 0.1 key; do
      if [[ $key == $'\003' ]]; then expression_interrupt; break; fi
      if [[ -z $key || $key == $'\r' ]]; then
        pasted+=$prefix$'\n'
        prefix=
      else
        prefix+=$key
      fi
    done
    # Drain an in-flight reply before clearing the compiler's pending source.
    while :; do
      status=0
      IFS= read -r -d '' reply <&4 || status=$?
      if ((status == 130)); then continue; fi
      if ((status)); then break 2; fi
      [[ -n $interrupted ]] || break
      interrupted=
      prefix=
      pasted=
      if [[ -n $type ]]; then printf ':cancel\n' >&3 || { status=1; break 2; }; fi
    done
    prompt='dx> '
    case $reply in
      '?') prompt='... ' ;;
      +*) printf '%s\n' "${reply:1}" ;;
      -*) printf '%s\n' "${reply:1}" >&2 ;;
      '') ;;
      *) echo 'Invalid terminal evaluation reply' >&2; status=1; break ;;
    esac
  done
  trap - INT
  exec 3>&- 4<&-
  wait "$pid" || status=$?
  cat "$work/error" >&2
  if ((status == 3)); then status=1; fi
  exit "$status"
}

expression_usage() {
  local help=synopsis status=2
  if [[ ${1-} == -h || ${1-} == --help ]]; then
    help=direct
    if [[ $# == 1 ]]; then status=0; fi
  fi
  source "$repo/tools/command-help.sh" "$help" eval >&2
  exit "$status"
}

expression_query() {
  local terminal_locale=${LC_ALL-}
  local compiler type= deadline= status=0 work native= LC_ALL=C
  local -a imports=() grant=() standard=()
  if [[ ${1-} == --compiler ]]; then
    if [[ -z ${2-} ]]; then echo '--compiler requires FILE.wasm' >&2; exit 1; fi
    if [[ ! -f $2 || ! -r $2 ]]; then
      printf 'Cannot read compiler: %s\n' "$2" >&2
      exit 1
    fi
    case $2 in /*) compiler=$2 ;; *) compiler=$PWD/${2#./} ;; esac
    shift 2
  elif [[ -z $local_seed || $OSTYPE != linux* ]]; then return 0
  fi
  while (( $# )); do
    case $1 in
      --type) [[ -z $type$deadline ]] || expression_usage "$@"; type=1 ;;
      --timeout)
        [[ -z $type$deadline ]] || expression_usage "$@"
        if [[ ! ${2-} =~ ^[1-9][0-9]{0,9}$ ]] || (( $2 > 2147483647 )); then
          echo '--timeout expects an integer from 1 to 2147483647 milliseconds' >&2
          exit 2
        fi
        deadline=$2
        shift ;;
      --import)
        if [[ ! ${2-} =~ ^std/[a-z][a-z0-9-]*$ ]]; then
          echo '--import expects a standard library namespace such as std/path' >&2
          exit 2
        fi
        imports+=("$2")
        shift ;;
      *) break ;;
    esac
    shift
  done
  if (( $# > 1 )) || [[ ${1-} == -h || ( ${1-} == --* && $1 != --stdio ) ]]; then
    expression_usage "$@"
  fi
  local lines= terminal=
  if [[ $# == 0 && $OSTYPE == linux* && $HOSTTYPE == x86_64 && ! -d /dev/stdin ]]; then
    lines=1
    if [[ -t 0 && -t 1 ]]; then
      [[ ${BASH_VERSINFO[0]} -ge 5 ]] && type -P stty >/dev/null || return 0
      terminal=1
      set -- --terminal
    else
      set -- --lines
    fi
  fi
  [[ $# == 1 && ( $1 != --stdio || ! -d /dev/stdin ) ]] || return 0
  local -a runtime=()
  if [[ -z $type ]]; then
    [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]] || return 0
    if [[ -x $repo/lib/test-host && -f $repo/lib/test-host && ! -L $repo/lib/test-host ]]; then native=1; fi
    if [[ -n $lines || $1 == --stdio ]]; then
      [[ -n $native && ! -L $repo/lib/dx.wasm ]] || return 0
      [[ ! -f $repo/tools/bootstrap.sh || -f $repo/lib/test-host.inputs ]] || return 0
      if [[ -n $terminal ]]; then
        runtime=("$repo/lib/test-host" --eval-stream --terminal ${deadline:+--timeout "$deadline"})
      else
        runtime=("$repo/lib/test-host" --eval-stream ${lines:+--lines} ${deadline:+--timeout "$deadline"})
      fi
    else
      commands_available head od || return 0
      if (( BASH_VERSINFO[0] < 5 )); then type -P mkfifo >/dev/null || return 0; fi
    fi
  fi
  if (( ${#imports[@]} )); then
    # Linked entry points can resolve the bundled library from another installation.
    [[ $repo != *::* && ! -L $repo/tools/eval.mjs && ! -L $repo/tools/standalone-session.mjs &&
       ! -L $repo/tools/standalone.mjs ]] &&
      (cd -P -- "$repo/tools" && [[ $PWD == "$repo/tools" ]]) 2>/dev/null || return 0
    grant=(--dir "$repo/std::std")
    standard=(--std)
  fi
  type -P wasmtime >/dev/null || return 0
  local -a eval_engine=("${wasm_runner[@]}" -O gc-heap-initial-size=33554432)
  local -a verify=(--check-eval)
  if [[ -z $terminal && $compiler_choice == explicit && ( -n $lines || $1 == --stdio ) ]]; then
    [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]] || return 0
    # A checkout seed may predate the protocol, while the packaged command matches the launcher.
    local bundled=$repo/lib/dx.wasm
    if [[ -f $repo/tools/bootstrap.sh ]] && (( ${#runtime[@]} )); then
      verify+=("$compiler")
    elif [[ -f $repo/tools/bootstrap.sh || ! -f $bundled || -L $bundled ]] ||
       { [[ ! $compiler -ef $bundled ]] && ! cmp -s -- "$compiler" "$bundled" 2>/dev/null; }; then
      # Probe with a private blank line so an older compiler leaves the caller's input untouched.
      local reply
      reply=$("${eval_engine[@]}" "$compiler" eval-once -- --lines <<<'' 2>/dev/null) || return 0
      [[ $reply == skip ]] || return 0
    fi
  fi
  if [[ -n $terminal || -f $repo/tools/bootstrap.sh ]] || (( ! ${#runtime[@]} )); then
    [[ ${TMPDIR:-/tmp} == /* ]] && commands_available mktemp rm cat || return 0
    work=$(mktemp -d 2>/dev/null) || return 0
    dx_eval_verifier=
    cleanup_on_exit "$work"
    trap 'if [[ -n $dx_eval_verifier ]]; then wait "$dx_eval_verifier" || :; fi; cleanup_directories' EXIT
    if [[ -f $repo/tools/bootstrap.sh ]] && (( ${#runtime[@]} )); then
      # The native host and the checkout compiler have independent inputs.
      "$repo/tools/test-host.sh" "${verify[@]}" </dev/null 2>/dev/null &
      dx_eval_verifier=$!
    fi
    if [[ -n $local_seed ]]; then checkout_for_query </dev/null; fi
    if [[ -n $dx_eval_verifier ]]; then
      if ! wait "$dx_eval_verifier"; then
        rm -rf -- "$work"
        trap - EXIT
        return 0
      fi
      dx_eval_verifier=
    fi
  fi
  local query=eval-type
  if [[ -z $type ]]; then
    query=eval-once
    local name path helpers= list=$repo/tools/eval-helpers.txt
    # Timed displays need a host that can interrupt just the imported value call.
    if [[ -n $deadline && ${#runtime[@]} == 0 ]] && { [[ ! -x $repo/lib/test-host || -L $repo/lib/test-host ]] ||
       { [[ -f $repo/tools/bootstrap.sh ]] && ! "$repo/tools/test-host.sh" --check-eval </dev/null 2>/dev/null; }; }; then
      list=
    fi
    if [[ -n $native ]]; then helpers=@native; fi
    if [[ -f $list && ! -L $list && -r $list ]]; then
      while IFS= read -r name; do
        [[ $name =~ ^[a-z][a-z0-9-]*$ ]] || continue
        path=$repo/lib/eval-$name.wasm
        if [[ -f $path && ! -L $path && -r $path ]]; then
          if (( ${#runtime[@]} )); then runtime+=(--helper "$name" "$path")
          else helpers+=${helpers:+" "}$name
          fi
        fi
      done <"$list"
    fi
    if (( ${#runtime[@]} )); then
      grant+=(--env DX_EVAL_HELPERS)
      if [[ -z $lines ]]; then set -- --stream; fi
    elif [[ -n $helpers ]]; then
      grant+=(--env "DX_EVAL_HELPERS=$helpers")
    fi
  fi
  local -a run=("${eval_engine[@]}" ${grant[@]+"${grant[@]}"} "$compiler" \
    ${standard[@]+"${standard[@]}"} "$query" -- "$1" ${imports[@]+"${imports[@]}"})
  if [[ -n $terminal ]]; then
    expression_terminal ${runtime[@]+"${runtime[@]}"} "${run[@]}"
    rm -rf -- "$work"
    trap - EXIT
    return 0
  fi
  if (( ${#runtime[@]} )); then
    # Never retry an input stream once the native host can have consumed a request.
    "${runtime[@]}" "${run[@]}" || status=$?
    exit "$status"
  fi
  if [[ -z $type ]]; then
    expression_once "${run[@]}"
    rm -rf -- "$work"
    trap - EXIT
    return 0
  fi
  if [[ -n $lines || $1 == --stdio ]]; then
    "${run[@]}" || status=$?
    if [[ $status == 3 ]]; then status=1; fi
    exit "$status"
  fi
  "${run[@]}" </dev/null 2>"$work/error" || status=$?
  if [[ $status == 0 ]]; then exit 0; fi
  if [[ $status == 3 ]]; then cat "$work/error" >&2; exit 1; fi
  # An older selected compiler may only support the session protocol.
  rm -rf -- "$work"
  trap - EXIT
}
