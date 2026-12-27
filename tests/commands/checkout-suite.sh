#!/usr/bin/env bash
# Checks portable saved suites, filter reuse and dependency edits with only a seed in lib.
set -euo pipefail
source "$(dirname -- "$0")/tool-checkout.sh"
cp "$compiler" lib/dx.wasm
unset DX_COMPILER
# An unavailable test host forces the fallback even for discovery with no arguments.
: >lib/test-host
cat >bin/node <<'NODE'
#!/bin/sh
case $1 in */tools/test.mjs) shift ;; *) exit 92 ;; esac
echo "$#"
for arg do printf '<%s>\n' "$arg"; done
NODE
chmod +x bin/node
PATH="$work/bin:$PATH" invoke 0 $'0\n' test
PATH="$work/bin:$PATH" invoke 0 $'3\n<--filter>\n<>\n<two words.test.dx>\n' test --filter '' 'two words.test.dx'
rm lib/test-host
if [[ $OSTYPE == darwin* ]] && type -P wasm-tools >/dev/null && type -P sha256sum >/dev/null; then
  block_node
else
  "$verified" && (( BASH_VERSINFO >= 5 )) || exit 0
fi
export DX_CACHE_DIR="$work/cache"
mkdir -p "$DX_CACHE_DIR/dx-test-v1"
printf untouched >"$DX_CACHE_DIR/dx-test-v1/marker"
cat >suite.test.dx <<'DX'
(import dep)
(test "compiled" (= (compile (dep/value)) 42))
(test "runtime" (= (dep/value) 42))
DX
change() {
  printf '(fn value [] i32/T %s)' "$1" >dep.dx
  touch -t 200001010000 dep.dx
}
passes() {
  invoke 0 "ok suite.test.dx · $1
1 passed, 0 failed, 0 file errors
" test --filter "$1" suite.test.dx
  [[ ! -s err ]] || exit 1
}
fails() {
  invoke 1 $'0 passed, 1 failed, 0 file errors\n' test --filter "$1" suite.test.dx
  grep -Fxq "suite.test.dx:$2: FAIL $1 (returned false)" err
  grep -Fxq '  expected: 42' err
  grep -Fxq '    actual: 43' err
}
change 42
listing=$'suite.test.dx:2:18 compiled\nsuite.test.dx:3:17 runtime\n'
invoke 0 "$listing" test --list suite.test.dx
invoke 0 "$listing" test --list suite.test.dx
invoke 0 $'suite.test.dx:3:17 runtime\n' test --compiler "$compiler" --list --filter runtime suite.test.dx
invoke 1 '' test --list --filter missing suite.test.dx
grep -Fxq 'No tests match "missing"' err
saved='./saved list.test.dx'
printf '%s\n' '(test "sum" true)' '(test "hidden" 0)' >"$saved"
touch -t 200001010000 "$saved"
invoke 1 '' test --list --filter sum "$saved"
grep -Fxq "$saved: saved list.test.dx:2:16: test expects bool/T, got i32/T" err
printf '%s\n' '(test "sum" true)' '(test "hidden" true)' >"$saved"
touch -t 200001010000 "$saved"
invoke 0 $'./saved list.test.dx:1:13 sum\n' test --list --filter sum "$saved"
[[ ! -s err ]] || exit 1
passes runtime
passes compiled
tables=$DX_CACHE_DIR/portable/dx-test-v1
files=("$tables"/*.wasm)
[[ ${#files[@]} == 2 ]] || exit 1
# Hard links preserve the original inodes if either filter unnecessarily republishes a table.
ln "${files[0]}" first
ln "${files[1]}" second
passes runtime
passes compiled
[[ first -ef ${files[0]} && second -ef ${files[1]} ]] || exit 1
change 43
fails runtime 3:17
fails compiled 2:18
change 42
invoke 0 $'ok suite.test.dx · compiled\nok suite.test.dx · runtime\n2 passed, 0 failed, 0 file errors\n' test suite.test.dx
[[ ! -s err ]] || exit 1
export DX_COMPILER=$compiler
passes runtime
change 43
fails runtime 3:17
[[ ! -e lib/test-host && ! -e lib/test-wrapper.wasm && ! -d $DX_CACHE_DIR/portable/dx-compiler-v1 ]] || exit 1
printf untouched | cmp - "$DX_CACHE_DIR/dx-test-v1/marker"
[[ $(ls -A "$DX_CACHE_DIR/dx-test-v1") == marker ]] || exit 1

# Preserve line numbers through CRLF and drop stale test tables when the reader changes.
unset DX_COMPILER
example() {
  printf '%s\r\n' '; Doubles a number.' '; @example' '; ```dx' \
    "; (test \"double\" (= (twice $1) 42))" '; ```' \
    '(fn twice [(x i32/T)] i32/T (+ x x))' '(test "ordinary" true)' >example.dx
  touch -t 200001010000 example.dx
}
both=$'ok example.dx · double\nok example.dx · ordinary\n2 passed, 0 failed, 0 file errors\n'
reader=tools/test-files.dx
touch -t 200001010000 "$reader"
example 21
listing=$'example.dx:4:18 double\nexample.dx:7:18 ordinary\n'
invoke 0 "$listing" test --list example.dx
invoke 0 $'example.dx:4:18 double\n' test --compiler "$compiler" --list --filter double example.dx
invoke 0 "$both" test example.dx
[[ ! -s err ]] || exit 1
example 22
invoke 1 $'ok example.dx · ordinary\n1 passed, 1 failed, 0 file errors\n' test example.dx
grep -Fxq 'example.dx:4:18: FAIL double (returned false)' err
grep -Fxq '    actual: 44' err
invoke 0 $'ok example.dx · ordinary\n1 passed, 0 failed, 0 file errors\n' test --filter ordinary example.dx
example 21
invoke 0 "$both" test example.dx
sed 's/(cli\/print expanded)/(cli\/print source  )/' "$repo/$reader" >"$reader"
touch -t 200001010000 "$reader"
# Listing expands examples inside the compiler independently of the execution helper.
invoke 0 "$listing" test --list example.dx
invoke 0 $'ok example.dx · ordinary\n1 passed, 0 failed, 0 file errors\n' test example.dx
cp "$repo/$reader" "$reader"
invoke 0 "$listing" test --list example.dx
invoke 0 "$both" test example.dx
invoke 0 "$both" test --compiler "$compiler" example.dx
[[ ! -e lib/test-files.wasm && ! -s err ]] || exit 1

# Walk overlapping roots once in argument order and refresh the list after edits.
mkdir -p group/sub
printf '%s\n' '(test "alpha" true)' >group/sub/a.test.dx
printf '%s\n' '(test "beta" true)' >group/b.test.dx
printf '%s\n' '(test "ignored" true)' >group/plain.dx
alpha=$'group/sub/a.test.dx:1:15 alpha\n'
beta=$'group/b.test.dx:1:14 beta\n'
invoke 0 "$beta$alpha" test --list group
invoke 0 "$alpha$beta" test --list group/sub group group/b.test.dx
invoke 0 "$beta" test --compiler "$compiler" --list --filter beta group
helpers=("$DX_CACHE_DIR"/dx-run-v1/*.wasm)
[[ -f ${helpers[0]} ]] || exit 1
mkdir originals
ln "${helpers[@]}" originals/
invoke 0 "$beta$alpha" test --compiler "$compiler" --list group
for file in "${helpers[@]}"; do [[ $file -ef originals/${file##*/} ]] || exit 1; done
touch -t 200001010000 group/sub/a.test.dx
invoke 0 "$alpha" test --list --filter alpha group
printf '%s\n' '(test "gamma" true)' >group/sub/a.test.dx
touch -t 200001010000 group/sub/a.test.dx
invoke 1 '' test --list --filter alpha group
grep -Fxq 'No tests match "alpha"' err
rm group/b.test.dx
invoke 0 $'group/sub/a.test.dx:1:15 gamma\n' test --list group
[[ ! -e lib/test-files.wasm && ! -s err ]] || exit 1

# Cross the parallel reader threshold and refresh one range beside a verified range.
export DX_CACHE_DIR="$work/batch cache"
mkdir batch
results= listings=
for ((index=0; index<32; index++)); do
  printf -v file 'batch/%02d.test.dx' "$index"
  printf '%s\n' '(test "one" true)' >"$file"
  results+="ok $file · one"$'\n'
  listings+="$file:1:13 one"$'\n'
done
file=batch/last.test.dx
printf '%s\n' '(test "one" true)' >"$file"
summary=$'33 passed, 0 failed, 0 file errors\n'
invoke 0 "${results}ok $file · one"$'\n'"$summary" test --jobs 2 batch
[[ ! -s err ]] || { cat err >&2; exit 1; }
cp -p "$file" original
printf '%s\n' '(test "two" true)' >"$file"
touch -r original "$file"
invoke 0 "$listings$file:1:13 two"$'\n' test --jobs 2 --list batch
[[ ! -s err ]] || { cat err >&2; exit 1; }
invoke 0 "${results}ok $file · two"$'\n'"$summary" test --jobs 2 batch
[[ ! -s err ]] || { cat err >&2; exit 1; }
