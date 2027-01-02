#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/git-fixture.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx transfer XXXXXX")
trap 'rm -rf -- "$work"' EXIT
mkdir "$work"/{first,shared,reader,blocked} "$work/second app"
cd "$work/first"
second='../second app'

# Two revisions of a reader use the same data, including its original UTF-8 and CRLF bytes.
fixture_git -C ../shared init -q
echo '(library "shared" (expose api))' > ../shared/lib.dx
mkdir ../shared/share
printf '{"label":"🍎"}\r\n' > ../shared/share/fruit.json
printf '(import "share/fruit.json" :as fruit) (export/fn value [] text/T (fruit/label))\r\n' > ../shared/api.dx
fixture_git -C ../shared add .
fixture_git -C ../shared commit -qm Shared
shared=$(fixture_git -C ../shared rev-parse HEAD)
fixture_git -C ../reader init -q
echo "(library \"reader\" (depend data (git \"../shared\" \"$shared\")) (expose api))" > ../reader/lib.dx
prepare() {
  printf '(import data/api) (export/fn read [] text/T (api/value))\n; Revision %s.\n' "$1" > ../reader/api.dx
  fixture_git -C ../reader add .
  fixture_git -C ../reader commit -qm "Reader $1"
  revision=$(fixture_git -C ../reader rev-parse HEAD)
  echo "(library \"app\" (allow-git \"../shared\") (depend r (git \"../reader\" \"$revision\")))" > "$2/lib.dx"
  check 0 fetch "$2"
  printf 'reader %s\nshared %s\n' "$revision" "$shared" >> ../pins
}
prepare 1 .
prepare 2 "$second"
cp dx.lock ../base
cp "$second/dx.lock" ../later
printf '%s\n' '#!/bin/sh' 'touch "${0%/*}/called"' 'exit 91' > ../blocked/git
chmod +x ../blocked/git
export PATH="$work/blocked:$PATH"
cache=_build/dx-deps
total=0
for path in "$cache"/* "$second/$cache"/*; do
  if [[ -d "$cache/${path##*/}" && -d "$second/$cache/${path##*/}" ]]; then shared_dir=${path##*/}; fi
  total=$((total + $(cat "$path"/*.dx | wc -c)))
  if [[ -e $path/share/fruit.json ]]; then
    cmp "$path/share/fruit.json" ../shared/share/fruit.json
    total=$((total + $(wc -c < "$path/share/fruit.json")))
  fi
done
unique=$((total - $(cat "$cache/$shared_dir"/*.dx "$cache/$shared_dir/share/fruit.json" | wc -c)))
check 0 fetch --locked --plan . "$second"
grep -Fq '"requested":{"snapshots":4,"files":10,"bytes":'"$total"'},"transfer":{"snapshots":3,"files":7,"bytes":'"$unique"'}' ../out
grep -Fq '"path":"../second app","name":"app"' ../out
cp ../out ../plan
check 0 fetch --workspace .. --locked --plan . "$second"
cmp ../plan ../out
check 0 fetch --locked --export ../combined . "$second"
cmp ../out ../pins
check 0 fetch --locked --plan --since-lock - . "$second" < dx.lock
grep -Fq '"transfer":{"snapshots":1,"files":2,' ../out
check 0 fetch --workspace .. --locked --export ../delta --since-lock dx.lock . "$second"
cmp ../out ../pins
[[ ! -e ../delta/$shared_dir ]] || false
cp -R "$cache" ../expected
for path in "$second/$cache"/*; do
  if [[ ${path##*/} != "$shared_dir" ]]; then
    cp -R "$path" ../expected/
    diff -r "$path" "../delta/${path##*/}"
  fi
done
diff -r ../expected ../combined
check 2 fetch --locked --plan --export ../refused
check 2 fetch --locked --plan . --since-lock dx.lock
check 2 fetch --locked . "$second"
check 1 fetch --workspace . --locked --export ../refused . "$second"

# Unpack by direct nickname into the requested directory without exposing cache keys.
check 0 fetch --workspace .. --locked --unpack r '../one package' "$second"
printf 'reader %s\n' "$revision" | cmp - ../out
diff -r '../one package' ../delta/*
# The reader depends on a different repository, which stays out of its tree.
check 0 fetch --locked --unpack-tree r '../one tree' "$second"
printf 'reader %s\n' "$revision" | cmp - ../out
diff -r '../one package' '../one tree'
check 2 fetch --unpack-tree r ../refused
check 2 fetch --locked --unpack-tree r
check 2 fetch --locked --unpack-tree r ../refused . "$second"
check 1 fetch --locked --unpack-tree shared ../refused
[[ ! -e ../refused ]] || exit 1
echo changed > '../one package/api.dx'
for path in ../delta/*; do diff -r "$path" "$second/$cache/${path##*/}"; done
check 1 fetch --locked --unpack r '../one package'
grep -Fq 'Expected a new snapshot directory' ../err
grep -Fxq changed '../one package/api.dx'
ln -s 'missing destination' ../link
check 1 fetch --locked --unpack r ../link
[[ -L ../link && ! -e '../missing destination' ]] || exit 1
check 2 fetch --unpack r ../refused
check 2 fetch --locked --unpack
check 2 fetch --locked --unpack r
check 2 fetch --locked --unpack r ../refused . "$second"
check 2 fetch --locked --unpack r ../refused --plan
check 2 fetch --locked --unpack r ../refused --since-lock dx.lock
check 2 fetch --locked --plan --unpack r ../refused
check 2 fetch --locked --unpack r --export
for name in reader data shared; do
  check 1 fetch --locked --unpack "$name" ../refused
  grep -Fqx "Expected a direct Git dependency named $name." ../err
  [[ ! -s ../out && ! -e ../refused ]] || exit 1
