#!/usr/bin/env bash
# Checks prompt boundaries and interrupts on a real controlling terminal.
set -euCo pipefail
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-eval-terminal.XXXXXXXX")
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
  [[ $status == "$1" ]] || false
}

# Deliver an interrupt after Readline returns and before the request reaches the compiler.
history() {
  builtin history "$@"
  if [[ $1 == -s && ( $2 == 7777 || $2 == :quit ) ]]; then kill -INT "$BASHPID"; fi
}
export -f history
start_session
printf ':imports\r' >&3
expect_reply $':imports\r\n(import std/text)\r\ndx> '
printf ':import std/path\r' >&3
expect_reply $':import std/path\r\n(import std/path)\r\ndx> '
printf ':imports\r' >&3
expect_reply $':imports\r\n(import std/text)\r\n(import std/path)\r\ndx> '
printf ':reset\r' >&3
expect_reply $':reset\r\n(import std/text)\r\ndx> '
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
[[ $(wc -l <"$DX_TRACE") == 1 ]] || false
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
[[ $status == 1 ]] || false

# Run the same terminal checks before and after installing the native host.
tools/distribute.sh "$DX_COMPILER" "$work/installed"
cd "$work/installed"
unset DX_COMPILER

# An explicit compiler still needs a startup import before it can read standard sources.
start_session 'exec ./dx eval --compiler lib/dx.wasm --type'
printf ':import std/text\r' >&3
expect_reply $':import std/text\r\nstart dx eval with --import std/NAME to enable imports for this compiler\r\ndx> '
printf ':imports\r' >&3
expect_reply $':imports\r\nNo standard imports.\r\ndx> '
printf 'true\r' >&3
expect_reply $'true\r\nbool/T\r\ndx> '
finish_session 0

