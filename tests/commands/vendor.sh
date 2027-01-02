#!/usr/bin/env bash
# Checks the checkout copies offline and exercises staging on an unrelated local registry.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/git-fixture.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx vendor XXXXXX")
trap 'rm -rf -- "$work"' EXIT
"$repo/dx" build ${compiler[@]+"${compiler[@]}"} "$repo/compiler/vendor.dx" -o "$work/vendor.wasm"
verify() {
  local root=$1
  shift
  wasmtime run -W gc=y,function-references=y,tail-call=y --dir "$root::." "$work/vendor.wasm" "$@"
}
verify "$repo/support" check
verify "$repo/examples/catalog/.deps" check
(
  cd "$repo/examples/catalog"
  # Discover only the example's own tests without granting access to sibling packages.
  "$repo/dx" test ${compiler[@]+"${compiler[@]}"} . | tail -1 | cmp - <(printf '1 passed, 0 failed, 0 file errors\n')
  cd .deps
  "$repo/dx" test ${compiler[@]+"${compiler[@]}"} --workspace . vendor
)

mkdir -p "$work/client/pins" "$work/origin/examples/nested/src" "$work/origin/palette"
(
  cd "$work/origin"
  fixture_git init -q
  printf '%s\n' '(library "drawing" (source "src") (expose panel))' >examples/nested/lib.dx
  printf '%s\n' '; Returns the panel width.' '(export/fn width [] i32/T 42)' >examples/nested/src/panel.dx
  printf '%s\n' '(library "palette" (expose color))' >palette/lib.dx
  printf '%s\n' '; Returns the ink color.' '(export/fn ink [] i32/T 1)' >palette/color.dx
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
printf '%s\n' '; Returns the panel width.' '(export/fn width [] i32/T 99)' >../origin/examples/nested/src/panel.dx
printf '%s\n' '; Returns the ink color.' '(export/fn ink [] i32/T 2)' >../origin/palette/color.dx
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
  local mode=$1 error=$2
  shift 2
  if verify . "$mode" "$@" >../out 2>../err || [[ -s ../out ]]; then exit 1; fi
  grep -Fq "$error" ../err || { cat ../err >&2; exit 1; }
}
printf '; extra\n' >vendor/drawing/extra.dx
reject_vendor check 'vendor/drawing/extra.dx: unexpected vendor entry'
mv vendor/drawing/extra.dx ../extra.dx
mv vendor/drawing/src/panel.dx ../original.dx
reject_vendor check 'vendor/drawing/src/panel.dx: not found'
cp ../extra.dx vendor/drawing/src/panel.dx
reject_vendor check 'Git dependency content differs from dx.lock'
reject_vendor export 'Git dependency content differs from dx.lock'
[[ ! -e export ]] || false
mv ../original.dx vendor/drawing/src/panel.dx

# Compare the vendored files with the locked export before restoring the nested source tree offline.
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

# Preserve a relative edge between siblings and share files covered by the root package.
mkdir -p "$work/tree/pins" "$work/registry/apps/demo" "$work/registry/ui/paint"
(
  cd "$work/registry"
  fixture_git init -q
  printf '%s\n' '(library "collection" (depend ui (path "apps/demo")))' >lib.dx
  printf '%s\n' '(library "screen" (depend ink (path "../../ui/paint")) (expose view))' >apps/demo/lib.dx
  printf '%s\n' '(import ink/color)' '; Returns the selected color.' \
    '(export/fn read [] i32/T (color/value))' >apps/demo/view.dx
  printf '%s\n' '(import view)' '(test "relative paint" (= (view/read) 42))' >apps/demo/view.test.dx
  printf '%s\n' '(library "paint" (expose color))' >ui/paint/lib.dx
  printf '%s\n' '; Returns the paint color.' '(export/fn value [] i32/T 42)' >ui/paint/color.dx
  fixture_git add .
  fixture_git commit -qm Collection
)
cd "$work/tree"
revision=$(git -C ../registry rev-parse HEAD)
printf '(library "root" (depend kit (git "../../registry" "%s")))\n' "$revision" >pins/lib.dx
check 0 fetch pins
check 0 fetch --locked --unpack-tree kit ../unpacked pins
check 0 fetch --locked --export ../full pins
cp pins/dx.lock ../tree.lock
reject_vendor stage 'expected check, stage or export' --repository-paths --repository-paths
[[ ! -e vendor ]] || false
verify . stage --repository-paths | cmp - <(printf 'Staged 3 libraries and 6 files\n')
diff -r ../unpacked vendor
mv ../registry ../offline
mv pins/_build ../installed
verify . check --repository-paths | cmp - <(printf 'Verified 3 libraries and 6 files\n')
reject_vendor check 'unexpected vendor entry'
check 0 check --workspace . --as-module vendor/apps/demo/view.dx
check 0 test --workspace . vendor/apps/demo/view.test.dx
grep -Fq '1 passed, 0 failed, 0 file errors' ../out
cp vendor/ui/paint/color.dx ../original-color
printf '; changed\n' >>vendor/ui/paint/color.dx
reject_vendor check 'Git dependency content differs from dx.lock' --repository-paths
reject_vendor export 'Git dependency content differs from dx.lock' --repository-paths
[[ ! -e export ]] || false
mv ../original-color vendor/ui/paint/color.dx
verify . export --repository-paths | cmp - <(printf 'Exported 3 libraries and 11 files\n')
diff -r ../full export
check 0 fetch --locked --from export pins
diff -r ../full pins/_build/dx-deps
cmp pins/dx.lock ../tree.lock

# A second repository with the same output paths must fail before any files appear.
mkdir -p ../other/ui/paint ../conflict/pins
(
  cd ../other
  fixture_git init -q
  printf '%s\n' '(library "alternate" (expose color))' >ui/paint/lib.dx
  cp ../offline/ui/paint/color.dx ui/paint/
  fixture_git add .
  fixture_git commit -qm Alternate
)
cd ../conflict
other=$(git -C ../other rev-parse HEAD)
cat >pins/lib.dx <<DX
(library "clash"
  (depend a (git "../../offline" "$revision" "ui/paint"))
  (depend b (git "../../other" "$other" "ui/paint")))
DX
check 0 fetch pins
for action in stage check export; do
  reject_vendor "$action" 'ambiguous vendor destination: vendor/ui/paint/' --repository-paths
  [[ ! -e vendor && ! -e export ]] || false
done
verify . stage
verify . check
diff -r ../offline/ui/paint vendor/paint
diff -r ../other/ui/paint vendor/alternate