done
mkdir draft
printf '%s\n' '(library "draft")' > draft/lib.dx
sed 's/(library "app"/(library "app" (depend local (path "draft"))/' lib.dx > ../with-draft
cp lib.dx ../saved-manifest
mv ../with-draft lib.dx
check 1 fetch --locked --unpack local ../refused
grep -Fqx 'Expected a direct Git dependency named local.' ../err
mv ../saved-manifest lib.dx
cmp dx.lock ../base
cmp "$second/dx.lock" ../later
[[ ! -s ../out && ! -e ../refused && ! -e ../blocked/called ]] || exit 1

# A clean receiver has only the original export and the newer packages.
mkdir ../copy '../original files' ../empty
cp "$second"/{dx.lock,lib.dx} ../copy/
cp -R "$cache/." '../original files/'
cp -R "$second/$cache" ../later-files
tail -n 2 ../pins > ../new-pins

# The updated manifest can travel with a proposal while both sides retain their accepted locks.
check 0 fetch --locked --plan --since-lock dx.lock "$second"
cp ../out ../one-plan
mv "$second/dx.lock" '../proposed lock'
cp ../base "$second/dx.lock"
check 0 fetch --workspace .. --locked --plan --candidate - --since-lock dx.lock "$second" < '../proposed lock'
cmp ../one-plan ../out
check 0 fetch --locked --export ../changes --since-lock - --candidate '../proposed lock' "$second" < dx.lock
cmp ../out ../new-pins
diff -r ../delta ../changes
check 0 fetch --locked --export ../whole --candidate '../proposed lock' "$second"
cmp ../out ../new-pins
diff -r ../later-files ../whole
check 2 fetch --locked --plan --candidate ../later --candidate ../later
check 2 fetch --locked --plan --candidate ../later . "$second"
check 2 fetch --locked --plan --candidate - --since-lock -
check 2 fetch --locked --export ../refused --since-lock - --candidate -
check 2 fetch --locked --from ../changes --since-lock dx.lock
check 2 fetch --locked --from ../changes --candidate
check 1 fetch --locked --export ../refused --candidate ../base "$second"
[[ ! -s ../out && ! -e ../refused ]] || false
printf '\377' | check 1 fetch --locked --plan --candidate - "$second"
grep -Fq 'candidate dx.lock:' ../err
cmp "$second/dx.lock" ../base
mv '../proposed lock' "$second/dx.lock"

