# The launcher loads these helpers on demand.
# Pass the root verbatim and exclude ambiguous preopens and links at the root.
stream_directory() {
  local path=$1
  # A trailing slash makes the final symlink appear to be a directory.
  while [[ $path == */ && $path != / ]]; do path=${path%/}; done
  [[ $1 != - && $1 != *::* && -d $1 && ! -L $path && -r $1 && -x $1 ]]
}
# Keep each file separate until its exact byte count and EOF have been verified.
capture_stream_file() {
  local path=$1 size=$2 i=$3 status=0 LC_ALL=C source
  [[ -f $path && ! -L $path ]] || return 1
  { exec 3< "$path"; } 2>/dev/null || return 1
  IFS= read -r -d '' -n "$((size + 1))" source <&3 2>/dev/null || status=$?
  exec 3<&-
  [[ $status == 1 && ${#source} == "$size" ]] || return 1
  sources[i]=$source
}
# Bound each captured file and the whole stream without granting their directories.
read_stream_inputs() {
  local limit=$1 maximum=$2 roles=$3 path size total=0 i=0 LC_ALL=C
  shift 3
  local -a lengths
  [[ $OSTYPE == linux* ]] && source_lengths "$@" || return 1
  for i in "${!lengths[@]}"; do
    [[ ${roles:i:1} != d ]] || continue
    size=${lengths[i]}
    [[ $size =~ ^(0|[1-9][0-9]{0,5})$ && $size -le $maximum ]] || return 1
    total=$((total + size))
  done
  (( total <= limit )) || return 1
  total=0
  i=0
  for path in "$@"; do
    # Directory labels reserve their argument position without taking any stream bytes.
    if [[ ${roles:i:1} == d ]]; then
      stream_directory "$path" || return 1
      files+=("$path" "$total")
      i=$((i + 1))
      continue
    fi
    size=${lengths[i]}
    capture_stream_file "$path" "$size" "$i" || return 1
    i=$((i + 1))
    total=$((total + size))
    files+=("$path" "$total")
  done
}
# Check one bounded group and retain the outcome of any earlier group.
check_stream_group() {
  local status=0 i
  (( count )) || return 0
  { LC_ALL=C; builtin printf '%s' "${sources[@]}"; } |
    "${plain_compiler[@]}" "$run_module" checks "${files[@]}" || status=$?
  case $status in
    0) ;;
    1) result=1 ;;
    4)
      # The formatter rejected the frame before reporting any file in this group.
      for i in "${!sources[@]}"; do
        status=0
        builtin printf '%s' "${sources[i]}" |
          "${plain_compiler[@]}" "$run_module" check "${files[2*i]}" || status=$?
        case $status in 0) ;; 1) result=1 ;; *) exit "$status" ;; esac
      done ;;
    *) exit "$status" ;;
  esac
  count=0
  total=0
  files=()
  sources=()
}
stream_regular_files() {
  local path
  for path in "$@"; do
    [[ $path != - && -f $path && ! -L $path && -r $path ]] || return 1
  done
}
# The native host opens only the listed files and sends their byte counts with the data.
# Status 4 requests a retry before the reader has published any output.
frame_sources() {
  builtin printf '%s\0' "$@" | "$repo/lib/build-host" --sources |
    "${plain_compiler[@]}" "$run_module" ${options[@]+"${options[@]}"} frames "$@"
}
# Stage only the later group so output and diagnostics stay in argument order.
query_pair() {
  local first=$1 pid first_status=0 last_status=0 parallel=
  shift
  (result=1; query_group "${@:first+1}"; exit "$result") >"$work/matches" 2>"$work/diagnostic" &
  pid=$!
  (result=1; query_group "${@:1:first}"; exit "$result") || first_status=$?
  wait "$pid" || last_status=$?
  if (( first_status > 1 )); then exit "$first_status"; fi
  cat "$work/matches"
  cat "$work/diagnostic" >&2
  rm -- "$work/matches" "$work/diagnostic"
  if (( last_status > 1 )); then exit "$last_status"; fi
  if (( first_status == 0 || last_status == 0 )); then result=0; fi
}
# Split only a rejected group and finish both halves even after an early match.
query_group() {
  local status=0 half
  if (( $# == 1 )); then
    if [[ $1 == - ]]; then
      "${plain_compiler[@]}" "$run_module" "${options[@]}" - || status=$?
    elif [[ -f $1 ]] && { exec 3< "$1"; } 2>/dev/null; then
      "${plain_compiler[@]}" "$run_module" "${options[@]}" "$1" <&3 3<&- || status=$?
      exec 3<&-
    else
      echo "Cannot open $mode path: $1" >&2
      exit 2
    fi
  else
    frame_sources "$@" || status=$?
    if [[ $status == 4 ]]; then
      half=$(($# / 2))
      if [[ -n ${parallel-} ]] && { [[ -n $work ]] || stream_work; }; then
        query_pair "$half" "$@"
      else
        query_group "${@:1:half}"
        query_group "${@:half+1}"
      fi
      return
    fi
  fi
  case $status in 0) result=0 ;; 1) ;; *) exit "$status" ;; esac
}
# Build a selected formatter before consuming stdin or opening any file for writing.
prepare_formatter() {
  local selected=$1 entry=${2-preview}.dx
  if [[ -z $selected ]] && prepare_stream_tool preview --cached; then return 0; fi
  [[ -n $work ]] || stream_work || return 1
  run_module=$work/format.wasm
  "${plain_compiler[@]}" --dir "$repo/tools::." --dir "$repo/std::std" "${selected:-$repo/lib/dx.wasm}" \
    --std-preopen --entry "$entry" build </dev/null > "$run_module"
}
# Build the repair entry independently so a broken preview command can repair itself.
repair_input() {
  local work= run_module
  prepare_formatter "$1" repair || exit 1
  if [[ $3 == - ]]; then
    "${plain_compiler[@]}" "$run_module" "$2" '<stdin>' || exit $?
  elif [[ -f $3 ]]; then
    "${plain_compiler[@]}" "$run_module" "$2" "$3" < "$3" || exit $?
  else
    echo "Cannot open repair path: $3" >&2
    exit 1
  fi
  exit 0
}
# Use a directory grant only for an explicitly requested tree.
# Keep named files on stdin so siblings outside the requested tree stay private.
format_inputs() {
  local selected=$1 operation=$2 work= run_module path status result=0
  local -a grants=() labels=()
  shift 2
  if [[ $operation == format-trees && $1 != - ]]; then
    for path in "$@"; do
      grants+=("--dir=$path::${#grants[@]}")
      stream_directory "$path" || { echo "Expected a directory for recursive formatting: $path" >&2; exit 1; }
    done
  fi
  prepare_formatter "$selected" || exit 1
  if [[ $1 == - ]]; then
    local action=fmt
    if [[ $operation == check-trees ]]; then action=check; fi
    "${plain_compiler[@]}" "$run_module" "$action" '<stdin>' || exit $?
    exit 0
  fi
  if [[ $operation == format-trees ]]; then
    "${plain_compiler[@]}" "${grants[@]}" "$run_module" format-trees "$@" </dev/null || exit $?
    exit 0
  fi
  if stream_regular_files "$@"; then stream_checks "$@"; fi
  while (( $# )); do
    status=0
    if stream_directory "$1"; then
      grants=()
      labels=()
      while (( $# )) && stream_directory "$1"; do
        grants+=("--dir=$1::${#grants[@]}")
        labels+=("$1")
        shift
      done
      "${plain_compiler[@]}" "${grants[@]}" "$run_module" check-trees "${labels[@]}" </dev/null || status=$?
    else
      path=$1
      shift
      if [[ -f $path ]]; then
        "${plain_compiler[@]}" "$run_module" check "$path" < "$path" || status=$?
      elif [[ ! -e $path ]]; then
        echo "$path: cannot open file (ENOENT)" >&2
        status=1
      else
        echo "Cannot open formatting path: $path" >&2
        status=1
      fi
    fi
    case $status in 0) ;; 1) result=1 ;; *) exit "$status" ;; esac
  done
  exit "$result"
}
# Reuse the verified formatter across groups without granting any source directories.
stream_checks() {
  local path size status i=0 count=0 total=0 result=0
  local maximum=524288
  local -a lengths=() files=() sources=() options=()
  if (( $# > 16 )) && native_build_host; then
    status=0
    frame_sources "$@" || status=$?
    if [[ $status != 4 ]]; then exit "$status"; fi
  fi
  # A missing host or a frame over the byte limit can still use bounded groups.
  if (( $# >= 4 )); then
    # Bash 3.2 reads large sources more slowly than a separate formatter process.
    if [[ $OSTYPE == darwin* ]]; then maximum=8192; fi
    source_lengths "$@" || lengths=()
  fi
  while (( $# )); do
    path=$1
    size=${lengths[i]-}
    if [[ $size =~ ^(0|[1-9][0-9]{0,5})$ && $size -le $maximum ]]; then
      if (( count == 64 || total + size > 524288 )); then check_stream_group; fi
      if capture_stream_file "$path" "$size" "$count"; then
        count=$((count + 1))
        total=$((total + size))
        files+=("$path" "$total")
        shift
        i=$((i + 1))
        continue
      fi
    fi
    # Flush earlier diagnostics before checking an oversized or binary input on its own.
    check_stream_group
    status=0
    if [[ -f $path && ! -L $path ]] && { exec 3< "$path"; } 2>/dev/null; then
      "${plain_compiler[@]}" "$run_module" check "$path" <&3 3<&- || status=$?
      exec 3<&-
    else
      echo "Cannot open formatting path: $path" >&2
      status=1
    fi
    shift
    i=$((i + 1))
    case $status in 0) ;; 1) result=1 ;; *) exit "$status" ;; esac
  done
  check_stream_group
  exit "$result"
}
# Verify a command against the requested compiler or build it privately before reading stdin.
prepare_query_command() {
  local tool=$1 selected=$2 failure=${3:-2}
  if prepare_stream_tool "$tool" --cached "$selected"; then return 0; fi
  private_query_command "$tool" "$selected" "$failure"
}
private_query_command() {
  local tool=$1 selected=$2 failure=$3
  [[ -n $work ]] || stream_work || exit "$failure"
  if [[ -z $selected ]]; then
    # A missing proof still permits a fresh private build from the current sources.
    selected=$work/lookup.wasm
    private_query_compiler "$selected" "$failure"
    if [[ $OSTYPE == darwin* && -f $repo/tools/bootstrap.sh ]]; then
      private_checkout_tool "$selected" "$tool" tools --query || exit "$failure"
      return
    fi
  fi
  run_module=$work/query.wasm
  "${plain_compiler[@]}" --dir "$repo/tools::." --dir "$repo/std::std" "$selected" \
    --std-preopen --entry "$tool.dx" build </dev/null > "$run_module" || exit "$failure"
}
# Build before consuming stdin and keep a failed assembly away from the binary reader.
recover_source() {
  local selected= work= run_module binary wat= cast=-- json_names= encoded=
  if [[ ${1-} == --compiler ]]; then
    [[ -n ${2-} ]] || { echo '--compiler requires FILE.wasm' >&2; exit 2; }
    selected=$2
    shift 2
  fi
  if [[ $# == 1 && ( $1 == --help || $1 == -h ) ]]; then
    command_help direct recover
    exit
  fi
  while (( $# )); do
    case $1 in
      --wat) [[ -z $wat ]] || break; wat=1 ;;
      --exports-json)
        [[ -z $json_names && $# -ge 2 ]] || break
        json_names=1 encoded=$2
        shift ;;
      --custom-descriptors) [[ $cast == -- ]] || break; cast=$1 ;;
      *) break ;;
    esac
    shift
  done
  binary=${1-}
  if [[ -z $binary || ( $binary == -* && $binary != - ) || ( -n $json_names && $# != 1 ) ]]; then
    command_help synopsis recover >&2
    exit 2
  fi
  shift
  stream_arguments "$encoded" "$@" || { echo 'Expected UTF-8 export names.' >&2; exit 2; }
  if [[ -n $selected && ( ! -f $selected || ! -r $selected ) ]]; then
    echo "Cannot open compiler: $selected" >&2
    exit 1
  fi
  if [[ -n $wat || $binary == *.wat ]]; then
    wat=1
    type -P wasm-tools >/dev/null || { echo 'Recovering WAT requires wasm-tools on PATH.' >&2; exit 1; }
  fi
  if [[ $binary == - ]]; then
    [[ ! -d /dev/stdin ]] || { echo 'Cannot read Wasm input' >&2; exit 1; }
  elif [[ ! -f $binary || ! -r $binary ]]; then
    echo "Cannot open recovery input: $binary" >&2
    exit 1
  fi
  prepare_query_command recover "$selected" 1
  if [[ -n $wat ]]; then
    [[ -n $work ]] || stream_work || exit 1
    if [[ $binary != - ]]; then exec </dev/null; fi
    if ! wasm-tools parse -- "$binary" >"$work/data" 2>"$work/error"; then
      print_diagnostic "Could not assemble $binary" <"$work/error" >&2
      exit 1
    fi
    exec < "$work/data"
  elif [[ $binary != - ]]; then
    exec < "$binary"
  fi
  # Put the mode first for positional exports so option-like names stay names.
  if [[ -n $json_names ]]; then set -- --exports-json "$encoded" "$cast"
  else set -- "$cast" "$@"
  fi
  "${plain_compiler[@]}" "$run_module" "$@" || exit 1
  exit 0
}
# Preserve the original stdin across named files and stop at the first unreadable input.
query_inputs() {
  local work= run_module
  prepare_query_command "$1" "$2"
  read_query_inputs "$1" "${@:3}"
}
read_query_inputs() {
  local tool=$1 path status result=1 kinds= parallel=1 kind=directory
  local -a options=("$2" "$3") files=() sources=() labels=() grants=()
  shift 3
  stream_arguments "$@" || { echo "Expected UTF-8 $tool paths." >&2; exit 2; }
  # Wasmtime requires UTF-8 arguments, so decode malformed term bytes on a separate stream.
  if ! stream_arguments "${options[1]}"; then
    [[ $tool == search ]] || { echo 'Expected a UTF-8 selector.' >&2; exit 2; }
    options[1]=$(builtin printf '%s' "${options[1]}" | "${plain_compiler[@]}" "$run_module" decode-term) || exit 2
  fi
  if (( $# == 0 )); then
    set -- .
    if [[ ! -L .claude ]] && stream_directory .claude/skills; then kind=skills; fi
  fi
  if (( $# > 5 )) && native_build_host && stream_regular_files "$@"; then
    query_group "$@"
    exit "$result"
  fi
  if (( $# >= 2 && $# <= 64 )); then
    for path in "$@"; do
      if stream_directory "$path"; then
        grants+=("--dir=$path::${#grants[@]}")
        kinds+=d
      elif [[ $path != - && -f $path && ! -L $path && -r $path ]]; then kinds+=f
      else kinds=; break
      fi
    done
    if [[ $kinds == *f* && ( $tool == select || $kinds == *d* || $# -ge 4 ) ]] &&
       read_stream_inputs 524288 524288 "$kinds" "$@"; then
      status=0
      { LC_ALL=C; builtin printf '%s' "${sources[@]}"; } |
        "${plain_compiler[@]}" ${grants[@]+"${grants[@]}"} "$run_module" "${options[@]}" "$kinds" "${files[@]}" || status=$?
      if [[ $status != 4 ]]; then exit "$status"; fi
    fi
  fi
  while (( $# )); do
    if stream_directory "$1"; then
      grants=()
      labels=()
      while (( $# )) && stream_directory "$1"; do
        grants+=("--dir=$1::${#grants[@]}")
        labels+=("$1")
        shift
      done
      status=0
      "${plain_compiler[@]}" "${grants[@]}" "$run_module" "${options[@]}" "$kind" "${labels[@]}" </dev/null || status=$?
      case $status in 0) result=0 ;; 1) ;; *) exit 2 ;; esac
    else
      query_group "$1"
      shift
    fi
  done
  exit "$result"
}
# Relay one request at a time so a pipelined query cannot be mistaken for a snapshot reply.
# A bare CR terminates immediately even when the optional LF arrives later.
selector_input() {
  local LC_ALL=C line char chunk pending= cr= index path operation copy move
  # Bash 3.2 can exit when `command cp` fails inside an `if` condition.
  # Resolve both executables once so a failed snapshot affects only its request.
  copy=$(type -P cp) || copy=
  move=$(type -P mv) || move=
  while IFS= read -r line; do
    case $line in
      query)
        pending= chunk=
        while IFS= read -r -d '' -n 1 char <&5; do
          if [[ -n $cr ]]; then cr=; if [[ $char == $'\n' ]]; then continue; fi; fi
          case $char in
            $'\r'|$'\n') if [[ $char == $'\r' ]]; then cr=1; fi; break ;;
            '') builtin printf '%s\0' "$chunk" >&3; chunk= ;;
            *)
              chunk+=$char
              if (( ${#chunk} == 4096 )); then builtin printf '%s' "$chunk" >&3; chunk=; fi ;;
          esac
          pending=1
        done
        [[ -n $char || -n $pending ]] || return 0
        builtin printf '%s\n' "$chunk" >&3 ;;
      'stat '*|'read '*)
        operation=${line%% *}
        index=${line#* }
        [[ $index =~ ^(0|[1-9][0-9]{0,8})$ ]] && (( index < $# )) && [[ ${kinds:index:1} == f ]] || return 2
        path="${@:index+1:1}"
        if [[ -f $path && ! -L $path ]] && {
          [[ $operation == stat ]] ||
          { [[ -n $copy && -n $move ]] && "$copy" -P -- "$path" "$work/copy" &&
            [[ ! -L $work/copy && -f $work/copy ]] &&
            "$move" -f -- "$work/copy" "$work/snapshot/source"; } 2>/dev/null
        }; then
          builtin printf 'ok\n' >&3
        else
          rm -f -- "$work/copy" || return 2
          builtin printf 'missing\n' >&3
        fi ;;
      *) builtin printf '%s\n' "$line" >&2 ;;
    esac
  done
}
# The selector sees only a private copy of one named file and any explicit directory grants.
staged_selector_session() {
  [[ -n $work ]] || stream_work || exit 2
  [[ $work != *::* ]] || { echo 'Ambiguous selector snapshot directory.' >&2; exit 2; }
  mkdir "$work/snapshot" && mkfifo "$work/replies" || exit 2
  set -o pipefail
  {
    "${wasm_runner[@]}" "--dir=$work/snapshot::files" \
      ${grants[@]+"${grants[@]}"} "$run_module" staged-session "$kinds" "$@" <"$work/replies" 2>&1 >&4 |
      selector_input "$@" 3>"$work/replies"
  } 4>&1 5<&0 || status=$?
  exit "$status"
}
# Keep stdin for requests and grant only the directories the caller chose.
query_session() {
  local tool=$mode compiler=$1 flags=$2 path work= run_module status=0 kinds= named=
  local -a roots grants=()
  shift 2
  if [[ $tool == select && ${2-} != -- ]]; then
    named=1
    if (( $# == 0 )); then
      select_plan
      exit 2
    fi
  fi
  if [[ $# == 0 ]]; then roots=(.)
  elif [[ ${2-} == -- ]]; then roots=("$1")
  else roots=("$@")
  fi
  stream_arguments "$@" || { echo "Expected UTF-8 $tool arguments." >&2; exit 2; }
  for path in "${roots[@]}"; do
    if [[ -n $named && ( $path == - || $path == --* ) ]]; then
      select_plan
      exit 2
    elif stream_directory "$path"; then
      kinds+=d
      grants+=("--dir=$path::${#grants[@]}")
    elif [[ -n $named ]]; then
      kinds+=f
    else
      echo "Expected a readable directory for --stdio: $path" >&2
      echo 'Use --stdio DIR -- PATH ... to select files within it.' >&2
      exit 2
    fi
  done
  prepare_query_command "$tool" "$compiler"
  # A repository-wide scan can retain parsed forms across many requests.
  if [[ $tool == select ]]; then
    wasm_runner+=(-O gc-heap-initial-size=536870912)
    if [[ $kinds == *f* ]]; then staged_selector_session "$@"; fi
  fi
  if [[ -z $work ]]; then wasm_runner=(exec "${wasm_runner[@]}"); fi
  "${wasm_runner[@]}" "${grants[@]}" "$run_module" session "$flags" "$@" || status=$?
  exit "$status"
}

# Retry a short copy from the complete revision through the original descriptor.
copy_revision() {
  { cat < "$1" >| "$2"; } 2>/dev/null && return 0
  # Bash 3.2 can reuse the failed command's cached path even with command -p.
  hash -r 2>/dev/null || :
  command -p cat < "$1" >| "$2"
}
# Opening a file for writing empties it, so put the source back if the revision does not fit.
publish_revision() {
  copy_revision "$1" "$3" && return 0
  if copy_revision "$2" "$3"; then echo "Cannot write $4, restored its source" >&2
  else echo "Cannot write $4 or restore its source" >&2
  fi
  return 1
}
# Keep binary and oversized batches in private files when in-memory staging is unavailable.
stage_format_files() {
  local selected=$1 work= run_module path report size status i=0 failed=0
  shift
  stream_work || exit 1
  prepare_formatter "$selected" || exit 1
  for path in "$@"; do
    i=$((i + 1))
    if [[ ! -e $path ]]; then
      echo "$path: cannot open file (ENOENT)" >&2
      failed=1
      continue
    fi
    if [[ ! -f $path ]] || ! cat < "$path" > "$work/$i.src"; then
      echo "Cannot open formatting path: $path" >&2
      failed=1
      continue
    fi
    status=0
    report=$("${plain_compiler[@]}" "$run_module" stage "$path" 2>&1 < "$work/$i.src" > "$work/$i.out") || status=$?
    if [[ $status == 3 && -n $report ]]; then
      printf '%s\n' "$report" >&2
      failed=1
    elif [[ $status == 0 && $report == unchanged && ! -s $work/$i.out ]]; then
      rm -- "$work/$i.out" || exit 1
    else
      size=$(wc -c < "$work/$i.out") || exit 1
      if [[ $status != 0 || $report != "formatted ${size//[[:space:]]/}" ]]; then
        echo "$path: invalid formatter response" >&2
        exit 1
      fi
    fi
  done
  (( failed == 0 )) || exit 1
  i=0
  for path in "$@"; do
    i=$((i + 1))
    if [[ ! -f $path ]] || ! cmp -s "$work/$i.src" - < "$path"; then
      echo 'File changed during edit' >&2
      exit 1
    fi
    if [[ -f $work/$i.out && ! -w $path ]]; then echo "Cannot write $path" >&2; exit 1; fi
  done
  i=0
  for path in "$@"; do
    i=$((i + 1))
    [[ -f $work/$i.out ]] || continue
    if [[ $OSTYPE == linux* && -d /proc/self/fd ]]; then
      exec 3< "$path" || exit 1
      if [[ ! $path -ef /proc/self/fd/3 ]]; then echo 'File changed during edit' >&2; exit 1; fi
      if cmp -s "$work/$i.src" /proc/self/fd/3; then
        publish_revision "$work/$i.out" "$work/$i.src" /proc/self/fd/3 "$path" || exit 1
      elif ! cmp -s "$work/$i.out" /proc/self/fd/3; then
        echo 'File changed during edit' >&2
        exit 1
      fi
      exec 3<&-
    else
      publish_revision "$work/$i.out" "$work/$i.src" "$path" "$path" || exit 1
    fi
  done
  exit 0
}
# Status 4 hands an unsupported batch back to file staging before publication.
format_files() (
  local selected=$1
  shift
  local path work= run_module status=0 fd i other size original extra
  local -a files=() sources=() report=() held=() edits=()
  # The content comparison must remain case-sensitive under inherited shell options.
  shopt -u nocasematch
  # Dynamic file descriptors and empty arrays under nounset require Bash 4.4 or newer.
  [[ $OSTYPE == linux* && -d /proc/self/fd ]] &&
    (( BASH_VERSINFO[0] > 4 || BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 4 )) &&
    commands_available wasmtime mktemp rm cat stat && stream_arguments "$@" || exit 4
  stream_regular_files "$@" || exit 4
  if native_build_host; then
    prepare_formatter "$selected" || exit 1
    "$repo/lib/build-host" --format "${plain_compiler[@]}" "$run_module" stage-frames "$@" || exit $?
    exit 0
  fi
  (( $# <= 16 )) && read_stream_inputs 262144 65536 "" "$@" &&
    stream_work || exit 4
  prepare_formatter "$selected" || exit 1
  { LC_ALL=C; builtin printf '%s' "${sources[@]}"; } |
    "${plain_compiler[@]}" "$run_module" stages "${files[@]}" >"$work/result" 2>"$work/report" || status=$?
  if [[ $status == 3 && -s $work/report ]]; then cat "$work/report" >&2; exit 1; fi
  [[ $status == 0 ]] && builtin mapfile report <"$work/report" &&
    (( ${#report[@]} == $# + 1 )) && [[ ${report[$#]} == $'ready\n' ]] || exit 4
  # Split the verified byte counts without dropping trailing newlines.
  local LC_ALL=C
  exec <"$work/result" || exit 4
  for i in "${!sources[@]}"; do
    if [[ ${report[i]} == $'unchanged\n' ]]; then continue; fi
    [[ ${report[i]} =~ ^formatted\ (0|[1-9][0-9]{0,6})$'\n'$ ]] || exit 4
    size=${BASH_REMATCH[1]}
    IFS= read -r -d '' -n "$size" 'edits[i]' && [[ ${#edits[i]} == "$size" ]] || exit 4
    [[ -w ${files[i*2]} ]] || exit 4
  done
  if IFS= read -r -d '' -n 1 extra; then exit 4; fi
  (( ${#edits[@]} )) || exit 0
  # Recheck all inputs and retain the original inodes through publication.
  # Leave repeated files to the host's path ordering.
  for i in "${!sources[@]}"; do
    path=${files[i*2]}
    [[ -f $path && ! -L $path ]] && { exec {fd}<"$path"; } 2>/dev/null || exit 4
    for other in "${held[@]}"; do [[ ! $path -ef /proc/self/fd/$other ]] || exit 4; done
    held[i]=$fd
    status=0
    IFS= read -r -d '' -n "$((${#sources[i]} + 1))" original <&"$fd" 2>/dev/null || status=$?
    if [[ $status != 1 || $original != "${sources[i]}" || ! $path -ef /proc/self/fd/$fd ]]; then
      echo 'File changed during edit' >&2
      exit 1
    fi
  done
  for i in "${!edits[@]}"; do
    fd=${held[i]}
    if ! { builtin printf '%s' "${edits[i]}" >"/proc/self/fd/$fd"; } 2>/dev/null; then
      builtin printf '%s' "${edits[i]}" |
        command -p cat >| "/proc/self/fd/$fd" && continue
      if builtin printf '%s' "${sources[i]}" | command -p cat >| "/proc/self/fd/$fd"; then
        echo "Cannot write ${files[i*2]}, restored its source" >&2
      else
        echo "Cannot write ${files[i*2]} or restore its source" >&2
      fi
      exit 1
    fi
  done
  exit 0
)
# Only emit selector rows after the edit succeeds, even if a consumer closes early.
finish_edit() {
  if [[ $mode == select ]]; then cat 3<&- 2>/dev/null || :; fi
  exit 0
}
# Publish a complete revision from a private directory beside the source.
replace_file() {
  local attributes permissions
  if [[ $OSTYPE == darwin* ]]; then
    attributes=$(stat -f '%d:%i:%l:%Lp' <&3) || return 0
  else
    attributes=$(stat -Lc '%d:%i:%h:%a' /proc/self/fd/3 2>/dev/null) || return 0
  fi
  [[ $attributes =~ ^[0-9]+:[0-9]+:([0-9]+):([0-7]{1,4})$ ]] || return 0
  # An editor that replaced the file can leave the open inode with no links.
  if [[ ${BASH_REMATCH[1]} == 0 ]]; then
    echo 'File changed during edit' >&2
    exit "$failure"
  fi
  if [[ ${BASH_REMATCH[1]} != 1 || -L $1 ]]; then
    echo 'Refusing to replace a link or special file' >&2
    exit "$failure"
  fi
  printf -v permissions '%o' "$((8#${BASH_REMATCH[2]} & 0777))"
  if ! chmod "$permissions" "$work/result" 2>/dev/null; then
    echo 'cannot set permissions' >&2
    exit "$failure"
  fi
  if [[ $OSTYPE == darwin* ]]; then
    if cmp -s "$work/source" "$1" && [[ ! -L $1 && $(stat -f '%d:%i:%l:%Lp' "$1") == "$attributes" ]]; then
      mv -fh "$work/result" "$1" || return 0
      finish_edit
    fi
  elif cmp -s "$work/source" /proc/self/fd/3 &&
       [[ ! -L $1 && $(stat -Lc '%d:%i:%h:%a' -- "$1" 2>/dev/null) == "$attributes" ]]; then
    mv -fT -- "$work/result" "$1" 2>/dev/null || return 0
    finish_edit
  fi
  echo 'File changed during edit' >&2
  exit "$failure"
}
# Stage a repair beside its destination and preserve the open source through replacement.
repair_file() {
  local selected=$1 path=$2 work= run_module checked= failure=1
  if [[ $path == - ]]; then echo 'Cannot write to stdin' >&2; exit 1; fi
  if [[ -L $path || ( -e $path && ! -f $path ) ]]; then
    echo 'Refusing to replace a link or special file' >&2
    exit 1
  fi
  [[ -f $path && -r $path ]] || { echo "Cannot open repair path: $path" >&2; exit 1; }
  local target=$path
  if [[ $target == -* || $target != */* ]]; then target=./$target; fi
  local adjacent=1
  if ! stream_work "${target%/*}/.dx-repair-XXXXXXXX"; then
    adjacent=0
    stream_work || { echo "Cannot stage repair: $path" >&2; exit 1; }
  fi
  prepare_formatter "$selected" repair || { echo "Cannot stage repair: $path" >&2; exit 1; }
  exec 3< "$target" || exit 1
  stage_edit "$path"
  echo "Cannot publish repair: $path" >&2
  exit 1
}
# Resolve both the edit and its tests as the filesystem handles a link followed by a parent component.
edit_path() {
  local parent=. root
  if [[ $1 == */* ]]; then parent=${1%/*}; fi
  physical_directory "${parent:-/}" || return 1
  resolved=${root%/}/${1##*/}
}
edit_layout() {
  local label resolved root
  edit_path "$1" || { echo "Cannot open $mode path: $1" >&2; exit 2; }
  label=$resolved
  if [[ -n $workspace ]]; then
    workspace_root "$workspace" || { echo "Cannot prepare $edit_label workspace: $workspace" >&2; exit 2; }
    [[ $label == "${root%/}/"* ]] || { echo 'Expected an entry inside the granted workspace' >&2; exit 2; }
    workspace=$root
  fi
  inspection_file "$workspace" "${2-}" || { echo "Cannot check $edit_label source: $label" >&2; exit 2; }
}
# Check the staged bytes in the original namespace without caching an unsaved source.
check_edit() {
  local status i query=check-source validation own_tests
  local -a args
  if [[ $1 == - ]]; then
    dir=$root
    query=check
  elif [[ $action != check-buffer ]]; then
    edit_layout "$1"
  fi
  if [[ -z $selector_compiler && -f $repo/tools/bootstrap.sh ]]; then
    # A source repair can run from the seed before any checkout compiler has been cached.
    checkout_for_query
  fi
  local -a locations=(--locations "$dir" "$repo")
  args=("${plain_compiler[@]}" --dir "$dir::." --dir "$repo/std::std")
  if [[ $mode == fix && -n ${import_proposal-} ]]; then
    [[ ${source[2]-} == --library ]] || { echo 'Expected a library source file for --candidate.' >&2; exit 2; }
    args+=(--dir "$work/proposal::proposal")
    locations+=(--proposal)
  fi
  args+=("$compiler" --std-preopen ${source[@]+"${source[@]}"})
  if [[ -n ${3-} ]]; then
    if "${args[@]}" "$query" -- --suggest-import "$3" "${locations[@]}" 3<&- < "$work/$2" 2>"$work/error"; then
      exit 0
    else status=$?
    fi
  elif [[ $mode == fix && -n ${import_proposal-} ]]; then
    # Require the same positive check as a named source buffer with a proposed manifest.
    local reply
    if reply=$("${args[@]}" check -- --buffer "$dir" "$repo" --proposal 3<&- < "$work/$2" 2>"$work/error"); then
      [[ $reply == ok ]] || exit 2
      return 0
    else status=$?
    fi
  elif "${args[@]}" "$query" -- "${locations[@]}" 3<&- < "$work/$2" >/dev/null 2>"$work/error"; then
    # Reopen the same revision for each caller and keep test reports out of previews.
    for (( i=0; i<${#consumers[@]}; i++ )); do
      validation=${validations[i]%-module}
      own_tests=0
      if [[ $validation == test && ${consumers[i]} == "$entry" ]]; then own_tests=1; fi
      args=("$repo/dx" "$validation" --compiler "$compiler")
      if [[ -n $workspace ]]; then args+=(--workspace "$workspace"); fi
      # Only the edited file inherits its own namespace by default.
      if [[ ${validations[i]} == *-module ]]; then args+=(--as-module)
      elif (( own_tests && find_library )); then args+=("$library_option")
      elif (( find_library )); then args+=(--find-library)
      fi
      if (( own_tests )); then args+=(--stdin-file "$entry")
      else args+=(--stdin-import "$entry" "${consumers[i]}")
      fi
      "${args[@]}" 3<&- < "$work/$2" >/dev/null || exit 2
    done
    return 0
  else status=$?
  fi
  if [[ $status == 3 ]]; then print_diagnostic < "$work/error" >&2; exit 2; fi
  if [[ -s $work/error ]]; then cat "$work/error" >&2
  else echo "Compiler exited with status $status" >&2
  fi
  exit 2
}
# Validate the complete revision before replacing a file or formatting its original inode.
publish_edit() {
  local bytes=$2 actual revision=result
  if [[ $bytes == unchanged && ! -s $work/result ]]; then
    revision=source
  else
    [[ $bytes == "formatted "* ]] && actual=$(wc -c < "$work/result") &&
      [[ $bytes == "formatted ${actual//[[:space:]]/}" ]] || return 0
  fi
  if [[ -n $checked ]]; then
    check_edit "$1" "$revision"
    if [[ $checked == source ]]; then cat "$work/$revision" 3<&- 2>/dev/null || exit 1; exit 0; fi
  fi
  if [[ $revision == source || $checked == preview ]]; then finish_edit; fi
  if [[ $mode == fix ]]; then
    if (( adjacent )); then replace_file "$target"; fi
    return 0
  fi
  if [[ $mode == select ]]; then
    replace_file "$target"
    echo "Cannot publish selector edit: $1" >&2
    exit 2
  fi
  if [[ ! -f $1 || -L $1 || ! $1 -ef /proc/self/fd/3 ]] || ! cmp -s "$work/source" /proc/self/fd/3; then
    echo 'File changed during edit' >&2
    exit 1
  fi
  [[ -w $1 ]] || { echo "Cannot write $1" >&2; exit 1; }
  # A short write needs the complete revision again, never a read of the partial source.
  publish_revision "$work/result" "$work/source" /proc/self/fd/3 "$1" || exit 1
  exit 0
}
stage_edit() {
  local bytes status=0 request=stage count actual
  if ! cat <&3 3<&- 2>/dev/null > "$work/source"; then
    if [[ $1 == - || ${action-} == check-buffer ]]; then echo 'Cannot read source' >&2; exit 2; fi
    echo "Cannot stage source: $1" >&2
    exit "${failure:-1}"
  fi
  if [[ $mode == fix && ${2-} == --suggest-import ]]; then
    check_edit "$1" source "$3"
  elif [[ $mode == select ]]; then
    if [[ -n $checked ]]; then request=stage-check; else request=write; fi
    "${plain_compiler[@]}" "$run_module" "$request" "$2" "$1" ${detail:+"$detail"} \
      3<&- < "$work/source" > "$work/result" 2> "$work/report" || status=$?
    if [[ $status == 5 && ! -s $work/report && ! -s $work/result ]]; then exit 1; fi
    if [[ $status == 2 && -s $work/report && ! -s $work/result ]]; then cat "$work/report" >&2; exit 2; fi
    [[ $status == 0 ]] || return 0
    # Read the two byte counts and keep the exact match rows on stdin until publication.
    {
      IFS=' ' read -r count bytes && [[ $count =~ ^[1-9][0-9]{0,17}$ ]] &&
        actual=$(wc -c < "$work/report") &&
        [[ ${actual//[[:space:]]/} == "$((count + ${#count} + ${#bytes} + 2))" ]] || return 0
      publish_edit "$1" "$bytes"
    } < "$work/report"
    return 0
  fi
  if [[ $mode == fix ]]; then
    if [[ $# == 3 ]]; then request=stage-import; else request=stage-fix; fi
  fi
  bytes=$("${plain_compiler[@]}" "$run_module" "$request" "$@" 3<&- 2>&1 < "$work/source" > "$work/result") || status=$?
  if [[ $status == 3 && -n $bytes ]]; then printf '%s\n' "$bytes" >&2; exit 1; fi
  if [[ $status == 0 ]]; then publish_edit "$1" "$bytes"; fi
  if [[ $mode == fmt ]]; then echo 'Invalid formatter response' >&2; exit 1; fi
}
format_file() {
  local work= run_module failure=1 checked=
  [[ $OSTYPE == linux* && -f $1 && ! -L $1 && -r $1 && -d /proc/self/fd ]] &&
    stream_arguments "$@" && commands_available wasmtime mktemp rm cat cmp wc || return 0
  stream_work || return 0
  prepare_formatter "" || exit 1
  if { exec 3< "$1"; } 2>/dev/null; then
    stage_edit "$@"
    exec 3<&-
  fi
  release_stream_tool
}
import_usage() {
  command_help synopsis fix >&2
  exit 1
}
# Check suggestions and explicit imports under the same source and workspace grants.
import_edit() {
  local selector_compiler=$1 work= run_module workspace= checked=source action=check
  local name= path= suggest= import_proposal= adjacent=1 find_library=0 library_option=
  local -a consumers=()
  shift
  trap 'exit 130' INT
  while [[ $# -gt 1 ]]; do
    case $1 in
      --suggest-import) [[ -z $suggest ]] || import_usage; suggest=plain; shift ;;
      --json) [[ $suggest == plain ]] || import_usage; suggest=json; shift ;;
      --candidate) [[ -z $import_proposal && -n $2 && $2 != -* ]] || import_usage; import_proposal=$2; shift 2 ;;
      --import) [[ -z $path && -n $2 && $2 != --* ]] || import_usage; path=$2; shift 2 ;;
      --as) [[ -z $name && -n $2 && $2 != --* ]] || import_usage; name=$2; shift 2 ;;
      --workspace) [[ -z $workspace && -n $2 && $2 != --* ]] || import_usage; workspace=$2; shift 2 ;;
      --find-library|--as-module) [[ -z $library_option ]] || import_usage; library_option=$1; shift ;;
      --write) [[ $checked == source ]] || import_usage; checked=write; shift ;;
      --stdin-file) [[ $# == 2 && $checked == source && $2 != - && ! -d /dev/stdin ]] || import_usage
        action=check-buffer; shift ;;
      *) import_usage ;;
    esac
  done
  [[ $# == 1 && -n $1 && $1 != --* && ( $checked != write || $1 != - ) ]] || import_usage
  if [[ -n $import_proposal ]]; then
    if [[ $checked == write ]]; then
      echo 'Use --candidate to preview the import and accept the dependency update before --write.' >&2
      exit 1
    fi
    if [[ $1 == - ]]; then
      echo 'Use --stdin-file FILE.dx to name the library source for --candidate.' >&2
      exit 1
    fi
    readable_manifest "$import_proposal" || exit 2
  fi
  if [[ -n $suggest ]]; then
    [[ -z $path && -z $name && $checked == source ]] || import_usage
  else [[ -n $path ]] || import_usage
  fi
  if [[ -n $library_option ]]; then
    [[ $1 != - ]] || import_usage
    enable_library_search "$library_option"
  fi
  if [[ -n $suggest ]]; then
    stage_file_edit "$1" --suggest-import "$suggest"
  fi
  prepare_formatter "$selector_compiler" repair || exit 1
  stage_file_edit "$1" "$path" "$name"
}
# Keep publication in the launcher so cancellation cannot leave a writer behind.
stage_file_edit() {
  local prepared=$work
  local work= failure=2 root template= target=$1 entry dir compiler=${selector_compiler:-$repo/lib/dx.wasm} heap
  local -a source=()
  local edit_label=selector
  if [[ $mode == fix ]]; then edit_label=import; fi
  if [[ $action == check-buffer ]]; then
    [[ $checked == preview || $checked == source ]] || exit 2
    stream_work || { echo "Cannot stage $edit_label edit: $1" >&2; exit 2; }
  elif [[ $1 == - ]]; then
    [[ -n $checked && $checked != write && ! -d /dev/stdin ]] || exit 2
    stdin_workspace "$workspace" || { echo "Cannot prepare $edit_label workspace: ${workspace:-stdin}" >&2; exit 2; }
  else
    [[ -f $1 && ! -L $1 && -r $1 ]] || { echo "Cannot open $mode path: $1" >&2; exit 2; }
    if [[ $checked != preview && $checked != source ]]; then
      if [[ $target == -* || $target != */* ]]; then target=./$target; fi
      template=${target%/*}/.dx-$mode-XXXXXXXX
    fi
    stream_work "$template" || { echo "Cannot stage $edit_label edit: $1" >&2; exit 2; }
  fi
  if [[ -n $prepared ]]; then cleanup_on_exit "$work" "$prepared"; fi
  if [[ $action == check-buffer ]]; then edit_layout "$1" --skip-size; fi
  if [[ $mode == fix && -n ${import_proposal-} ]]; then
    mkdir "$work/proposal" && stage_proposal "$import_proposal" "$work/proposal" || exit 2
  fi
  if [[ $action == check-buffer || $1 == - ]]; then
    stage_edit "$@" 3<&0
  else
    if ! { exec 3< "$1"; } 2>/dev/null; then echo "Cannot open $mode path: $1" >&2; exit 2; fi
    stage_edit "$@"
  fi
  if [[ $mode == fix ]]; then echo "Cannot publish repair: $1" >&2; exit 1; fi
  echo 'Invalid selector response' >&2
  exit 2
}
# Keep argument bytes in the shell and let the selector decide which operation is valid.
select_plan() {
  local work= run_module kind=other target= plan first wi view action query workspace= checked= detail=
  local selector_compiler=$selector_compiler find_library=0 library_option= requests request ai resolved root buffer=
  local -a checks=() validations=() consumers=()
  local pattern='^([1-9][0-9]{0,7}) (-1|[1-9][0-9]{0,7}) (list|json|forms|spans|source) (read|read-buffer|check|check-buffer|write|apply) (-|--find-library|--as-module)( (check|test)(-module)?:[1-9][0-9]{0,7})*$'
  # A foreground check can finish successfully after the editor interrupts only the launcher.
  trap 'exit 130' INT
  if (( $# )); then target=${!#}; fi
  if [[ $target == - ]]; then kind=stream
  elif [[ -L $target ]]; then kind=other
  elif [[ -f $target ]]; then kind=file
  elif [[ ! -e $target ]]; then kind=missing
  fi
  prepare_query_command select "$selector_compiler"
  plan=$("${plain_compiler[@]}" "$run_module" plan "$kind" "$@" </dev/null) || exit 2
  [[ $plan =~ $pattern ]] || { echo 'Invalid selector plan' >&2; exit 2; }
  IFS=' ' read -r first wi view action library_option requests <<< "$plan"
  (( first < $# && wi < first - 1 )) || exit 2
  query=${!first}
  if (( wi >= 0 )); then wi=$((wi + 1)); workspace=${!wi}; fi
  if [[ $library_option == - ]]; then library_option=
  else enable_library_search "$library_option"
  fi
  if [[ -n $requests ]]; then
    IFS=' ' read -r -a checks <<< "$requests"
    if [[ -n $workspace ]]; then
      workspace_root "$workspace" || { echo "Cannot prepare selector workspace: $workspace" >&2; exit 2; }
    fi
    # A named buffer can supply its own tests before its first save.
    if [[ $action == check-buffer && $kind == missing ]]; then
      edit_path "$target" || { echo "Cannot open select path: $target" >&2; exit 2; }
      buffer=$resolved
    fi
    for request in "${checks[@]}"; do
      ai=$((${request#*:} + 1))
      (( ai < first )) || exit 2
      edit_path "${!ai}" || { echo "Cannot resolve entry: ${!ai}" >&2; exit 2; }
      if [[ -n $workspace && $resolved != "${root%/}/"* ]]; then
        echo 'Expected an entry inside the granted workspace' >&2
        exit 2
      fi
      if [[ $resolved != "$buffer" || $request != test* ]]; then
        [[ -f $resolved && ! -L $resolved && -r $resolved ]] || { echo "Cannot read entry: $resolved" >&2; exit 2; }
      fi
      validations+=("${request%:*}")
      consumers+=("$resolved")
    done
  fi
  shift "$first"
  if [[ $action == *-buffer ]]; then
    [[ $# == 2 && $1 == --stdin-file && ! -d /dev/stdin ]] || exit 2
    shift
  fi
  case $action in
    read-buffer)
      "${plain_compiler[@]}" "$run_module" "$view" "$query" "$1"
      exit ;;
    read)
      read_query_inputs select "$view" "$query" "$@"
      return ;;
    check|check-buffer) checked=preview; if [[ $view == source ]]; then checked=source; fi ;;
    apply) checked=write ;;
  esac
  (( $# == 1 )) || exit 2
  if [[ $view == json ]]; then detail=json; fi
  if [[ -n $work && -f $work/lookup.wasm ]]; then selector_compiler=$work/lookup.wasm; fi
  stage_file_edit "$1" "$query"
}
