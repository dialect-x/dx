#!/usr/bin/env bash
# Compares project diagnostics with fresh checks of individual callers.
set -euCo pipefail
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx project check.XXXXXXXX")
source "$repo/tests/stdio-session.sh"
cd -P -- "$work"
export DX_CACHE_DIR="$PWD/cache"
mkdir -p 'my shop/src' common empty bin
for name in node git; do
  printf '%s\n' '#!/bin/sh' 'echo "$0" >> "$DX_CACHE_DIR.blocked"' 'exit 98' >"bin/$name"
  chmod +x "bin/$name"
done
export PATH="$PWD/bin:$PATH"
echo '(library "common" (expose price))' >common/lib.dx
echo '(export/fn cost [] i32/T 1)' >common/price.dx
echo '(library "shop" (source "src") (depend c (path "../common")))' >'my shop/lib.dx'
printf '%s\n' '(import c/price)' '(export/fn total [] i32/T (price/cost))' >'my shop/src/lib.dx'
printf '%s\n' '(import lib)' '(test "one" (= (lib/total) 1))' '(test "never runs" false)' >'my shop/src/order.test.dx'
printf '%s\n' '(import c/price)' '(fn main [] unit/T (do (+ 1 (price/cost)) (trap)))' >'my shop/src/main.dx'
for directory in .git .local _build node_modules target; do
  mkdir "my shop/$directory"
  echo '(' >"my shop/$directory/omit.dx"
done
echo '(' >broken.txt
ln -s ../broken.txt 'my shop/linked.dx'
dx="$repo/dx"
project=(--workspace . --all)
expect_failure() {
  local expected=$1 status=0
  shift
  "$dx" check "$@" >|out 2>|err || status=$?
  if [[ $status != "$expected" || -s out || ! -s err ]]; then cat out err >&2; exit 1; fi
}
"$dx" check --all | grep -Fx '4 checked, 0 errors, 0 skipped'
"$dx" check "${project[@]}" 'my shop/src' | grep -Fx '3 checked, 0 errors, 0 skipped'
# A source module named lib.dx must leave the neighboring suite visible in a proposed project.
mkdir -p .local/review
cp 'my shop/lib.dx' .local/review/lib.dx
"$dx" test --workspace . --candidate .local/review --filter one 'my shop' |
  grep -Fx 'ok my shop/src/order.test.dx · one'
# Report failed writes both for the project summary and a compiler inspection.
if [[ -c /dev/full ]]; then
  for kind in project bindings; do
    if [[ $kind == project ]]; then report=(check --all)
    else report=(bindings common/price.dx)
    fi
    status=0
    "$dx" "${report[@]}" >/dev/full 2>|err || status=$?
    [[ $status == 1 ]] || false
    printf 'stdout error 51\n' | cmp - err
  done
fi
# Preview the same rename from its declaration and from a caller in the sibling library.
"$dx" rename --all common/price.dx 1 12 charge >plan
"$dx" rename "${project[@]}" 'my shop/src/main.dx' --select '(atom price/cost)' charge | cmp - plan
"$dx" rename --all --stdin-file common/price.dx --offset 11 charge <common/price.dx | cmp - plan
grep -Fq '"definition":"common/price.dx:1:12","original":"cost","replacement":"charge","implicitWasmExport":true' plan
grep -Fq '"path":"common/price.dx","sha256":"76e64a2583b75def2fa34d21269b7a422e7c312918ca392331cc0fd643eae6b6","spans":[[11,15]]' plan
grep -Fq '"path":"my shop/src/lib.dx","sha256":"6c2a92c091f7222868e65f4c9fbba68edb154d56111d0c0ab03efec8ea60f525","spans":[[50,54]]' plan
grep -Fq '"path":"my shop/src/main.dx","sha256":"b04d1ebd62f37acbfa721e223933b895dd125535b97ef8c1d9bb08e98939143b","spans":[[52,56]]' plan
if grep -Fq 'order.test.dx' plan; then exit 1; fi
printf '%s\n' '(export/fn cost [] i32/T 1)' | cmp - common/price.dx
"$dx" rename --all --stdin-file common/price.dx --offset 11 charge <<<'(export/fn cost [] i32/T 2)' |
  grep -Fq '804809e9b872afdc13ce1cf674a5e5a301094c3668e13f6195d228fda5da6430'