check_value_session() {
  export DX_TRACE="$work/$1-compiler"
  start_session 'exec ./dx'
  printf '7777\r' >&3
  expect_reply $'7777\r\n\r\ndx> '
  printf '(+ 1\r' >&3
  expect_reply $'(+ 1\r\n... '
  printf '2)\r' >&3
  expect_reply $'2)\r\n3 : i32/T\r\ndx> '
  # The immediately preceding value is a cache hit unless the request mode is checked.
  printf ':type (+ 1\r' >&3
  expect_reply $':type (+ 1\r\n... '
  printf '2)\r' >&3
  expect_reply $'2)\r\ni32/T\r\ndx> '
  printf ':type (i32// 1 0)\r' >&3
  expect_reply $':type (i32// 1 0)\r\ni32/T\r\ndx> '
  printf '(i32// 1 0)\r' >&3
  expect_reply $'(i32// 1 0)\r\ndivide by zero\r\ndx> '
  # The generated collection wrapper must reject the last value and keep its own name private.
  printf '42\r' >&3
  expect_reply $'42\r\n42 : i32/T\r\ndx> '
  printf ':take 2 42\r' >&3
  expect_reply $':take 2 42\r\n<eval>:1:1: expected an iterator such as (iter/range 0 10) after :take N\r\ndx> '
  printf ':take 1 (iter/range 0)\r' >&3
  expect_reply $':take 1 (iter/range 0)\r\n'"<eval>:1:2: 'iter/range' expects 2 arguments, got 1"$'\r\ndx> '
  # Pulling the next value would trap, even when the returned prefix fills exactly.
  local sequence='(iter/map (iter/range 0 9) (lambda [n] (i32// 6 (- 3 n))))'
  printf ':take 3 %s\r' "$sequence" >&3
  expect_reply ":take 3 $sequence"$'\r\n[2 3 6] : (array/T i32/T)\r\ndx> '
  printf ':take 4 %s\r' "$sequence" >&3
  expect_reply ":take 4 $sequence"$'\r\ndivide by zero\r\ndx> '
  printf ':take 0 (iter/map (iter/range 1 9) (lambda [n] (i32// n 0)))\r' >&3
  expect_reply $':take 0 (iter/map (iter/range 1 9) (lambda [n] (i32// n 0)))\r\n[] : (array/T i32/T)\r\ndx> '
  printf ':take 3 (iter/range 1\r' >&3
  expect_reply $':take 3 (iter/range 1\r\n... '
  printf '  4) ; end\r' >&3
  expect_reply $'  4) ; end\r\n[1 2 3] : (array/T i32/T)\r\ndx> '
  printf ':take 3 (iter/range 0\r' >&3
  expect_reply $':take 3 (iter/range 0\r\n... '
  printf ' wrong)\r' >&3
  expect_reply $' wrong)\r\n'"<eval>:2:2: unbound name 'wrong'"$'\r\ndx> '
  printf ':imports\r' >&3
  expect_reply $':imports\r\nNo standard imports.\r\ndx> '
  printf ':import std/text\r' >&3
  expect_reply $':import std/text\r\n(import std/text)\r\ndx> '
  printf ':import std/text\r' >&3
  expect_reply $':import std/text\r\n(import std/text)\r\ndx> '
  printf ':import std/missing\r' >&3
  expect_reply $':import std/missing\r\n<eval>:2:1: std/missing.dx: not found\r\ndx> '
  printf ':imports\r' >&3
  expect_reply $':imports\r\n(import std/text)\r\ndx> '
  printf ':take 2 (text/words "a b c")\r' >&3
  expect_reply $':take 2 (text/words "a b c")\r\n[{:value "a" :start 0 :end 1} {:value "b" :start 2 :end 3}] : (array/T text/Word)\r\ndx> '
  printf ':type (text/words "a b c")\r' >&3
  expect_reply $':type (text/words "a b c")\r\n(std/iter/T text/Word)\r\ndx> '
  printf '(text/trim "  abc ")\r' >&3
  expect_reply $'(text/trim "  abc ")\r\n"abc" : text/T\r\ndx> '
  printf ':type (+ 1\r' >&3
  expect_reply $':type (+ 1\r\n... '
  printf ':cancel\r' >&3
  expect_reply $':cancel\r\ndx> '
  printf ':reset\r' >&3
  expect_reply $':reset\r\nNo standard imports.\r\ndx> '
  printf '(text/trim "  abc ")\r' >&3
  expect_reply $'(text/trim "  abc ")\r\n'"<eval>:1:2: unbound name 'text/trim'"$'\r\ndx> '
  printf ':import local\r' >&3
  expect_reply $':import local\r\nexpected a standard library namespace such as std/path\r\ndx> '
  printf ':quit now\r' >&3
  expect_reply $':quit now\r\ninvalid prompt command ":quit", try :help\r\ndx> '
  # A type query or iterator preview can reload imports while the source of the last value stays the same.
  printf '%s\n' '(export/fn value [] i32/T 1)' > std/fresh.dx
  local name
  for name in fresh iter array; do
    printf ':import std/%s\r' "$name" >&3
    expect_reply ":import std/$name"$'\r\n'"(import std/$name)"$'\r\ndx> '
  done
  printf '(fresh/value)\r' >&3
  expect_reply $'(fresh/value)\r\n1 : i32/T\r\ndx> '
  printf '%s\n' '(export/fn value [] i32/T 2)' > std/fresh.next
  mv std/fresh.next std/fresh.dx
  printf ':type (fresh/value)\r' >&3
  expect_reply $':type (fresh/value)\r\ni32/T\r\ndx> '
  printf '(fresh/value)\r' >&3
  expect_reply $'(fresh/value)\r\n2 : i32/T\r\ndx> '
  printf '%s\n' '(export/fn value [] i32/T 3)' > std/fresh.next
  mv std/fresh.next std/fresh.dx
  printf ':take 1 (iter/range (fresh/value) 10)\r' >&3
  expect_reply $':take 1 (iter/range (fresh/value) 10)\r\n[3] : (array/T i32/T)\r\ndx> '
  printf '(fresh/value)\r' >&3
  expect_reply $'(fresh/value)\r\n3 : i32/T\r\ndx> '
  printf ':reset\r' >&3
  expect_reply $':reset\r\nNo standard imports.\r\ndx> '
  rm -- std/fresh.dx

  local docs
  docs=$(./dx help --search 'Limits the number of items read')
  [[ $docs == 'std/iter/take '* ]] || false
  printf ':search Limits the number of items read\r' >&3
  expect_reply $':search Limits the number of items read\r\n'"$docs"$'\r\ndx> '
  docs=$(./dx help std/text/trim)
  printf ':help std/text/trim\r' >&3
  expect_reply $':help std/text/trim\r\n'"${docs//$'\n'/$'\r\n'}"$'\r\ndx> '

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
  [[ $(wc -l <"$DX_TRACE") == 1 ]] || false
  finish_session 0

  start_session 'exec ./dx eval --timeout 50 --import std/text'
  # Even one output item can require an unbounded amount of work from its source.
  printf ':take 1 (iter/map (iter/range 1 3) (lambda [x] (do (while true ()) x)))\r' >&3
  expect_reply $':take 1 (iter/map (iter/range 1 3) (lambda [x] (do (while true ()) x)))\r\nexecution timed out after 50 ms\r\ndx> '
  printf ':type (while true ())\r' >&3
  expect_reply $':type (while true ())\r\nunit/T\r\ndx> '
  printf '(while true ())\r' >&3
  expect_reply $'(while true ())\r\nexecution timed out after 50 ms\r\ndx> '
  printf '(text/builder)\r' >&3
  expect_reply $'(text/builder)\r\n"" : text/Builder\r\ndx> '
  # An interrupt during submission cannot reopen a session that has acknowledged :quit.
  printf ':quit\r' >&3
  expect_reply $':quit\r\n\r\n'
  wait "$session"
  session=
  exec 3>&- 4<&-
}

check_value_session portable
tools/test-host.sh --install
[[ ! -e tools/eval.mjs && ! -e tools/eval-runtime.mjs ]] || false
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

# Commands are only active at an interactive prompt.
printf '%s\n' ':quit' ':type (i32// 1 0)' 42 | expect_eval 0 '{"ok":false,"diagnostic":"<eval>:1:1: unsupported expression in body check"}
{"ok":false,"diagnostic":"<eval>:1:7: expected one expression"}
{"ok":true,"type":"i32/T","value":"42"}
' '' --stdio
help=$(./dx eval --help 2>&1)
[[ $help == 'Usage: dx eval '* && $help == *'Use --timeout '* && $help == *':help'* && $help == *':type EXPR'* && $help == *':search TERM'* ]] || false
expect_eval 0 "$help"$'\n' '' --type --help
expect_eval 1 '' $'--compiler requires FILE.wasm\n' --compiler
expect_eval 1 '' $'Cannot read compiler: missing.wasm\n' --compiler missing.wasm 42
expect_eval 2 '' "${help%%$'\n'[![:space:]]*}"$'\n' --type --timeout 50 42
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
