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
if [[ " $* " == *" -- --terminal "* ]]; then echo $$ >>"$DX_TRACE"; fi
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
      printf 'Terminal check at line %s expected %q, received %q\n' "${BASH_LINENO[0]}" "$1" "$output" >&2
      return 1
    fi
    output+=$char
  done
  # A key queued during terminal restoration can precede the kernel's echo setting.
  if [[ ${2:-} == interrupt && $output == "^C$1" ]]; then return 0; fi
  if [[ $output != "$1" ]]; then
    printf 'Terminal check at line %s expected %q, received %q\n' "${BASH_LINENO[0]}" "$1" "$output" >&2
    return 1
  fi
}

start_session() {
  # Bash starts asynchronous jobs with SIGINT ignored, which would mask terminal interrupts.
  local command=${1:-'exec ./dx eval --type --import std/text'}
  coproc { exec env --default-signal=INT timeout -k 2 45 script -qefc "$command" /dev/null; }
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

# Deliver an interrupt after Readline returns and before the request reaches the compiler.
history() {
  builtin history "$@"
  if [[ $1 == -s && $2 == 7777 ]]; then kill -INT "$BASHPID"; fi
}
export -f history
start_session
printf '7777\r' >&3
expect_reply $'7777\r\n\r\ndx> '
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
for edit in unfinished retry; do
  printf '%s' "$edit" >&3
  expect_reply "$edit"
  printf '\003' >&3
  expect_reply $'^C\r\ndx> '
done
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
expect_reply $'\r\n' interrupt
# Cover the signal delivered to the compiler when Ctrl+C follows terminal restoration.
kill -INT "$stopped"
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
exec 3>&- 4<&-
[[ $status == 1 ]]

# Run the same terminal checks before and after installing the native host.
tools/distribute.sh "$DX_COMPILER" "$work/installed"
cd "$work/installed"
unset DX_COMPILER

check_value_session() {
  export DX_TRACE="$work/$1-compiler"
  start_session 'exec ./dx'
  printf '7777\r' >&3
  expect_reply $'7777\r\n\r\ndx> '
  printf '(+ 1\r' >&3
  expect_reply $'(+ 1\r\n... '
  printf '2)\r' >&3
  expect_reply $'2)\r\n3 : i32/T\r\ndx> '
  printf '(i32// 1 0)\r' >&3
  expect_reply $'(i32// 1 0)\r\ndivide by zero\r\ndx> '

  # An interrupt during compilation must also cancel a loop once its module arrives.
  stopped=$(<"$DX_TRACE")
  kill -STOP "$stopped"
  printf '(while true ())\r' >&3
  expect_reply $'(while true ())\r\n'
  printf '\003' >&3
  expect_reply $'\r\n' interrupt
  kill -INT "$stopped"
  kill -CONT "$stopped"
  stopped=
  expect_reply 'dx> '
  printf '42\r' >&3
  expect_reply $'42\r\n42 : i32/T\r\ndx> '

  for expression in '(while true ())' '(do (while true ()) (array/literal _ 1))'; do
    printf '%s\r' "$expression" >&3
    expect_reply "$expression"$'\r\n'
    sleep 0.2
    printf '\003' >&3
    expect_reply $'^C\r\ndx> '
    printf '(array/literal _ "ok")\r' >&3
    expect_reply $'(array/literal _ "ok")\r\n["ok"] : (array/T text/T)\r\ndx> '
  done
  [[ $(wc -l <"$DX_TRACE") == 1 ]]
  finish_session 0

  start_session 'exec ./dx eval --timeout 50 --import std/text'
  printf '(while true ())\r' >&3
  expect_reply $'(while true ())\r\nexecution timed out after 50 ms\r\ndx> '
  printf '(text/builder)\r' >&3
  expect_reply $'(text/builder)\r\n"" : text/Builder\r\ndx> '
  finish_session 0
}

check_value_session portable
tools/test-host.sh --install
[[ ! -e tools/eval.mjs && ! -e tools/eval-runtime.mjs ]]
check_value_session native
unset -f history

# Check exit status and both channels against the same installation with Node blocked.
expect_eval() {
  local expected=$1 out=$2 err=$3 status=0 log=$work/eval-${BASH_LINENO[0]}
  shift 3
  timeout -k 2 15 ./dx eval "$@" >"$log.out" 2>"$log.err" || status=$?
  if [[ $status != "$expected" ]] || ! diff -u <(printf %s "$out") "$log.out" ||
      ! diff -u <(printf %s "$err") "$log.err"; then
    printf 'Evaluation at line %s expected status %s, got %s\n' "${BASH_LINENO[0]}" "$expected" "$status" >&2
    cat "$log.out" "$log.err" >&2
    return 1
  fi
}

help=$(./dx eval --help 2>&1)
[[ $help == 'Usage: dx eval '* && $help == *'Use --timeout '* ]]
expect_eval 0 "$help"$'\n' '' --type --help
expect_eval 1 '' $'--compiler requires FILE.wasm\n' --compiler
expect_eval 1 '' $'Cannot read compiler: missing.wasm\n' --compiler missing.wasm 42
expect_eval 2 '' "${help%%$'\n'Repeat*}"$'\n' --type --timeout 50 42
expect_eval 2 '' $'--timeout expects an integer from 1 to 2147483647 milliseconds\n' --timeout 0 42
expect_eval 0 $'"hi" : text/T\n' '' '"hi"'
expect_eval 0 $'text/T\n' '' --compiler lib/dx.wasm --type '"hi"'
expect_eval 0 $'42 : i32/T\n"hi" : text/T\n' '' <<< $'(+ 40\n2)\n"hi"'
answer='{"ok":true,"type":"i32/T","value":"42"}'
expired='{"ok":false,"diagnostic":"execution timed out after 50 ms"}'
expect_eval 0 "$expired"$'\n'"$answer"$'\n' '' --timeout 50 --stdio <<< $'(while true ())\n42'

# A missing helper must only invalidate the expression that needs it.
rm lib/eval-*.wasm
missing='missing native display helper'
expect_eval 1 '' "$missing"$'\n' '"hi"'
expect_eval 0 $'42 : i32/T\n' "$missing"$'\n' <<< $'"hi"\n42'
expect_eval 0 $'{"ok":false,"diagnostic":"missing native display helper"}\n'"$answer"$'\n' '' --stdio <<< $'"hi"\n42'