rename_failure() {
  local status=0
  "$dx" rename "$@" >|out 2>|err || status=$?
  if [[ $status != 1 || -s out || ! -s err ]]; then cat out err >&2; exit 1; fi
}
rename_failure --workspace 'my shop' --all common/price.dx 1 12 charge
rename_failure --all --stdin-file 'my shop/linked.dx' 1 12 charge <<<'(export/fn cost [] i32/T 2)'
rename_failure --all --stdin-file 'my shop/_build/draft.dx' 1 12 charge <<<'(export/fn cost [] i32/T 2)'
rename_failure --all --stdin-file common/price.dx 1 12 charge <<<'(export/fn cost [] bool/T true)'
grep -Fq 'my shop/src/lib.dx' err
# The callers depend on the proposed edit through a sibling library in the grant.
edit='(export/fn cost [] bool/T true)'
for file in 'my shop/src/lib.dx' 'my shop/src/main.dx'; do
  expect_failure 1 --workspace . --find-library --stdin-import common/price.dx "$file" <<<"$edit"
  cat err >>expected
done
echo '3 checked, 2 errors, 0 skipped' >>expected
expect_failure 1 "${project[@]}" --stdin-file common/price.dx 'my shop' <<<"$edit"
cmp expected err
expect_failure 1 --all --stdin-file common/price.dx <<<'(export/fn cost [] i32/T true)'
printf '%s\n' "$PWD/common/price.dx:1:26: function result expects i32/T, got bool/T" \
  '4 checked, 1 error, 0 skipped' | cmp - err
grep -Fxq '(export/fn cost [] i32/T 1)' common/price.dx
# A fresh file can be checked before it exists, including when it imports a saved module.
"$dx" check --all --stdin-file 'my shop/src/new.dx' <<<'(import lib) (fn f [] i32/T (lib/total))' |
  grep -Fx '5 checked, 0 errors, 0 skipped'
[[ ! -e 'my shop/src/new.dx' ]] || false
expect_failure 1 --all --stdin-file 'my shop/lib.dx' <<<'(library "shop"'
grep -Fq 'my shop/lib.dx: manifest:1:1: unclosed delimiter' err
grep -Fxq '4 checked, 1 error, 0 skipped' err
echo stale >common/dx.lock
expect_failure 1 --all
grep -Fq 'common/dx.lock: remove stale dx.lock' err
grep -Fxq '4 checked, 1 error, 0 skipped' err
rm common/dx.lock
printf '\377' > invalid.dx
expect_failure 1 --all
grep -Fq 'invalid.dx: invalid UTF-8' err
grep -Fxq '4 checked, 1 error, 1 skipped' err
rm invalid.dx
"$dx" check --all | grep -Fx '4 checked, 0 errors, 0 skipped'
expect_failure 1 --all empty
grep -Fq 'no dX files found' err
expect_failure 1 --workspace common --all 'my shop'
grep -Fq 'inside the workspace' err
expect_failure 1 --all --stdin-file common/price.dx 'my shop' <<<"$edit"
grep -Fq 'inside the project workspace' err
expect_failure 1 --all --stdin-file 'my shop/linked.dx' <<<"$edit"
expect_failure 2 --all --stdin-file
expect_failure 2 --all --target greet
expect_failure 2 --all --stdio --stdin-file greeting.dx
# Read each answer before changing the next file so the worker has to notice disk edits itself.
start_timed_session 45 "$dx" check "${project[@]}" --stdio 'my shop'
request() {
  printf '%s\n' "$1" >&3
  expect_line "$2"
}
clean='{"ok":true,"checked":3,"reused":0,"skipped":0,"errors":[]}'
warm='{"ok":true,"checked":3,"reused":3,"skipped":0,"errors":[]}'
one=$(sed -n 1p expected)
two=$(sed -n 2p expected)
broken="{\"ok\":false,\"checked\":3,\"reused\":0,\"skipped\":0,\"errors\":[\"$one\",\"$two\"]}"
request check "$clean"
request check "$warm"
request 'check-entry "my shop/linked.dx" "()" ' \
  '{"ok":false,"diagnostic":"my shop/linked.dx: expected a regular file or a new entry"}'
