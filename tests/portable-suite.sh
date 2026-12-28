#!/usr/bin/env bash
# Counts starts of the compiler and guest while comparing a warm suite with independent runs.
set -euCo pipefail
unset DX_COMPILER CDPATH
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
echo 'Verified repeated test execution and selection after edits and cache damage'
