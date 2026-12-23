#!/usr/bin/env bash
# Checks prompt boundaries and interrupts on a real controlling terminal.
set -euCo pipefail
work=$(mktemp -d)
stopped=
cleanup() {
  if [[ -n $stopped ]]; then kill -CONT "$stopped" 2>/dev/null || :; fi
  if [[ -n ${session:-} ]]; then
    kill "$session" 2>/dev/null || :
    wait "$session" 2>/dev/null || :
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
export TERM=dumb SHELL=/bin/bash INPUTRC=/dev/null DX_TRACE="$work/compiler"
DX_ENGINE=$(type -P wasmtime)
export DX_ENGINE
cat >"$work/wasmtime" <<'CMD'
#!/bin/bash
if [[ " $* " == *" eval-type -- --terminal "* ]]; then echo $$ >>"$DX_TRACE"; fi
exec "$DX_ENGINE" "$@"
CMD
printf '%s\n' '#!/bin/bash' 'echo unexpected-node; exit 99' >"$work/node"
chmod +x "$work/wasmtime" "$work/node"
export PATH="$work:$PATH"

# Match the whole reply after each edit so a stale result cannot hide before a prompt.
expect_reply() {
  local LC_ALL=C output= char
  while [[ $output != *"$1" ]]; do
    if ! IFS= read -r -N 1 -t 10 char <&4; then
      printf 'Expected %q, received %q\n' "$1" "$output" >&2
      return 1
    fi
    output+=$char
  done
  if [[ $output != "$1" ]]; then
    printf 'Expected %q, received %q\n' "$1" "$output" >&2
    return 1
  fi
}

start_session() {
  # Bash starts asynchronous jobs with SIGINT ignored, which would mask terminal interrupts.
  coproc { exec env --default-signal=INT timeout -k 2 45 script -qefc 'exec ./dx eval --type --import std/text' /dev/null; }
  session=$COPROC_PID
  exec 3>&"${COPROC[1]}" 4<&"${COPROC[0]}"
  expect_reply 'dx> '
}

finish_session() {
  local status=0
  printf '\004' >&3
  wait "$session" || status=$?
  session=
  exec 3>&- 4<&-
  [[ $status == "$1" ]]
}

start_session
printf '(+ 1\r' >&3
expect_reply $'(+ 1\r\n... '
printf '2)\r' >&3
expect_reply $'2)\r\ni32/T\r\ndx> '
# Quote LF twice to simulate one edit containing multiple expressions.
printf '(+ 1\026\n2)\026\ntrue\r' >&3
expect_reply $'(+ 1^J2)^Jtrue\r\ni32/T\r\nbool/T\r\ndx> '
printf '(\r' >&3
expect_reply $'(\r\n... '
printf ':cancel\r' >&3
expect_reply $':cancel\r\ndx> '
printf '(\r' >&3
expect_reply $'(\r\n... '
printf 'unfinished' >&3
expect_reply unfinished
printf '\003' >&3
expect_reply $'^C\r\ndx> '
printf 'bad\r' >&3
expect_reply $'bad\r\n'"<eval>:1:1: unbound name 'bad'"$'\r\ndx> '
printf 'true\r' >&3
expect_reply $'true\r\nbool/T\r\ndx> '
printf '\033[A\r' >&3
expect_reply $'true\r\nbool/T\r\ndx> '

# Stop the compiler until the terminal has delivered the interrupt.
stopped=$(<"$DX_TRACE")
kill -STOP "$stopped"
printf '42\r' >&3
expect_reply $'42\r\n'
printf '\003' >&3
expect_reply $'^C\r\n'
kill -CONT "$stopped"
stopped=
expect_reply 'dx> '
printf '(text/builder)\r' >&3
expect_reply $'(text/builder)\r\ntext/Builder\r\ndx> '
[[ $(wc -l <"$DX_TRACE") == 1 ]]
finish_session 0

start_session
printf '(+\r' >&3
expect_reply $'(+\r\n... '
printf '\004' >&3
expect_reply $'<eval>:1:1: unclosed delimiter, expected )\r\n'
status=0
wait "$session" || status=$?
session=
[[ $status == 1 ]]
