#!/usr/bin/env bash
# Counts starts of the compiler and guest while comparing a warm suite with independent runs.
set -euCo pipefail
unset DX_COMPILER CDPATH DX_TRACE_LIST
root=$(cd -P -- "$1" && pwd)
tests=$(cd -P -- "${BASH_SOURCE[0]%/*}" && pwd)
source "$tests/release-loop.sh"
page=$tests/../docs/guide/installation.md
source "$tests/../tools/scratch.sh"
work=$(scratch_directory portable-suite)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
mkdir bin 'my tests'
export DX_TEST_ENGINE=$(type -P wasmtime)
export DX_TEST_STARTS=$work/trace DX_CACHE_DIR="$work/cache"
cat >bin/wasmtime <<'SH'
#!/usr/bin/env bash
set -eu
case " $* " in
  *' test-list -- '*) if [[ -n ${DX_TRACE_LIST-} ]]; then echo list >>"$DX_TEST_STARTS"; fi ;;
  *' --entry '*' tests -- --table '*) echo build >>"$DX_TEST_STARTS" ;;
  *' --invoke run case.wat '*) echo run >>"$DX_TEST_STARTS" ;;
esac
exec "$DX_TEST_ENGINE" "$@"
SH
chmod +x bin/wasmtime
export PATH="$work/bin:$root:$PATH"
cd 'my tests'
release_example "$page" lisp 1 > original
release_example "$page" lisp 3 > pick.test.dx
change() {
  sed "s/42/$1/" original >| state.dx
  touch -t 200001010101 state.dx
}
verify() {
  local expected=$1 trace=$2 status=0 fresh=0
  shift 2
  : >| "$DX_TEST_STARTS"
  "$root/dx" test "$@" pick.test.dx >| out 2>| err || status=$?
  if [[ $status != "$expected" || $(cat "$DX_TEST_STARTS") != "$trace" ]]; then
    cat "$DX_TEST_STARTS" out err >&2
    exit 1
  fi
  DX_CACHE_DIR=$(mktemp -d "$work/empty-XXXXXXXX") DX_TEST_STARTS="$work/control" \
    "$root/dx" test --compiler "$root/lib/dx.wasm" "$@" pick.test.dx >| result 2>| errors || fresh=$?
  [[ $fresh == "$expected" ]] || exit 1
  cmp out result
  cmp err errors
}
change 42
verify 0 $'build\nrun' --filter 'first case'
verify 0 run --filter 'first case'
grep -Fxq first out
[[ ! -s err ]] || exit 1
verify 0 $'build\nrun\nrun'
grep -Fxq first out
grep -Fxq second err
verify 0 run --filter 'first case'
verify 0 $'run\nrun'
verify 0 $'build\nrun' --filter second
verify 0 run --filter second
verify 0 $'run\nrun'
# A failed test still runs again on the next invocation.
change 43
verify 1 $'build\nrun\nrun'
# A passing draft must build its own suite, then the failing saved table should still be warm.
: >| "$DX_TEST_STARTS"
DX_TRACE_LIST=1 "$root/dx" test --stdin-import state.dx . <original >|out 2>|err
printf '%s\n' list build run run | cmp - "$DX_TEST_STARTS"
grep -Fxq first out
grep -Fxq second err
verify 1 $'run\nrun'
change xx
verify 1 build --filter second
change 42
verify 0 $'build\nrun\nrun'
verify 0 $'run\nrun'
# Damage every slot so the next full and focused requests both need the compiler.
for file in "$DX_CACHE_DIR"/portable/dx-test-v1/*.{test,wasm}; do
  [[ -f $file ]] || continue
  printf 'damaged' >| "$file"
done
verify 0 $'build\nrun\nrun'
verify 0 $'build\nrun' --filter second
verify 0 $'run\nrun'
verify 0 run --filter second
# A verified listing covers every filter, even one matching no tests.
if [[ $OSTYPE == linux* ]] && (( BASH_VERSINFO[0] >= 4 )) && type -P sha256sum >/dev/null; then
  export DX_TRACE_LIST=1
  cat >|pick.test.dx <<'DX'
; @example
; ~~~dx
; (test "marked" (ready))
; ~~~
(fn ready [] bool/T true)
(test "plain" true)
DX
  # An input graph can reject another miss without starting the compiler.
  verify 1 list --list --affected state.dx
  verify 1 '' --list --affected state.dx
  printf 'state.dx\0' > changed-inputs
  verify 1 '' --list --affected0-from changed-inputs
  # The first request for matching tests must still check them.
  verify 0 list --list --filter marked
  printf 'state.dx\0pick.test.dx\0' >| changed-inputs
  verify 0 '' --list --affected0-from changed-inputs
  verify 0 '' --list
  printf '%s\n' 'pick.test.dx:3:18 marked' 'pick.test.dx:6:15 plain' | cmp - out
  verify 1 '' --list --filter 'no "match"'
  printf '%s\n' 'No tests match "no \"match\""' | cmp - err
  verify 0 $'list\nbuild\nrun\nrun' --jobs 1
  verify 0 $'run\nrun' --jobs 1
fi
echo 'Verified repeated test execution and selection after edits and cache damage'