mkdir ../review
cp "$second/lib.dx" ../review/
cp ../base ../review/dx.lock
check 1 fetch --locked --from ../whole --candidate ../base ../review
[[ ! -s ../out && ! -e ../review/$cache ]] || false
check 1 fetch --locked --from ../changes --candidate ../later ../review
[[ ! -s ../out && ! -e ../review/$cache ]] || false
cmp ../review/dx.lock ../base
check 0 fetch --workspace .. --locked --from ../changes --from '../original files' --candidate - ../review < ../later
cmp ../out ../new-pins
diff -r ../later-files "../review/$cache"
cmp ../review/dx.lock ../base
mv ../review/dx.lock ../review/accepted
check 0 fetch --locked --from ../empty --candidate ../later ../review
cmp ../out ../new-pins
[[ ! -e ../review/dx.lock && ! -e ../blocked/called ]] || false
check 0 fetch --accept-lock ../later ../review
cmp ../review/dx.lock ../later

# Send one changed snapshot without adopting the new root at either project.
proposal='../change request'
mkdir "$proposal" ../sender ../recipient
cp "$second/lib.dx" "$proposal/lib.dx"
cp lib.dx dx.lock ../sender/
cp lib.dx dx.lock ../recipient/
check 1 fetch --locked --plan --candidate "$proposal" ../sender
grep -Fq 'requires dx.lock in the proposal' ../err
cmp /dev/null ../out
cp ../later "$proposal/dx.lock"
check 2 fetch --locked --plan --candidate "$proposal" ../sender ../recipient
check 0 fetch --locked --from '../original files' ../sender
check 0 fetch --locked --from ../later-files --candidate "$proposal" ../sender
check 0 fetch --workspace .. --locked --plan --candidate "$proposal" --since-lock - ../sender < dx.lock
grep -Fq '"transfer":{"snapshots":1,"files":2,' ../out
cp ../out ../side-plan
check 0 fetch --locked --export "$proposal/snapshots" --since-lock - --candidate "$proposal" ../sender < dx.lock
cmp ../out ../new-pins
diff -r ../delta "$proposal/snapshots"
cmp lib.dx ../sender/lib.dx
cmp dx.lock ../sender/dx.lock

# The receiver cannot use a repository grant that exists only in the live manifest.
sed 's/(allow-git "..\/shared")//' "$proposal/lib.dx" > ../no-permission
cp ../no-permission "$proposal/lib.dx"
check 1 fetch --locked --from ../combined --candidate "$proposal" ../recipient
grep -Fq 'not allowed by root' ../err
[[ ! -s ../out && ! -e ../recipient/$cache ]] || exit 1
cp "$second/lib.dx" "$proposal/lib.dx"
check 0 fetch --workspace .. --locked --from "$proposal/snapshots" --from '../original files' \
  --candidate "$proposal" ../recipient
cmp ../out ../new-pins
diff -r ../later-files "../recipient/$cache"
check 0 fetch --locked --unpack r ../new-reader --candidate "$proposal" ../recipient
diff -r '../one tree' ../new-reader
check 0 fetch --locked --unpack-tree r ../new-tree --candidate "$proposal" ../recipient
diff -r ../new-reader ../new-tree
check 0 fetch --locked --from '../original files' ../recipient
check 0 fetch --locked --unpack r ../original-reader ../recipient
grep -Fq 'Revision 1.' ../original-reader/api.dx
grep -Fq 'Revision 2.' ../new-reader/api.dx
cmp lib.dx ../recipient/lib.dx
cmp dx.lock ../recipient/dx.lock
cmp "$proposal/lib.dx" "$second/lib.dx"
cmp "$proposal/dx.lock" ../later
cp "$proposal/lib.dx" ../sender/lib.dx
check 0 fetch --accept-lock "$proposal/dx.lock" ../sender
check 0 fetch --workspace .. --locked --plan --since-lock dx.lock ../sender
cmp ../out ../side-plan
[[ ! -e ../blocked/called ]] || exit 1

