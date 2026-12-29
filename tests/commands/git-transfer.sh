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
printf '(fn value [] text/T "🍎")\r\n' > ../shared/api.dx
fixture_git -C ../shared add .
fixture_git -C ../shared commit -qm Shared
shared=$(fixture_git -C ../shared rev-parse HEAD)
fixture_git -C ../reader init -q
echo "(library \"reader\" (depend data (git \"../shared\" \"$shared\")) (expose api))" > ../reader/lib.dx
prepare() {
  printf '(import data/api) (fn read [] text/T (api/value))\n; Revision %s.\n' "$1" > ../reader/api.dx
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
done
unique=$((total - $(cat "$cache/$shared_dir"/*.dx | wc -c)))
check 0 fetch --locked --plan . "$second"
grep -Fq '"requested":{"snapshots":4,"files":8,"bytes":'"$total"'},"transfer":{"snapshots":3,"files":6,"bytes":'"$unique"'}' ../out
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
echo broken > "$second/$cache/$shared_dir/api.dx"
reject 'content differs from dx.lock'
cp "$cache/$shared_dir/api.dx" "$second/$cache/$shared_dir/api.dx"
sed 's/(allow-git "..\/shared")//' "$second/lib.dx" > ../no-grant
mv ../no-grant "$second/lib.dx"
reject 'not allowed by root'
cmp dx.lock ../base
cmp "$second/dx.lock" ../later
[[ ! -e ../blocked/called ]]
