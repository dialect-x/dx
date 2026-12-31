#!/usr/bin/env bash
# Compares project diagnostics with fresh checks of individual callers.
set -euCo pipefail
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx project check.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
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
[[ ! -e 'my shop/src/new.dx' ]]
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
# The selected toolchain owns the standard namespace even when the grant starts at std.
"$dx" check --all "$repo/std" | grep -Eq '^[1-9][0-9]* checked, 0 errors, 0 skipped$'
"$dx" check --workspace "$repo" --all "$repo/std" | grep -Eq '^[1-9][0-9]* checked, 0 errors, 0 skipped$'
mkdir std
echo '(export/fn = [(x bool/T) (y bool/T)] bool/T true)' >std/bool.dx
expect_failure 1 --workspace . --all std
grep -Fq "$PWD/std/bool.dx:1:12: '=' is reserved" err
"$dx" check --all --stdin-file std/bool.dx std <<<'(fn answer [] i32/T 1)' | grep -Fx '1 checked, 0 errors, 0 skipped'
[[ ! -e $DX_CACHE_DIR.blocked ]]
