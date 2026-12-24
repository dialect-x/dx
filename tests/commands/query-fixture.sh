# Shares command sessions across query groups.
query_dx=$PWD/dx
pid=
cleanup() {
  if [[ $pid ]]; then
    exec 3>&- 4<&-
    kill "$pid" 2>/dev/null || :
    wait "$pid" || :
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
work=$(cd "$work" && pwd -P)
mkfifo "$work/input" "$work/output"
standalone() {
  local status=0
  ./dx "$@" 2>|"$work/diagnostic" || status=$?
  if (( status != 0 )) || [[ -s $work/diagnostic ]]; then
    cat "$work/diagnostic" >&2
    exit 1
  fi
}
# Keep one process alive until all requests for this path have replies.
start_checker() {
  start_session "$query_dx" check --compiler "$compiler" --stdio "$entry"
}
start_session() {
  "$@" <"$work/input" >"$work/output" &
  pid=$!
  exec 3>"$work/input" 4<"$work/output"
}
stop_session() {
  exec 3>&-
  cat <&4 >|"$work/extra"
  exec 4<&-
  wait "$pid"
  pid=
  [[ ! -s $work/extra ]] || { cat "$work/extra" >&2; exit 1; }
}
check_replies() {
  local name=$1 request reply
  while IFS= read -r request; do
    printf '%s\n' "$request" >&3
    if ! IFS= read -r -t 20 reply <&4; then
      echo "Missing checker reply for $name $request" >&2
      exit 1
    fi
    printf '%s\n' "$reply"
  done <"$work/$name.requests" >"$work/$name.actual"
  diff -u "$work/$name.expected" "$work/$name.actual"
}

# Run these comparisons from the private fixture directory.
invoke() {
  local status=0 expected=$1
  shift
  "$query_dx" "$@" >|actual 2>|error || status=$?
  if [[ $status != "$expected" ]]; then cat error >&2; exit 1; fi
  if (( expected )); then
    [[ ! -s actual ]]
  else
    [[ ! -s error ]] || { cat error >&2; exit 1; }
  fi
}
check() {
  local file=$1
  shift
  invoke 0 "$@"
  diff -u "$file" actual
}
reject() {
  local status=$1 message=$2
  shift 2
  invoke "$status" "$@"
  grep -Fq -- "$message" error || { cat error >&2; exit 1; }
}
ask() {
  local field=$1 file=$2
  shift 2
  printf '{"ok":true,"%s":%s}\n' "$field" "$(<"$file")" >|expected
  ask_exact expected "$@"
}
ask_exact() {
  local expected_file=$1 reply
  shift
  printf '%s\n' "$*" >&3
  IFS= read -r -t 20 reply <&4 || { echo "Missing reply for $*" >&2; exit 1; }
  printf '%s\n' "$reply" | diff -u "$expected_file" -
}
