# The launcher loads these helpers on demand.
# Pass the root verbatim and exclude ambiguous preopens and links at the root.
stream_directory() {
  [[ $1 != - && $1 != *::* && -d $1 && ! -L $1 && -r $1 && -x $1 ]]
}
# Reserve stderr for a diagnostic or a resume position while publishing rows directly.
run_directories() {
  local count=$1 status message
  shift
  if { message=$("${plain_compiler[@]}" "$@" 2>&1 >&3 3>&-); } 3>&1; then
    return 0
  else status=$?
  fi
  if [[ $status == 3 ]]; then
    skip=0
    if [[ -n $message ]]; then
      skip=${message%% *}
      # A position without a quoted path means that no earlier argument matched.
      after=${message#"$skip"}
      after=${after# }
      [[ $skip =~ ^(0|[1-9][0-9]*)$ ]] && (( skip < count )) || exit 2
    fi
  elif [[ -n $message ]]; then printf '%s\n' "$message" >&2
  fi
  return "$status"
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
  local limit=$1 maximum=$2 roles=$3 path size sizes total=0 i=0 LC_ALL=C
  shift 3
  local -a lengths
  [[ $OSTYPE == linux* ]] && sizes=$(stat -c %s -- "$@" 2>/dev/null) &&
    builtin mapfile -t lengths 2>/dev/null <<< "$sizes" && (( ${#lengths[@]} == $# )) || return 1
  for i in "${!lengths[@]}"; do
    [[ ${roles:i:1} != d ]] || continue
    size=${lengths[i]}
    [[ $size =~ ^(0|[1-9][0-9]{0,5})$ && $size -le $maximum ]] || return 1
    if (( size > 65536 )); then large=1; fi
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
can_frame_sources() {
  [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 && -f $repo/lib/build-host && -x $repo/lib/build-host && ! -L $repo/lib/build-host ]]
}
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
    if [[ $1 == - && -z ${host[0]-} ]]; then
      "${plain_compiler[@]}" "$run_module" "${options[@]}" - || status=$?
    elif [[ -f $1 && ( ! -L $1 || -z ${host[0]-} ) ]] && { exec 3< "$1"; } 2>/dev/null; then
      "${plain_compiler[@]}" "$run_module" "${options[@]}" "$1" <&3 3<&- || status=$?
      exec 3<&-
    elif [[ -n ${host[0]-} ]]; then
      node "${host[@]}" "$1" || status=$?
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
# Reject a directory link even when a trailing slash makes the shell follow it.
format_directory() {
  local path=$1
  while [[ $path == */ && $path != / ]]; do path=${path%/}; done
  stream_directory "$path"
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
      format_directory "$path" || { echo "Expected a directory for recursive formatting: $path" >&2; exit 1; }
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
    if format_directory "$1"; then
      grants=()
      labels=()
      while (( $# )) && format_directory "$1"; do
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
  local path sizes size status i=0 count=0 total=0 result=0
  local maximum=524288
  local -a lengths=() files=() sources=() options=()
  if (( $# > 16 )) && can_frame_sources; then
    status=0
    frame_sources "$@" || status=$?
    if [[ $status != 4 ]]; then exit "$status"; fi
  fi
  # A missing host or a frame over the byte limit can still use bounded groups.
  if [[ $OSTYPE == linux* && $# -ge 4 ]]; then
    sizes=$(stat -c %s -- "$@" 2>/dev/null) &&
      builtin mapfile -t lengths 2>/dev/null <<< "$sizes" && (( ${#lengths[@]} == $# )) || lengths=()
  elif [[ $OSTYPE == darwin* && $# -ge 4 ]]; then
    # Bash 3.2 reads large sources more slowly than a separate formatter process.
    maximum=8192
    # Apple's Bash lacks mapfile and BSD stat uses a different size format.
    if sizes=$(stat -f %z -- "$@" 2>/dev/null); then
      while IFS= read -r size; do lengths+=("$size"); done <<< "$sizes"
      (( ${#lengths[@]} == $# )) || lengths=()
    fi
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
# Short lists share one verified command and grant only explicitly named directories.
# Longer lists share the session host's startup across all inputs.
stream_files() {
  local path status work= run_module limit=5 kinds= skip after=
  local -a tool options host files=() sources=() grants=()
  local batch= large= maximum=65536
  tool=("$mode" --cached)
  options=("$1" "$2")
  shift 2
  local prefix=$((${#request[@]} - $#))
  host=("$repo/tools/$mode.mjs" "" "${request[@]:0:prefix}")
  if [[ $OSTYPE == linux* ]]; then
    limit=16
    # Skip the extra reads on a cold checkout.
    if [[ ! -f $repo/tools/bootstrap.mjs || -f ${DX_CACHE_DIR:-$repo/_build}/dx-run-v1/${tool[0]}.dx.key ]]; then
      limit=64
      maximum=524288
    fi
  fi
  (( $# >= 2 )) && stream_arguments "${options[@]}" "$@" || return 0
  if (( $# > 5 )) && can_frame_sources && stream_regular_files "$@"; then
    if type -P wasmtime >/dev/null && prepare_stream_tool "${tool[@]}"; then
      local result=1 parallel=1
      query_group "$@"
      exit "$result"
    fi
    release_stream_tool
    return 0
  fi
  (( $# <= limit )) || return 0
  for path in "$@"; do
    if [[ $path != - && -f $path && ! -L $path && -r $path ]]; then
      kinds+=f
    elif stream_directory "$path"; then
      kinds+=d
      grants+=("--dir=$path::${#grants[@]}")
    else return 0
    fi
  done
  [[ $kinds == *f* ]] || return 0
  # For larger lists, prefer the shared reader when the batch is ineligible and Node is available.
  if [[ $kinds == *d* || $mode == select || $# -ge 4 ]]; then
    if read_stream_inputs 524288 "$maximum" "$kinds" "$@"; then
      batch=1
      # A wider batch can reuse a bundled or verified command without building it on a cold checkout.
      if [[ -z $large && $# -le 16 ]]; then tool=("${tool[0]}")
      fi
    elif (( $# > 5 )); then return 0
    fi
  fi
  if type -P wasmtime >/dev/null && prepare_stream_tool "${tool[@]}"; then
    if [[ -n $batch && $kinds == *d* ]]; then
      status=0
      run_directories "$#" "${grants[@]}" "$run_module" "${options[@]}" "$kinds" "${files[@]}" \
        < <(LC_ALL=C; builtin printf '%s' "${sources[@]}") || status=$?
      if [[ $status == 3 ]]; then
        host[1]=$after
        status=0
        node "${host[@]}" "${@:skip+1}" || status=$?
        exit "$status"
      fi
      if [[ $status != 4 ]]; then exit "$status"; fi
    elif [[ -n $batch ]]; then
      # Expand the source array as bytes without changing the reader's locale.
      status=0
      { LC_ALL=C; builtin printf '%s' "${sources[@]}"; } |
        "${plain_compiler[@]}" "$run_module" "${options[@]}" "$kinds" "${files[@]}" || status=$?
      if [[ $status != 4 ]]; then exit "$status"; fi
    fi
    # Keep any match from an earlier query.
    local result=1 resume=0
    while (( $# )); do
      status=0
      if [[ $kinds == d* ]] && stream_directory "$1"; then
        run_directories 1 "--dir=$1::0" "$run_module" "${options[@]}" directory "$1" </dev/null || status=$?
        if [[ $status == 3 ]]; then host[1]=$after; resume=1; fi
      elif [[ $kinds == f* && -f $1 && ! -L $1 ]] && { exec 3< "$1"; } 2>/dev/null; then
        "${plain_compiler[@]}" "$run_module" "${options[@]}" "$1" <&3 3<&- || status=$?
        exec 3<&-
      else
        # A later path may have changed while processing the previous file.
        resume=1
      fi
      if (( resume )); then
        status=0
        node "${host[@]}" "$@" || status=$?
        set --
      else
        kinds=${kinds#?}
        shift
      fi
      case $status in
        1) ;;
        0) result=0 ;;
        *) exit "$status" ;;
      esac
    done
    exit "$result"
  fi
  release_stream_tool
}
# Verify a command against the requested compiler or build it privately before reading stdin.
prepare_query_command() {
  local tool=$1 selected=$2
  if prepare_stream_tool "$tool" --cached "$selected"; then return 0; fi
  [[ -n $work ]] || stream_work || exit 2
  if [[ -z $selected ]]; then
    # A missing proof still permits a fresh private build from the current sources.
    selected=$work/lookup.wasm
    "${plain_compiler[@]}" --dir "$repo/compiler::." --dir "$repo/std::std" "$repo/lib/dx.wasm" \
      --std-preopen --entry lookup.dx build </dev/null > "$selected" 2>"$work/build-error" || {
        echo 'Could not rebuild the dX compiler with lib/dx.wasm.' >&2
        cat "$work/build-error" >&2
        exit 2
      }
  fi
  run_module=$work/query.wasm
  "${plain_compiler[@]}" --dir "$repo/tools::." --dir "$repo/std::std" "$selected" \
    --std-preopen --entry "$tool.dx" build </dev/null > "$run_module" || exit 2
}
# Preserve the original stdin across named files and stop at the first unreadable input.
query_inputs() {
  local tool=$1
  shift
  local selected=$1 work= run_module path status result=1 kinds= large= parallel=1 kind=directory
  local -a options=("$2" "$3") host=() files=() sources=() labels=() grants=()
  shift 3
  prepare_query_command "$tool" "$selected"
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
  if (( $# > 5 )) && can_frame_sources && stream_regular_files "$@"; then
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
# Keep stdin for requests and grant only the directories the caller chose.
query_session() {
  local tool=$mode compiler=$1 flags=$2 path work= run_module status=0
  local -a roots grants=() runner
  shift 2
  if [[ $# == 0 ]]; then roots=(.)
  elif [[ ${2-} == -- ]]; then roots=("$1")
  else roots=("$@")
  fi
  stream_arguments "$@" || { echo "Expected UTF-8 $tool arguments." >&2; exit 2; }
  for path in "${roots[@]}"; do
    if ! stream_directory "$path"; then
      echo "Expected a readable directory for --stdio: $path" >&2
      echo 'Use --stdio DIR -- PATH ... to select files within it.' >&2
      exit 2
    fi
    grants+=("--dir=$path::${#grants[@]}")
  done
  if [[ $tool == search || -n $compiler ]]; then
    prepare_query_command "$tool" "$compiler"
  elif ! prepare_stream_tool "$tool" --cached; then
    [[ -n $work ]] || stream_work || exit 2
    run_module=$work/session.wasm
    runner=("$repo/tools/local-compiler.mjs" --invoke)
    node "${runner[@]}" "" "" "$repo/tools/$tool.dx" "$run_module" run </dev/null >/dev/null || exit 2
  fi
  # A repository-wide scan can retain parsed forms across many requests.
  if [[ $tool == select ]]; then wasm_runner+=(-O gc-heap-initial-size=536870912); fi
  if [[ -z $work ]]; then wasm_runner=(exec "${wasm_runner[@]}"); fi
  "${wasm_runner[@]}" "${grants[@]}" "$run_module" session "$flags" "$@" || status=$?
  exit "$status"
}

# Bind one preopen per requested directory in argument order, including repeated roots.
stream_directories() {
  local flags=$1 query=$2 kind=$3 path work= run_module status skip prefix
  local -a grants=()
  shift 3
  stream_arguments "$flags" "$query" "$@" || return 0
  for path in "$@"; do
    stream_directory "$path" || return 0
    grants+=("--dir=$path::${#grants[@]}")
  done
  if type -P wasmtime >/dev/null && prepare_stream_tool "$mode"; then
    if run_directories "$#" "${grants[@]}" "$run_module" "$flags" "$query" "$kind" "$@" </dev/null; then
      exit 0
    else status=$?
    fi
    if [[ $status != 3 ]]; then exit "$status"; fi
    if (( skip )); then
      prefix=$((${#request[@]} - $#))
      request=("${request[@]:0:prefix}" "${@:skip+1}")
    fi
  fi
  release_stream_tool
}
# Retry a short copy from the complete revision through the original descriptor.
copy_revision() {
  { cat < "$1" >| "$2"; } 2>/dev/null || command -p cat < "$1" >| "$2"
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
        copy_revision "$work/$i.out" /proc/self/fd/3 || exit 1
      elif ! cmp -s "$work/$i.out" /proc/self/fd/3; then
        echo 'File changed during edit' >&2
        exit 1
      fi
      exec 3<&-
    else
      cat < "$work/$i.out" >| "$path" || exit 1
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
    type -P wasmtime mktemp rm cat stat >/dev/null && stream_arguments "$@" || exit 4
  stream_regular_files "$@" || exit 4
  if can_frame_sources; then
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
        command -p cat >| "/proc/self/fd/$fd" || exit 1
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
  if [[ ${BASH_REMATCH[1]} != 1 || -L $1 ]]; then
    echo 'Refusing to replace a link or special file' >&2
    exit "$failure"
  fi
  printf -v permissions '%o' "$((8#${BASH_REMATCH[2]} & 0777))"
  if ! chmod "$permissions" "$work/result" 2>/dev/null; then
    if [[ $mode == fix ]]; then echo 'cannot set permissions' >&2; exit 1; fi
    return 0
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
  prepare_formatter "$selected" repair || exit 1
  exec 3< "$target" || exit 1
  stage_edit "$path"
  echo "Cannot publish repair: $path" >&2
  exit 1
}
# Check the staged bytes in the original namespace without caching an unsaved source.
check_edit() {
  local label=$1 entry dir compiler=$repo/lib/dx.wasm heap message status
  local -a source=() args
  local query=check-source
  if [[ $label == - ]]; then
    dir=$root
    query=check
  else
    inspection_file "$workspace" || return 1
  fi
  if [[ -f $repo/tools/bootstrap.mjs ]]; then
    compiler=$work/dx.wasm
    cached_checkout "$compiler" 2>/dev/null || return 1
  fi
  args=("${plain_compiler[@]}" --dir "$dir::." --dir "$repo/std::std" "$compiler" --std-preopen "${source[@]}" "$query")
  if "${args[@]}" -- --locations "$dir" "$repo" 3<&- < "$work/$2" >/dev/null 2>"$work/error"; then return 0; else status=$?; fi
  if [[ $status == 3 ]]; then print_diagnostic < "$work/error" >&2; exit 2; fi
  # A compiler predating display roots rejects them before checking the staged source.
  if [[ $status == 1 ]] && ! IFS= read -r -d '' message < "$work/error" &&
     [[ $message == "$query takes no names or --from"$'\n' ]]; then return 1; fi
  node "$repo/tools/standalone.mjs" --source-error "$dir" "${source[1]-<stdin>}" "Command failed: ${args[*]}" 3<&- < "$work/error"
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
    check_edit "$1" "$revision" || return 0
    if [[ $checked == source ]]; then cat "$work/$revision" 3<&- 2>/dev/null || exit 1; exit 0; fi
  fi
  if [[ $revision == source || $checked == preview ]]; then finish_edit; fi
  if [[ $mode == fix ]]; then
    if (( adjacent )); then replace_file "$target"; fi
    return 0
  fi
  if [[ $mode != fmt ]]; then replace_file "$1"; return; fi
  if [[ ! -f $1 || -L $1 || ! $1 -ef /proc/self/fd/3 ]] || ! cmp -s "$work/source" /proc/self/fd/3; then
    echo 'File changed during edit' >&2
    exit 1
  fi
  [[ -w $1 ]] || { echo "Cannot write $1" >&2; exit 1; }
  # A short write needs the complete revision again, never a read of the partial source.
  copy_revision "$work/result" /proc/self/fd/3 || exit 1
  exit 0
}
stage_edit() {
  local bytes status=0 request=stage count actual
  if ! cat <&3 3<&- 2>/dev/null > "$work/source"; then
    if [[ $1 == - ]]; then echo 'Cannot read source' >&2; exit 2; fi
    return 0
  fi
  if [[ $mode == select ]]; then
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
        [[ $actual == "$((count + ${#count} + ${#bytes} + 2))" ]] || return 0
      publish_edit "$1" "$bytes"
    } < "$work/report"
    return 0
  fi
  if [[ $mode == fix ]]; then request=stage-fix; fi
  bytes=$("${plain_compiler[@]}" "$run_module" "$request" "$1" 3<&- 2>&1 < "$work/source" > "$work/result") || status=$?
  if [[ $status == 3 && -n $bytes ]]; then printf '%s\n' "$bytes" >&2; exit 1; fi
  if [[ $status == 0 ]]; then publish_edit "$1" "$bytes"; fi
  if [[ $mode == fmt ]]; then echo 'Invalid formatter response' >&2; exit 1; fi
}
edit_file() {
  local work= run_module template= tool=preview failure=1 checked=${3-} detail=${4-} workspace=${5-}
  if [[ $mode == select && $1 == - && -n $checked ]]; then
    local root
    [[ $OSTYPE == linux* && ! -d /dev/stdin ]] && stream_arguments "$@" &&
      type -P wc >/dev/null && stdin_workspace "$workspace" || return 0
    if prepare_stream_tool select; then
      stage_edit "$@" 3<&0
      # An older tool can decline a request after the source has been consumed.
      node "$repo/tools/select.mjs" "$after" "${request[@]}" <"$work/source"
      exit $?
    fi
    release_stream_tool
    return 0
  fi
  [[ $OSTYPE == linux* && -f $1 && ! -L $1 && -r $1 && -d /proc/self/fd ]] &&
    stream_arguments "$@" && type -P wasmtime mktemp rm cat cmp wc >/dev/null || return 0
  if [[ $mode == select ]]; then tool=select; failure=2; fi
  if [[ $mode != fmt && $checked != preview && $checked != source ]]; then
    type -P stat chmod mv >/dev/null || return 0
    # Match the host's UUID suffix length so long names keep the original path error.
    template=$1.XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
  fi
  stream_work "$template" || return 0
  if [[ $mode == fmt ]]; then prepare_formatter "" || exit 1
  elif ! prepare_stream_tool "$tool"; then release_stream_tool; return 0
  fi
  if { exec 3< "$1"; } 2>/dev/null; then
    stage_edit "$@"
    exec 3<&-
  fi
  release_stream_tool
}
# Only checked previews can use the staging protocol on standard input.
select_edit() {
  local action= workspace= detail= source= write=
  while (( $# > 2 )); do
    if [ "$1" = --json ]; then detail=json
    elif [ "$1" = --source ]; then source=1
    elif [ "$1" = --write ]; then write=1
    elif [ "$1" = --check ]; then action=preview
    elif [ "$1" = --workspace ] && [[ -z $workspace && -n $2 && $2 != --* && ! -L $repo/tools/select.mjs ]]; then
      workspace=$2
      shift
    else return 0
    fi
    shift
  done
  [[ $# == 2 && $1 != --* && ( $2 != -* || ( $2 == - && -n $action && -z $write ) ) ]] || return 0
  if [[ -n $action ]]; then
    [[ ( $2 == *.dx || ${2##*/} != *.* ) && -d $repo/std && ! -L $repo/std ]] || return 0
    if [[ -n $source ]]; then
      [[ -z $detail$write ]] || return 0
      action=source
    elif [[ -n $write ]]; then action=write
    fi
    checked_edit=("$2" "$1" "$action" "$detail" "$workspace")
  elif [[ -n $write && -z $source$workspace ]]; then
    edit_file "$2" "$1" "" "$detail"
  fi
}