refuse_restore() {
  local why=$1
  shift
  check 1 fetch --locked "$@" ../copy
  grep -Fq "$why" ../err
  cmp ../copy/dx.lock ../later
  [[ ! -s ../out && ! -e ../copy/$cache && ! -e ../blocked/called ]] || false
}
check 2 fetch --locked --from ../delta --from
check 2 fetch --locked --from ../delta --from --plan
refuse_restore 'Expected a snapshot directory' --from ../combined --from ../absent
refuse_restore 'locked library' --from ../empty --from ../delta
# A missing directory can fall through, but a partial, damaged or linked one cannot.
mkdir "../empty/$shared_dir"
refuse_restore 'invalid snapshot file' --from ../delta --from ../empty --from '../original files'
rmdir "../empty/$shared_dir"
ln -s "../combined/$shared_dir" "../empty/$shared_dir"
refuse_restore 'invalid snapshot directory' --from ../empty --from ../combined
rm "../empty/$shared_dir"
cp -R "$cache/$shared_dir" "../empty/$shared_dir"
echo broken > "../empty/$shared_dir/api.dx"
refuse_restore 'content differs from dx.lock' --from ../empty --from ../combined
check 0 fetch --workspace .. --locked --from '../original files' --from ../delta --from ../empty ../copy
cmp ../out ../new-pins
diff -r ../later-files "../copy/$cache"
check 0 fetch --locked --from ../empty --from ../delta ../copy
cmp ../out ../new-pins
echo edited > "../copy/$cache/$shared_dir/api.dx"
check 1 fetch --locked --from ../combined --from ../delta ../copy
grep -Fq 'content differs from dx.lock' ../err
[[ ! -s ../out && ! -e ../blocked/called ]] || false
cmp ../copy/dx.lock ../later
diff -r "$cache" '../original files'
diff -r "$second/$cache" ../later-files

# Verify every graph even when all the damaged files were counted in an earlier project or lock.
reject() {
  check 1 fetch --locked --plan --since-lock dx.lock . "$second"
  [[ ! -s ../out ]] || false
  grep -Fq "$second: " ../err
  grep -Fq "$1" ../err
  check 1 fetch --locked --export ../refused . "$second"
  grep -Fq "$1" ../err
  [[ ! -s ../out && ! -e ../refused ]] || false
  # A single dependency export still verifies the other packages and their grants.
  check 1 fetch --locked --unpack-tree r ../refused "$second"
  grep -Fq "$1" ../err
  [[ ! -s ../out && ! -e ../refused ]] || exit 1
  check 1 fetch --locked --unpack r ../refused "$second"
  grep -Fq "$1" ../err
  [[ ! -s ../out && ! -e ../refused ]] || exit 1
  if compgen -G '../.dx-export-*'; then exit 1; fi
}
echo broken > "$second/$cache/$shared_dir/share/fruit.json"
reject 'content differs from dx.lock'
cp "$cache/$shared_dir/share/fruit.json" "$second/$cache/$shared_dir/share/fruit.json"
sed 's/(allow-git "..\/shared")//' "$second/lib.dx" > ../no-grant
mv ../no-grant "$second/lib.dx"
reject 'not allowed by root'
cmp dx.lock ../base
cmp "$second/dx.lock" ../later
[[ ! -e ../blocked/called ]] || false