request 'check-entry "../elsewhere.dx" "()" ' '{"ok":false,"diagnostic":"expected a relative .dx entry path"}'
request 'check-entry "missing/new.dx" "()" ' \
  '{"ok":false,"diagnostic":"missing/new.dx: expected an entry directory inside the session root"}'
request 'build' '{"ok":false,"diagnostic":"expected check or check-entry"}'
request check "$warm"
request "check-entry \"common/price.dx\" \"$edit\"" "$broken"
request check "$clean"
cp -p common/price.dx original
printf '%s\n' "$edit" >|common/price.dx
touch -r original common/price.dx
request check "$broken"
mv original common/price.dx
request check "$clean"
# Preserve the timestamp and length while changing a public name.
mv common/price.dx original
sed 's/cost/fare/' original >common/price.dx
touch -r original common/price.dx
expect_failure 1 "${project[@]}" 'my shop'
one=$(sed -n 1p err)
two=$(sed -n 2p err)
request check "{\"ok\":false,\"checked\":3,\"reused\":0,\"skipped\":0,\"errors\":[\"$one\",\"$two\"]}"
mv original common/price.dx
request check "$clean"
echo stale >'my shop/dx.lock'
expect_failure 1 "${project[@]}" 'my shop'
lock=$(sed -n 1p err)
request check "{\"ok\":false,\"checked\":3,\"reused\":0,\"skipped\":0,\"errors\":[\"$lock\"]}"
rm 'my shop/dx.lock'
request check "$clean"
printf '\377' >'my shop/src/invalid.dx'
expect_failure 1 "${project[@]}" 'my shop'
unreadable=$(sed -n 1p err)
request check "{\"ok\":false,\"checked\":3,\"reused\":3,\"skipped\":1,\"errors\":[\"$unreadable\"]}"
rm 'my shop/src/invalid.dx'
request check "$warm"
request 'check-entry "my shop/src/extra.dx" "(fn one [] i32/T 1)"' \
  '{"ok":true,"checked":4,"reused":3,"skipped":0,"errors":[]}'
[[ ! -e 'my shop/src/extra.dx' ]] || false
request check "$warm"
# The sibling appeared in the last graph but neither caller needs it any more.
echo '(export/fn total [] i32/T 1)' >|'my shop/src/lib.dx'
echo '(fn main [] unit/T ())' >|'my shop/src/main.dx'
request "check-entry \"common/price.dx\" \"$edit\"" \
  '{"ok":false,"checked":3,"reused":0,"skipped":0,"errors":["common/price.dx: not an input of the selected project"]}'
request check "$warm"
stop_session
# The selected toolchain owns the standard namespace even when the grant starts at std.
"$dx" check --all "$repo/std" | grep -Eq '^[1-9][0-9]* checked, 0 errors, 0 skipped$'
"$dx" check --workspace "$repo" --all "$repo/std" | grep -Eq '^[1-9][0-9]* checked, 0 errors, 0 skipped$'
mkdir std
echo '(export/fn = [(x bool/T) (y bool/T)] bool/T true)' >std/bool.dx
expect_failure 1 --workspace . --all std
grep -Fq "$PWD/std/bool.dx:1:12: '=' is reserved" err
"$dx" check --all --stdin-file std/bool.dx std <<<'(fn answer [] i32/T 1)' | grep -Fx '1 checked, 0 errors, 0 skipped'
[[ ! -e $DX_CACHE_DIR.blocked ]] || false
