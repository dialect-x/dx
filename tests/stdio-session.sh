# Owns a private work directory and one child, with requests on descriptor 3 and replies on 4.
# Open the two pipes in the same order so the reader can wait for input before writing anything.
work=$(cd "$work" && pwd -P)
pid=
cleanup() {
  if [[ $pid ]]; then
    exec 3>&- 4<&-
    kill "$pid" 2>/dev/null || :
    wait "$pid" || :
  fi
  rm -rf -- "$work"
  # Bash 3.2 can enter the exit trap with status zero after an expansion error.
  if [[ $pid ]]; then exit 1; fi
}
trap cleanup EXIT
mkfifo "$work/session-in" "$work/session-out"

start_session() {
  "$@" <"$work/session-in" >"$work/session-out" &
  pid=$!
  exec 3>"$work/session-in" 4<"$work/session-out"
}

# Bound the entire session, including the wait for EOF, on systems without GNU timeout.
start_timed_session() {
  if [[ $OSTYPE == darwin* ]]; then
    start_session perl -e 'alarm shift; exec { $ARGV[0] } @ARGV; exit 125' "$@"
  else
    start_session timeout "$@"
  fi
}

# Send EOF and require successful termination with no extra bytes.
stop_session() {
  exec 3>&-
  if [[ $OSTYPE == darwin* ]]; then
    # A macOS reader can miss the last writer closing a named pipe.
    # Opening the pipe for both directions and closing it again wakes that reader.
    cat <&4 >|"$work/session-extra" &
    local drain=$!
    while kill -0 "$drain" 2>/dev/null; do
      sleep 0.02
      : 5<>"$work/session-in"
    done
    wait "$drain"
  else cat <&4 >|"$work/session-extra"
  fi
  exec 4<&-
  local status=0
  wait "$pid" || status=$?
  pid=
  if (( status )); then exit "$status"; fi
  [[ ! -s $work/session-extra ]] || { cat "$work/session-extra" >&2; exit 1; }
}

# Check a complete line while the child's input is still open.
expect_line() {
  local reply
  if ! IFS= read -r -t "${2-10}" reply <&4; then
    printf 'Missing reply, expected %q\n' "$1" >&2
    exit 1
  fi
  if [[ $reply != "$1" ]]; then
    printf 'Expected %q but got %q\n' "$1" "$reply" >&2
    exit 1
  fi
}
