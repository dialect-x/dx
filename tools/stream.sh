# The launcher loads these helpers on demand.
# Exclude ambiguous preopen arguments, parent components and links at the root.
stream_directory() {
  [[ $1 != - && $1 != *::* && /$1/ != */../* && -d $1 && ! -L $1 && -r $1 && -x $1 ]]
}
# Reserve stderr for a diagnostic or a resume position while publishing rows directly.
run_directories() {
  local count=$1 status message
  shift
  if { message=$("${plain_compiler[@]}" "$@" </dev/null 2>&1 >&3 3>&-); } 3>&1; then
    return 0
  else status=$?
  fi
  if [[ $status == 3 ]]; then
    skip=0
    if [[ -n $message ]]; then
      skip=${message%% *}
      after=${message#* }
      [[ $skip =~ ^(0|[1-9][0-9]*)$ ]] && (( skip < count )) || exit 2
    fi
  elif [[ -n $message ]]; then printf '%s\n' "$message" >&2
  fi
  return "$status"
}
# Send up to sixteen 64 KiB files in one stream without granting their directories.
read_stream_inputs() {
  local path size sizes total=0 status=0 i=0 LC_ALL=C
  local -a lengths
  [[ $OSTYPE == linux* ]] && sizes=$(stat -c %s -- "$@" 2>/dev/null) &&
    builtin mapfile -t lengths 2>/dev/null <<< "$sizes" && (( ${#lengths[@]} == $# )) || return 1
  for size in "${lengths[@]}"; do
    [[ $size =~ ^(0|[1-9][0-9]{0,4})$ && $size -le 65536 ]] || return 1
    total=$((total + size))
  done
  (( total <= 524288 )) || return 1
  total=0
  for path in "$@"; do
    size=${lengths[i]}
    [[ -f $path && ! -L $path ]] || return 1
    # Only EOF at the expected byte count is complete.
    # A NUL or an extra byte makes read succeed and sends the list back to the ordinary reader.
    { exec 3< "$path"; } 2>/dev/null || return 1
    status=0
    IFS= read -r -d '' -n "$((size + 1))" 'sources[i]' <&3 2>/dev/null || status=$?
    exec 3<&-
    [[ $status == 1 && ${#sources[i]} == "$size" ]] || return 1
    i=$((i + 1))
    total=$((total + size))
    files+=("$path" "$total")
  done
}
# Short lists share one verified command and grant only explicitly named directories.
# Longer lists share the session host's startup across all inputs.
stream_files() {
  local path status work= run_module limit=5 initial=1 kinds= skip after=
  local -a tool options host files=() sources=()
  local batch=
  if [[ $mode == fmt ]]; then
    tool=(preview)
    options=(check)
    host=("$repo/tools/indent-dx.mjs" --check)
    initial=0
    limit=16
  else
    tool=("$mode" --cached)
    if [[ $OSTYPE == linux* ]]; then limit=16; fi
    options=("$1" "$2")
    shift 2
    local prefix=$((${#request[@]} - $#))
    host=("$repo/tools/$mode.mjs" "" "${request[@]:0:prefix}")
  fi
  (( $# >= 2 && $# <= limit )) && stream_arguments "${options[@]}" "$@" || return 0
  for path in "$@"; do
    if [[ $path != - && -f $path && ! -L $path && -r $path ]]; then
      [[ $mode != fmt || $path == *.dx ]] || return 0
      kinds+=f
    elif [[ $mode == search && $# -le 5 ]] && stream_directory "$path"; then
      kinds+=d
    else return 0
    fi
  done
  # For larger lists, prefer the shared reader when the batch is ineligible and Node is available.
  if [[ $kinds != *d* && ( $mode == select || $# -ge 4 ) ]]; then
    if read_stream_inputs "$@"; then
      batch=1
      if [[ $mode != fmt ]]; then tool=("$mode"); fi
    elif [[ $mode != fmt ]]; then
      if (( $# > 5 )); then return 0; fi
    elif [[ $# -gt 8 || ( $# -gt 5 && -f $repo/tools/bootstrap.mjs ) ]] && type -P node >/dev/null; then
      return 0
    fi
  fi
  # A list of directories already shares one matcher and process.
  [[ $kinds == *f* ]] || return 0
  if type -P wasmtime >/dev/null && prepare_stream_tool "${tool[@]}"; then
    if [[ -n $batch ]]; then
      # Expand the source array as bytes without changing the reader's locale.
      local -a command=(checks)
      if [[ $mode != fmt ]]; then command=("${options[@]}" files); fi
      status=0
      { LC_ALL=C; builtin printf '%s' "${sources[@]}"; } |
        "${plain_compiler[@]}" "$run_module" "${command[@]}" "${files[@]}" || status=$?
      if [[ $status != 4 ]]; then exit "$status"; fi
    fi
    # Keep any failure for format checks and any match for queries.
    local result=$initial resume=0
    while (( $# )); do
      status=0
      if [[ $kinds == d* ]] && stream_directory "$1"; then
        run_directories 1 "--dir=$1::0" "$run_module" "${options[@]}" directory "$1" || status=$?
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
        "$initial") ;;
        0|1) result=$status ;;
        *) exit "$status" ;;
      esac
    done
    exit "$result"
  fi
  release_stream_tool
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
    if run_directories "$#" "${grants[@]}" "$run_module" "$flags" "$query" "$kind" "$@"; then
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
# Publish the complete repair by renaming it from a private directory beside the source.
replace_repair() {
  local attributes permissions
  attributes=$(stat -Lc '%h:%a' /proc/self/fd/3 2>/dev/null) &&
    [[ $attributes =~ ^([0-9]+):([0-7]{1,4})$ ]] || return 0
  if [[ ${BASH_REMATCH[1]} -gt 1 || -L $1 ]]; then
    echo 'Refusing to replace a link or special file' >&2
    exit 1
  fi
  printf -v permissions '%o' "$((8#${BASH_REMATCH[2]} & 0777))"
  chmod "$permissions" "$work/result" 2>/dev/null || return 0
  if ! cmp -s "$work/source" /proc/self/fd/3 || [[ ! $1 -ef /proc/self/fd/3 || -L $1 ]]; then
    echo 'File changed during edit' >&2
    exit 1
  fi
  mv -fT -- "$work/result" "$1" 2>/dev/null || return 0
  exit 0
}
# Validate the complete revision before replacing a file or formatting its original inode.
stage_edit() {
  local bytes actual status=0 request=stage
  if [[ $mode == fix ]]; then request=stage-fix; fi
  cat <&3 3<&- 2>/dev/null > "$work/source" || return 0
  bytes=$("${plain_compiler[@]}" "$run_module" "$request" "$1" 3<&- 2>&1 < "$work/source" > "$work/result") || status=$?
  if [[ $status == 3 && -n $bytes ]]; then printf '%s\n' "$bytes" >&2; exit 1; fi
  if [[ $status != 0 ]]; then return 0; fi
  if [[ $bytes == unchanged && ! -s $work/result ]]; then exit 0; fi
  [[ $bytes == "formatted "* ]] && actual=$(wc -c < "$work/result") &&
    [[ $bytes == "formatted $actual" ]] || return 0
  if [[ $mode == fix ]]; then replace_repair "$1"; return; fi
  cmp -s "$work/source" /proc/self/fd/3 &&
    [[ -f $1 && ! -L $1 && -w $1 && $1 -ef /proc/self/fd/3 ]] || return 0
  # A short write needs the complete revision again, never a read of the partial source.
  if ! { cat < "$work/result" > /proc/self/fd/3 3<&-; } 2>/dev/null; then
    node "$repo/tools/indent-dx.mjs" --retry-write "$1" "$actual" < "$work/result"
  fi
  exit 0
}
edit_file() {
  local work= run_module template=
  [[ $OSTYPE == linux* && ( $mode == fix || $1 == *.dx ) && -f $1 && ! -L $1 && -r $1 && -d /proc/self/fd ]] &&
    stream_arguments "$1" && type -P wasmtime mktemp rm cat cmp wc >/dev/null || return 0
  if [[ $mode == fix ]]; then
    type -P stat chmod mv >/dev/null || return 0
    # Match the host's UUID suffix length so long names keep the original path error.
    template=$1.XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
  fi
  stream_work "$template" || return 0
  if prepare_stream_tool preview; then
    if { exec 3< "$1"; } 2>/dev/null; then
      stage_edit "$1"
      exec 3<&-
    fi
  fi
  release_stream_tool
}
