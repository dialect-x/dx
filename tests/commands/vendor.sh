#!/usr/bin/env bash
# Checks the checkout copies offline and exercises staging on an unrelated local registry.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/git-fixture.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx vendor XXXXXX")
trap 'rm -rf -- "$work"' EXIT
"$repo/dx" build ${compiler[@]+"${compiler[@]}"} "$repo/compiler/vendor.dx" -o "$work/vendor.wasm"
verify() {
  wasmtime run -W gc=y,function-references=y,tail-call=y --dir "$1::." "$work/vendor.wasm" "$2"
}
verify "$repo/support" check

mkdir -p "$work/client/pins" "$work/origin/examples/nested/src"
(
  cd "$work/origin"
  fixture_git init -q
  printf '%s\n' '(library "drawing" (source "src") (expose panel))' >examples/nested/lib.dx
  printf '%s\n' '(fn width [] i32/T 42)' >examples/nested/src/panel.dx
  fixture_git add .
  fixture_git commit -qm Source
)
commit=$(git -C "$work/origin" rev-parse HEAD)
cd "$work/client"
printf '(library "inputs" (depend ui (git "../../origin" "%s" "examples/nested")))\n' "$commit" >pins/lib.dx
check 0 fetch pins
verify . stage
diff -r ../origin/examples/nested vendor/drawing
mv ../origin ../gone
mv pins/_build ../cache
verify . check

reject_vendor() {
  if verify . "$1" >../out 2>../err || [[ -s ../out ]]; then exit 1; fi
  grep -Fq "$2" ../err || { cat ../err >&2; exit 1; }
}
printf '; extra\n' >vendor/drawing/extra.dx
reject_vendor check 'vendor/drawing/extra.dx: unexpected vendor entry'
mv vendor/drawing/extra.dx ../extra.dx
mv vendor/drawing/src/panel.dx ../original.dx
reject_vendor check 'vendor/drawing/src/panel.dx: not found'
cp ../extra.dx vendor/drawing/src/panel.dx
reject_vendor check 'Git dependency content differs from dx.lock'
mv ../original.dx vendor/drawing/src/panel.dx
mv ../cache pins/_build
reject_vendor stage 'cannot create a new vendor directory'
verify . check
