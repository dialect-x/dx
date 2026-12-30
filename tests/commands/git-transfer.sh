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
[[ ! -e ../delta/$shared_dir ]]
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

# A clean receiver has only the original export and the newer packages.
mkdir ../copy '../original files' ../empty
cp "$second"/{dx.lock,lib.dx} ../copy/
cp -R "$cache/." '../original files/'
cp -R "$second/$cache" ../later-files
tail -n 2 ../pins > ../new-pins
refuse_restore() {
  local why=$1
  shift
  check 1 fetch --locked "$@" ../copy
  grep -Fq "$why" ../err
  cmp ../copy/dx.lock ../later
  [[ ! -s ../out && ! -e ../copy/$cache && ! -e ../blocked/called ]]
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
[[ ! -s ../out && ! -e ../blocked/called ]]
cmp ../copy/dx.lock ../later
diff -r "$cache" '../original files'
diff -r "$second/$cache" ../later-files

# Verify every graph even when all the damaged files were counted in an earlier project or lock.
reject() {
  check 1 fetch --locked --plan --since-lock dx.lock . "$second"
  [[ ! -s ../out ]]
  grep -Fq "$second: " ../err
  grep -Fq "$1" ../err
  check 1 fetch --locked --export ../refused . "$second"
  grep -Fq "$1" ../err
  [[ ! -s ../out && ! -e ../refused ]]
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
[[ ! -e ../blocked/called ]]
