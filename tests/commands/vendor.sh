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

mkdir -p "$work/client/pins" "$work/origin/examples/nested/src" "$work/origin/palette"
(
  cd "$work/origin"
  fixture_git init -q
  printf '%s\n' '(library "drawing" (source "src") (expose panel))' >examples/nested/lib.dx
  printf '%s\n' '; Returns the panel width.' '(fn width [] i32/T 42)' >examples/nested/src/panel.dx
  printf '%s\n' '(library "palette" (expose color))' >palette/lib.dx
  printf '%s\n' '; Returns the ink color.' '(fn ink [] i32/T 1)' >palette/color.dx
  fixture_git add .
  fixture_git commit -qm Source
)
commit=$(git -C "$work/origin" rev-parse HEAD)
cd "$work/client"
pin_palette() {
  cat >pins/lib.dx <<DX
(library "inputs"
  (depend ui (git "../../origin" "$commit" "examples/nested"))
  (depend paint (git "../../origin" "$1" "palette")))
DX
}
pin_palette "$commit"
check 0 fetch pins
verify . stage
diff -r ../origin/examples/nested vendor/drawing
diff -r ../origin/palette vendor/palette

# Change both libraries upstream and review only the new palette.
mv vendor ../prior
cp pins/dx.lock ../accepted.lock
printf '%s\n' '; Returns the panel width.' '(fn width [] i32/T 99)' >../origin/examples/nested/src/panel.dx
printf '%s\n' '; Returns the ink color.' '(fn ink [] i32/T 2)' >../origin/palette/color.dx
fixture_git -C ../origin commit -qam Update
pin_palette "$(git -C ../origin rev-parse HEAD)"
check 0 fetch --print-lock pins
mv ../out ../candidate.lock
cmp ../accepted.lock pins/dx.lock
mv ../origin ../gone
check 0 deps --compare-lock pins/dx.lock --candidate ../candidate.lock --files pins
grep -F '(package "' ../out | cmp - <(printf '%s\n' '  (package "palette"')
grep -Fq '(modified "color.dx")' ../out
check 0 fetch --accept-lock ../candidate.lock pins
cmp ../candidate.lock pins/dx.lock
verify . stage
diff -r ../prior/drawing vendor/drawing
diff -r ../gone/palette vendor/palette
check 0 fetch --locked --export ../expected pins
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
reject_vendor export 'Git dependency content differs from dx.lock'
[[ ! -e export ]]
mv ../original.dx vendor/drawing/src/panel.dx

# Only vendored bytes and pins remain. Compare with the locked export,
# then restore the nested source tree for an offline consumer.
cp -R pins ../inputs
verify . export
diff -r ../expected export
reject_vendor export 'cannot create a new export directory'
diff -r ../expected export
diff -r ../inputs pins
diff -r ../prior/drawing vendor/drawing
diff -r ../gone/palette vendor/palette
check 0 fetch --locked --from export pins
cmp pins/dx.lock ../candidate.lock
diff -r ../expected pins/_build/dx-deps
mv pins/_build ../restored
mv ../cache pins/_build
reject_vendor stage 'cannot create a new vendor directory'
verify . check
