#!/usr/bin/env bash
# Records portable test streams and compares them with a separate native run.
set -euCo pipefail
unset CDPATH DX_COMPILER
root=$(cd -- "$1" && pwd -P)
if [[ ${3-} == --compare ]]; then
  [[ -x $root/lib/test-host ]]
  mode=native
else
  [[ ! -e $root/lib/test-host ]]
  mode=portable
  mkdir -- "$2"
fi
cd -- "$2"
export DX_CACHE_DIR=$PWD/$mode
if [[ $mode == portable ]]; then
  cat > output.test.dx <<'DX'
(import std/cli)
(import std/text)
(test "binary" (do
  (cli/write-bytes (byte-array/repeat 65 65523))
  (cli/print "\u0000🌱\nO41\nX00000001\n")
  (cli/eprint "partial")
  true))
(test "seeds" [seed] (do (cli/print (text/format seed)) (cli/eprint "!") (!= seed 1)))
(test "trap" (do (cli/print "before") (cli/eprint "oops") (trap)))
(test "exit" (do (cli/print "exit") (cli/exit 42) true))
(test "zero" (do (cli/exit 0) true))
(test "last" (do (cli/exit 125) true))
(test "invalid" (do (cli/exit 126) true))
(test "comparison" (do (cli/print "diff") (text/= "a" "b")))
(test "after" true)
DX
fi
check() {
  local name=$1 label=$2 status=0
  shift 2
  "$root/dx" test --cases 3 "$@" < output.test.dx > "$mode-$name.out" 2> "$mode-$name.err" || status=$?
  [[ $status == 1 ]] || { cat "$mode-$name.err" >&2; exit 1; }
  if [[ $mode == native ]]; then
    cmp "portable-$name.out" "native-$name.out"
    cmp "portable-$name.err" "native-$name.err"
    return
  fi
  {
    printf '%65523s' '' | tr ' ' A
    printf '\0🌱\nO41\nX00000001\nok %s · binary\n' "$label"
    printf '01beforeexitdiffok %s · after\n2 passed, 7 failed, 0 file errors\n' "$label"
  } | cmp - "$mode-$name.out"
  grep -Fq "partial!!$label:" "$mode-$name.err"
  grep -Fq 'case 2 of 3, replay with --seed 1 --cases 1' "$mode-$name.err"
  grep -Fq "oops$label:" "$mode-$name.err"
  grep -Fq 'FAIL trap (unreachable)' "$mode-$name.err"
  grep -Fq 'FAIL exit (exit 42)' "$mode-$name.err"
  grep -Fq 'FAIL zero (exit 0)' "$mode-$name.err"
  grep -Fq 'FAIL last (exit 125)' "$mode-$name.err"
  grep -Fq 'FAIL invalid (WebAssembly error)' "$mode-$name.err"
  grep -Fq 'first difference at UTF-16 offset 0' "$mode-$name.err"
}
check saved output.test.dx output.test.dx
check stdin '<stdin>' -
check labeled other.test.dx --stdin-file other.test.dx
check discovered output.test.dx .
