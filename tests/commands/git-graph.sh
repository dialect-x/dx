#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/git-fixture.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx git graph XXXXXX")
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/client" "$work/repos"
cd "$work/client"
repos=$PWD/../repos
entry=$PWD/main.dx

snapshot() (
  set -e
  cd "$repos/$1"
  fixture_git init -q
  printf '(library "%s" (expose api) %s)' "$1" "$2" > lib.dx
  printf %s "$3" > api.dx
  fixture_git add .
  fixture_git commit -qm Snapshot
  fixture_git rev-parse HEAD
)

depend() {
  printf '(depend %s (git "%s" "%s"))' "$@"
}

plan() {
  printf '(library "app" %s%s%s)' "${2-$allow}" \
    "$(depend factory ../repos/left "${3-$left}")" "$(depend view ../repos/right "$1")" > lib.dx
}

mkdir "$repos"/{common,left,right}
printf '{"row":0}' > "$repos/common/labels.json"
printf 'title\nshared\n' > "$repos/common/names.csv"
item='(import "labels.json" :as cfg) (import "names.csv" :as labels) (export/struct/opaque T [(v text/T)]) '
item+='(export/fn make [] T (new T (immutable-array/get (labels/title) (cfg/row)))) (export/fn read [(x T)] text/T (get x v))'
shared=$(snapshot common '' "$item")
printf 'title\nchanged\n' > "$repos/common/names.csv"
other=$(GIT_AUTHOR_DATE=2001-01-01T00:00:00Z GIT_COMMITTER_DATE=2001-01-01T00:00:00Z snapshot common '' "$item")
[[ $(fixture_git -C "$repos/common" log -1 --format=%at,%ct "$other") == 978307200,978307200 ]] || false
factory='(import model/api :as i) (export/fn make [] i/T (i/make))'
reader='(import data/api :as d) (export/fn read [(x d/T)] text/T (d/read x))'
left=$(snapshot left "$(depend model ../common "$shared")" "$factory")
right=$(snapshot right "$(depend data ../common/ "$shared")" "$reader")
allow='(allow-git "../repos/common")'
printf %s '(import std/cli) (import factory/api :as f) (import view/api :as v) (fn main [] unit/T (cli/println (v/read (f/make))))' > main.dx
plan "$right" ''
cp lib.dx '../accepted lib.dx'
check 1 fetch
grep -Fq 'not allowed by root: ../repos/common' ../err
plan "$right"
check 1 fetch --locked
grep -Fq 'requires dx.lock' ../err
check 0 fetch
printf 'common %s\nleft %s\nright %s\n' "$shared" "$left" "$right" | cmp - ../out
cp dx.lock ../original

# Independently parse the lock and prepare a single changed dependency edge.
digest=$(python3 -I - "$shared" <<'PY'
import json
import pathlib
import sys

graph = json.loads(pathlib.Path('dx.lock').read_bytes())
libs = graph['libraries']
assert graph['roots'] == {'factory': 'left', 'view': 'right'}
assert list(libs) == ['common', 'left', 'right']
assert libs['left']['dependencies'] == {'model': 'common'}
assert libs['right']['dependencies'] == {'data': 'common'}
common = libs['common']
assert common['repository'] == '../repos/common'
assert common['commit'] == sys.argv[1]
assert common['files'] == ['api.dx', 'labels.json', 'lib.dx', 'names.csv']
assert libs['left']['files'] == libs['right']['files'] == ['api.dx', 'lib.dx']
libs['left']['dependencies']['model'] = 'right'
pathlib.Path('../altered').write_text(json.dumps(graph, separators=(',', ':')))
print(common['digest'])
PY
)
cache=_build/dx-deps
rm -r "$cache"
check 0 fetch --locked
cmp dx.lock ../original
# Fresh Git data must not hide a changed file in an existing snapshot.
printf 'title\nchanged\n' > "$cache/$digest/names.csv"
check 1 fetch --locked
grep -Fq 'differs from dx.lock' ../err
[[ ! -s ../out ]] || false
cmp dx.lock ../original
printf 'title\nchanged\n' | cmp - "$cache/$digest/names.csv"
printf 'title\nshared\n' > "$cache/$digest/names.csv"
# An earlier project pinned only the leaf under a different nickname.
mkdir ../earlier
printf '(library "app" %s)' "$(depend tables ../repos/common "$shared")" > ../earlier/lib.dx
check 0 fetch ../earlier
cp ../earlier/dx.lock '../previous lock'
mv ../repos ../offline
check 0 run "$entry"
printf 'shared\n' | cmp - ../out
check 0 deps --json
python3 -I -c 'import json, sys
assert [lib["name"] for lib in json.load(sys.stdin)["libraries"]] == ["app", "common", "left", "right"]' < ../out
# Compare offline and refuse a missing transitive snapshot even when the locks are identical.
mkdir ../blocked
printf '%s\n' '#!/bin/sh' 'touch "${0%/*}/called"' 'exit 91' > ../blocked/git
chmod +x ../blocked/git
PATH="$work/blocked:$PATH" check 0 deps --compare-lock ../original
printf '(lock-changes)\n' | cmp - ../out

# A removed root may leave a shared package reachable through another nickname.
(
  export PATH="$work/blocked:$PATH"
  draft='../keep right'
  check 2 fetch --prepare-update "$draft" --offline
  check 0 fetch --prepare-update "$draft" --remove factory
  check 2 fetch --resolve-update "$draft" --offline --offline
  check 2 fetch --accept-update "$draft" --offline
  cmp dx.lock "$draft/dx.lock"
  # Removing the last grant for a retained package must still fail.
  printf '(library "app" %s)' "$(depend view ../repos/right "$right")" > "$draft/lib.dx"
  check 1 fetch --resolve-update "$draft" --offline
  grep -Fq 'not allowed by root' ../err
  cmp "$draft/dx.lock" ../original
  printf '(library "app" %s%s)' "$allow" "$(depend view ../repos/right "$right")" > "$draft/lib.dx"
  printf 'title\nchanged\n' > "$cache/$digest/names.csv"
  check 1 fetch --resolve-update "$draft" --offline
  grep -Fq 'differs from dx.lock' ../err
  cmp "$draft/dx.lock" ../original
  printf 'title\nshared\n' > "$cache/$digest/names.csv"
  check 0 fetch --resolve-update "$draft" --offline
  [[ ! -s ../out ]] || false
  check 0 check --all --candidate ../original
  grep -Fxq '1 checked, 0 errors, 0 skipped' ../out
  check 0 check --candidate - --all < dx.lock
  grep -Fxq '1 checked, 0 errors, 0 skipped' ../out
  check 1 check --all --candidate - < '../previous lock'
  grep -Fq 'candidate lock:' ../err
  check 1 check --all --candidate "$draft"
  grep -Fq 'factory/api.dx: not found' ../err
  printf 'title\nchanged\n' > "$cache/$digest/names.csv"
  check 1 check --all --candidate "$draft" --stdin-file main.dx <<<'(fn main [] unit/T (trap))'
  grep -Fq 'differs from dx.lock' ../err
  cmp dx.lock ../original
  printf 'title\nshared\n' > "$cache/$digest/names.csv"
  check 0 check --all --candidate "$draft" --stdin-file main.dx <<<'(fn main [] unit/T (trap))'
  grep -Fxq '1 checked, 0 errors, 0 skipped' ../out
  check 0 deps --candidate "$draft"
  grep -Fq '(depend "data" "common")' ../out
  if grep -Fq '"left"' ../out; then exit 1; fi
  check 0 deps --compare-lock --candidate "$draft"
  grep -Fq '"left"' ../out
  if grep -Fq '(package "common"' ../out; then exit 1; fi
  check 0 deps --json --why common
  cp ../out ../routes
  check 0 deps --candidate "$draft" --why common --json
  python3 -I - "$shared" "$digest" <<'PY'
import json
import pathlib
import sys

def reasons(name):
    report = json.loads(pathlib.Path(name).read_bytes())
    assert report["why"] == "common" and report["root"] == "app"
    rows = report["libraries"]
    pin = rows[1]["git"]
    assert pin["commit"] == sys.argv[1] and pin["digest"] == sys.argv[2]
    return [(row["name"], row["dependencies"]) for row in rows]

assert reasons("../routes") == [
    ("app", {"factory": "left", "view": "right"}),
    ("common", {}), ("left", {"model": "common"}), ("right", {"data": "common"})]
assert reasons("../out") == [
    ("app", {"view": "right"}), ("common", {}), ("right", {"data": "common"})]
PY
  check 0 deps --why common --candidate "$draft"
  grep -Fq '(depend "view" "right")' ../out
  grep -Fq '(depend "data" "common")' ../out
  grep -Fq "(pin \"../repos/common\" \"$shared\")" ../out
  check 1 deps --why left --candidate "$draft"
  grep -Fq 'No dependency named "left"' ../err
  check 0 deps --why common --candidate - --json < dx.lock
  cmp ../out ../routes
  for detail in --api --files ''; do
    check 0 deps --json --compare-lock --candidate "$draft" ${detail:+"$detail"} .
    cp ../out ../changes
    check 0 deps --candidate "$draft" --compare-lock ${detail:+"$detail"} . --json
    cmp ../changes ../out
  done
  cmp dx.lock ../original
  check 0 fetch --prepare-update ../promote --remove factory --remove view --add-git tables ../repos/common "$shared"
  check 0 fetch --resolve-update ../promote --offline
  cmp ../promote/dx.lock '../previous lock'
  check 0 fetch --prepare-update ../unavailable --add-git new ../repos/common "$other"
  check 1 fetch --resolve-update ../unavailable --offline
  grep -Fq 'No matching pin in the accepted dx.lock for new' ../err
  cmp ../unavailable/dx.lock ../original
  # An editable library cannot bind a Git import through a transitive lock entry alone.
  mkdir ../editable
  printf '(library "editable" %s)' "$(depend need ../repos/common "$shared")" > ../editable/lib.dx
  check 0 fetch --workspace .. --prepare-update ../unbound --add-path local ../editable
  check 1 fetch --workspace .. --resolve-update ../unbound --offline
  grep -Fq "Git dependency 'need' requires a matching direct root pin" ../err
  cmp ../unbound/dx.lock ../original
  check 0 fetch --workspace .. --prepare-update ../bound --add-path local ../editable --add-git tables ../repos/common "$shared"
  check 0 fetch --workspace .. --resolve-update ../bound --offline
  check 0 deps --workspace .. --candidate ../bound
  grep -Fq '(depend "need" "common")' ../out
  check 0 fetch --prepare-update ../empty --remove view --remove factory
  check 0 fetch --resolve-update ../empty --offline
  [[ ! -e ../empty/dx.lock && ! -e ../blocked/called ]] || false
  cmp lib.dx "$draft/base/lib.dx"
  cmp dx.lock ../original
)

# Reject unknown lock fields before a fetch can contact Git or rewrite a reviewed file.
sed '1s/^{/{"extra":true,/' ../original > ../unknown
cp ../unknown dx.lock
# Compare the manifests alone with the repositories offline and an unreadable lock format.
(
  export PATH="$work/blocked:$PATH"
  check 0 fetch --plan --compare '../accepted lib.dx' <<< ignored
  printf '%s\n' '{"format":"dx-fetch-plan-changes-v1","before":"app","after":"app","dependencies":[],"repositories":[{"repository":"../repos/common","before":null,"after":{"allowGit":true,"commits":[]}}]}' | cmp - ../out
  cp ../out ../changes
  check 0 fetch --workspace .. --plan --compare - . < '../accepted lib.dx'
  cmp ../changes ../out
  check 0 fetch --plan --summary --compare '../accepted lib.dx' <<< ignored
  cat > ../summary <<'TEXT'
Fetch changes for "app"
Direct dependencies unchanged.
Git access
  + "../repos/common"  allow-git without a pin
      The first transitive request selects the revision.
TEXT
  cmp ../summary ../out
  check 0 fetch --workspace .. --plan --summary --compare - . < '../accepted lib.dx'
  cmp ../summary ../out
  check 1 fetch --plan --summary --compare - </dev/null
  [[ ! -s ../out ]] || exit 1
  grep -Fq 'baseline lib.dx: expected' ../err
  check 2 fetch --plan --summary --summary
  check 2 fetch --locked --plan --summary
  check 2 fetch --summary
  check 1 fetch --plan --compare - </dev/null
  [[ ! -s ../out ]] || false
  grep -Fq 'baseline lib.dx: expected' ../err
  printf '\377' | check 1 fetch --plan --compare -
  [[ ! -s ../out ]] || false
  grep -Fq 'baseline lib.dx: invalid UTF-8 at byte 0' ../err
  check 1 fetch --plan --compare ..
  [[ ! -s ../out ]] || false
  grep -Fq 'Expected a readable --compare file' ../err
  check 2 fetch --plan --compare
  check 2 fetch --plan --compare lib.dx --compare lib.dx
  check 2 fetch --locked --compare lib.dx
  check 2 fetch --compare lib.dx
  [[ ! -e ../blocked/called ]] || false
  cmp dx.lock ../unknown
)
reject_unknown() {
  PATH="$work/blocked:$PATH" check 1 "$@"
  [[ ! -s ../out && ! -e ../blocked/called ]] || false
  grep -Fq 'dx.lock: extra or repeated lockfile field' ../err
  cmp dx.lock ../unknown
}
reject_unknown deps --json
reject_unknown check "$entry"
reject_unknown fetch --locked
reject_unknown fetch --locked --export ../rejected
[[ ! -e ../rejected ]] || false
reject_unknown fetch
cp ../original dx.lock

# Copy a complete graph without Git and reject incomplete or altered snapshots before publication.
check_snapshot_transfers() (
  export PATH="$work/blocked:$PATH"
  mkdir ../restored
  cp dx.lock lib.dx main.dx ../restored/
  saved="../saved packages"
  reject_export() {
    check 1 fetch --locked --export "$saved" "${@:2}"
    grep -Fq "$1" ../err
    [[ ! -s ../out && ! -e $saved && ! -e ../blocked/called ]] || exit 1
    if compgen -G '../.dx-export-*'; then exit 1; fi
  }
  check 2 fetch --export "$saved"
  check 2 fetch --locked --export
  check 2 fetch --locked --export "$saved" --from "$cache"
  check 2 fetch --locked --since-lock dx.lock
  check 2 fetch --locked --export "$saved" --since-lock
  check 2 fetch --locked --export "$saved" --since-lock dx.lock --since-lock dx.lock
  reject_export 'Expected a readable --since-lock file' --since-lock ..
  reject_export 'baseline dx.lock:' --since-lock - </dev/null
  reject_export 'baseline dx.lock: extra or repeated lockfile field' --since-lock ../unknown
  printf '\377' | reject_export 'baseline dx.lock: invalid UTF-8 at byte 0' --since-lock -
  check 1 fetch --locked --export ../absent/subdir
  check 1 fetch --locked --export ../invalid::grant
  check 1 fetch --locked --export .
  check 1 fetch --locked --export ../restored
  check 1 fetch --locked --export ../original
  ln -s nowhere ../dangling
  check 1 fetch --locked --export ../dangling
  [[ -L ../dangling && ! -e ../nowhere && ! -s ../out ]] || exit 1
  mv dx.lock ../held
  reject_export 'requires dx.lock'
  mv ../held dx.lock
  plan "$right" ''
  reject_export 'not allowed by root'
  plan "$right"
  mv "$cache/$digest/names.csv" ../held
  reject_export 'invalid snapshot file'
  ln -s labels.json "$cache/$digest/names.csv"
  reject_export 'invalid snapshot file'
  rm "$cache/$digest/names.csv"
  printf 'title\nedited\n' > "$cache/$digest/names.csv"
  reject_export 'content differs from dx.lock'
  reject_export 'content differs from dx.lock' --since-lock '../previous lock'
  mv ../held "$cache/$digest/names.csv"
  mkdir "$cache/unrelated"
  echo unrelated > "$cache/unrelated/lib.dx"
  echo unlisted > "$cache/$digest/extra.dx"
  check 0 fetch --locked --export "$saved/"
  printf 'common %s\nleft %s\nright %s\n' "$shared" "$left" "$right" | cmp - ../out
  [[ ! -e "$saved/unrelated" && ! -e "$saved/$digest/extra.dx" ]] || exit 1
  [[ ! "$saved/$digest/names.csv" -ef "$cache/$digest/names.csv" ]] || exit 1
  rm "$cache/$digest/extra.dx" "$cache/unrelated/lib.dx"
  rmdir "$cache/unrelated"
  check 1 fetch --locked --export "$saved"
  [[ ! -s ../out && ! -e ../blocked/called ]] || exit 1
  diff -r "$cache" "$saved"
  cmp dx.lock ../original

  # Send only the two parents and retain the full report after publication.
  check 0 fetch --locked --export ../changes-only --since-lock '../previous lock'
  printf 'common %s\nleft %s\nright %s\n' "$shared" "$left" "$right" | cmp - ../out
  [[ ! -e ../changes-only/$digest ]] || exit 1
  check 0 fetch --workspace .. --locked --export ../unchanged --since-lock - . < dx.lock
  printf 'common %s\nleft %s\nright %s\n' "$shared" "$left" "$right" | cmp - ../out
  rmdir ../unchanged
  check 1 fetch --locked --from ../changes-only ../restored
  [[ ! -s ../out && ! -e ../restored/$cache ]] || exit 1
  grep -Fq "$digest" ../err
  cmp ../earlier/dx.lock '../previous lock'
  cp dx.lock lib.dx ../earlier/
  check 0 fetch --locked --from ../changes-only ../earlier
  diff -r "$saved" "../earlier/$cache"
  cmp ../earlier/dx.lock ../original
  [[ ! -e ../blocked/called ]] || exit 1

  # The caller can name a different library by a single final newline.
  peer=$'../restored\n'
  mkdir "$peer"
  cp lib.dx dx.lock "$peer/"
  check 0 fetch --workspace "$peer" --locked --from "$saved" "$peer"
  diff -r "$cache" "$peer/$cache"
  [[ ! -e ../restored/_build ]] || exit 1
  check 0 fetch --workspace .. --locked --export "$peer/export" "$peer"
  diff -r "$cache" "$peer/export"
  cmp "$peer/dx.lock" ../original
  cd ../restored
  reject_restore() {
    check 1 fetch --locked --from "$saved"
    grep -Fq "$1" ../err
    [[ ! -s ../out && ! -e ../blocked/called && ! -e "$cache" ]] || exit 1
    cmp dx.lock "${2-../original}"
  }
  check 2 fetch --from "$saved"
  check 2 fetch --locked --from
  check 2 fetch --locked --from "$saved" --plan
  check 1 fetch --locked --from ../absent
  [[ ! -s ../out && ! -e ../blocked/called && ! -e "$cache" ]] || exit 1
  mv dx.lock unused
  check 1 fetch --locked --from "$saved"
  grep -Fq 'requires dx.lock' ../err
  cp ../unknown dx.lock
  reject_restore 'extra or repeated lockfile field' ../unknown
  cp ../altered dx.lock
  reject_restore 'stale Git dependency' ../altered
  mv unused dx.lock
  plan "$right" ''
  reject_restore 'not allowed by root'
  plan "$right"
  mv "$saved/$digest" "$saved/other"
  ln -s other "$saved/$digest"
  reject_restore 'invalid snapshot directory'
  rm "$saved/$digest"
  mv "$saved/other" "$saved/$digest"
  mv "$saved/$digest/names.csv" "$saved/original.csv"
  reject_restore 'locked library "common"'
  ln -s ../original.csv "$saved/$digest/names.csv"
  reject_restore 'invalid snapshot file'
  rm "$saved/$digest/names.csv"
  printf 'title\nedited\n' > "$saved/$digest/names.csv"
  reject_restore 'content differs from dx.lock'
  mv "$saved/original.csv" "$saved/$digest/names.csv"
  echo unrelated > "$saved/$digest/notes.dx"
  mkdir "$saved/unused"
  check 0 fetch --locked --from "$saved"
  printf 'common %s\nleft %s\nright %s\n' "$shared" "$left" "$right" | cmp - ../out
  diff -r "$cache" "../client/$cache"
  cmp dx.lock ../original

  # Complete one missing snapshot from a partial source and keep both copies independent.
  mv "$cache/$digest" ../old
  set -- "$cache"/*/lib.dx
  [[ $# == 2 ]] || exit 1
  ln "$1" ../existing
  mkdir ../partial
  mv "$saved/$digest" ../partial/
  check 0 fetch --locked --from ../partial
  [[ ../existing -ef $1 ]] || exit 1
  diff -r "../old" "$cache/$digest"
  echo changed > "../partial/$digest/names.csv"
  check 0 run "$PWD/main.dx"
  printf 'shared\n' | cmp - ../out
  # A valid source cannot hide a link, missing file or content change in an existing snapshot.
  cp ../old/names.csv "../partial/$digest/names.csv"
  mv "$cache/$digest/names.csv" "$cache/$digest/saved"
  ln -s saved "$cache/$digest/names.csv"
  check 1 fetch --locked --from ../partial
  grep -Fq 'invalid snapshot file' ../err
  [[ -L $cache/$digest/names.csv ]] || exit 1
  rm "$cache/$digest/names.csv"
  check 1 fetch --locked --from ../partial
  grep -Fq 'invalid snapshot file' ../err
  [[ ! -e $cache/$digest/names.csv ]] || exit 1
  echo local > "$cache/$digest/names.csv"
  check 1 fetch --locked --from ../partial
  grep -Fq 'content differs from dx.lock' ../err
  cmp ../old/names.csv "../partial/$digest/names.csv"
  grep -Fxq local "$cache/$digest/names.csv"
  [[ ! -s ../out && ! -e ../blocked/called ]] || exit 1
  cmp dx.lock ../original
)
check_snapshot_transfers

mv "$cache/$digest" ../missing
PATH="$work/blocked:$PATH" check 1 deps --json --compare-lock ../original
[[ ! -s ../out && ! -e ../blocked/called ]] || false
grep -Fq api.dx ../err
grep -Fq '(locked library "common")' ../err
check 1 run "$entry"
grep -Fq api.dx ../err
grep -Fq '(locked library "common")' ../err
mv ../missing "$cache/$digest"
mv "$cache/$digest/names.csv" ../original.csv
printf 'title\nedited\n' > "$cache/$digest/names.csv"
PATH="$work/blocked:$PATH" check 1 deps --json --compare-lock ../original
[[ ! -s ../out && ! -e ../blocked/called ]] || false
grep -Fq "$digest" ../err
grep -Fq 'Git dependency content differs from dx.lock (locked library "common")' ../err
PATH="$work/blocked:$PATH" check 1 deps --compare-lock ../original --observe-at 2026-12-28T12:00:00Z
[[ ! -s ../out && ! -e ../blocked/called ]] || false
grep -Fq 'Git dependency content differs from dx.lock (locked library "common")' ../err
cmp dx.lock ../original
mv ../original.csv "$cache/$digest/names.csv"
plan "$right" ''
check 1 deps
grep -Fq 'not allowed by root' ../err
plan "$right"
cp ../altered dx.lock
check 1 deps --compare-lock ../original
[[ ! -s ../out ]] || false
grep -Fq 'stale Git dependency' ../err
check 1 deps
grep -Fq 'stale Git dependency' ../err
mv ../offline ../repos
check 1 fetch --locked
grep -Fq 'Stale dx.lock' ../err
cmp dx.lock ../altered
cp ../original dx.lock

# Only one parent sees the changed leaf, so the conflict must name both paths.
next=$(snapshot right "$(depend data ../common "$other")" "$reader")
plan "$next"
check 1 fetch --print-lock
cmp /dev/null ../out
grep -Fq "app -> left -> common at $shared and app -> right -> data at $other" ../err
cmp dx.lock ../original
check 1 fetch
grep -Fq "app -> left -> common at $shared and app -> right -> data at $other" ../err
outside=$(snapshot right "$(depend data ../../outside "$shared")" "$reader")
plan "$outside"
check 1 fetch
grep -Fq 'not allowed by root: ../outside' ../err
editable=$(snapshot right '(depend data (path "../common"))' "$reader")
plan "$editable"
check 1 fetch
grep -Fq 'leaves the Git tree' ../err
cmp dx.lock ../original

# Both parents now select a revision that changes only the leaf's CSV table.
updated=$(snapshot left "$(depend model ../common "$other")" "$factory")
plan "$next" "$allow" "$updated"
# Review a new manifest beside an intact project before giving Git access to its revisions.
mkdir -p '../side review/changes'
proposal='../side review/changes'
cp lib.dx "$proposal/lib.dx"
plan "$right"
cp lib.dx ../live.dx
printf 'ignored during planning and resolution\n' > "$proposal/dx.lock"
(
  export PATH="$work/blocked:$PATH"
  check 0 fetch --workspace .. --plan --candidate "$proposal" . <<< ignored
  cp ../out ../proposed-plan
  grep -Fq "$updated" ../out
  grep -Fq "$next" ../out
  check 2 fetch --plan --candidate -
  check 2 fetch --print-lock --candidate
  check 1 fetch --plan --candidate ../live.dx
  mkdir "$proposal/invalid"
  check 1 fetch --print-lock --candidate "$proposal/invalid"
  ln -s ../lib.dx "$proposal/invalid/lib.dx"
  check 1 fetch --plan --candidate "$proposal/invalid"
  grep -Fq 'Expected a readable lib.dx' ../err
  rm "$proposal/invalid/lib.dx"
  printf '\377' > "$proposal/invalid/lib.dx"
  check 1 fetch --print-lock --candidate "$proposal/invalid"
  grep -Fq 'candidate lib.dx: invalid UTF-8 at byte 0' ../err
  cmp /dev/null ../out
  [[ ! -e ../blocked/called ]] || false
)
# Removing a grant in the proposal must take effect even when the project still allows it.
cp '../accepted lib.dx' "$proposal/invalid/lib.dx"
check 1 fetch --print-lock --candidate "$proposal/invalid"
grep -Fq 'not allowed by root: ../repos/common' ../err
cmp /dev/null ../out
check 0 fetch --workspace .. --print-lock --candidate "$proposal" .
mv ../out ../side-lock
printf 'ignored during planning and resolution\n' | cmp - "$proposal/dx.lock"
cmp lib.dx ../live.dx
cmp dx.lock ../original
check 0 run "$entry"
printf 'shared\n' | cmp - ../out
# Piping either the baseline or the observations must leave all staged inputs separate.
cp ../side-lock "$proposal/dx.lock"
(
  export PATH="$work/blocked:$PATH"
  check 0 deps --compare-lock - --candidate "$proposal" --observe-at 2026-12-28T12:00:00Z < dx.lock
  cp ../out ../side-history
  check 1 deps --compare-lock dx.lock --candidate "$proposal" --min-age 2d \
    --as-of 2026-12-30T11:59:59Z --observations - < ../side-history
  [[ $(grep -c 'Wait until' ../err) == 3 ]] || exit 1
  cmp /dev/null ../out
  check 0 deps --workspace .. --json --compare-lock dx.lock --candidate "$proposal" --files \
    --min-age 2d --as-of 2026-12-30T12:00:00Z --observations - . < ../side-history
  cp ../out ../side-files
  check 0 deps --workspace .. --json --compare-lock --candidate "$proposal" --files \
    --min-age 2d --as-of 2026-12-30T12:00:00Z --observations - . < ../side-history
  cmp ../out ../side-files
  # The update command checks the same transitive pins against the exact reviewed pair.
  check 0 fetch --prepare-update ../verified
  cp "$proposal/lib.dx" "$proposal/dx.lock" ../verified/
  check 1 fetch --accept-update ../verified --min-age 2d \
    --as-of 2026-12-30T11:59:59Z --observations ../side-history
  [[ $(grep -c 'Wait until' ../err) == 3 ]] || false
  cmp dx.lock ../original
  cmp lib.dx ../live.dx
  # A proposal removing the last Git dependency omits the lock even with a live one beside the caller.
  mkdir "$proposal/unpinned"
  printf '(library "app")\n' > "$proposal/unpinned/lib.dx"
  check 0 deps --compare-lock dx.lock --candidate "$proposal/unpinned"
  cp ../out ../unpinned
  check 0 deps --compare-lock dx.lock "$proposal/unpinned"
  cmp ../out ../unpinned
  grep -Fq 'common' ../out
  [[ ! -e ../blocked/called ]] || false
)
cmp dx.lock ../original
cmp lib.dx ../live.dx
cp "$proposal/lib.dx" lib.dx
check 0 fetch --plan --compare ../live.dx
cmp ../out ../proposed-plan
# Leave the accepted graph in place during the review, including a rejected candidate.
check 0 fetch --print-lock
mv ../out '../proposed lock'
cmp '../proposed lock' ../side-lock
cmp dx.lock ../original
review_proposed_lock() (
  export PATH="$work/blocked:$PATH"
  check 1 deps --compare-lock ../original
  cmp /dev/null ../out
  grep -Fq 'stale Git dependency' ../err
  check 0 deps --json --compare-lock ../original --candidate - < '../proposed lock'
  mv ../out ../proposed-changes
  check 0 deps --json --compare-lock --candidate - < '../proposed lock'
  cmp ../out ../proposed-changes
  check 0 deps --json --compare-lock --candidate '../proposed lock' --min-age 48h \
    --as-of 2026-12-30T12:00:00Z --observations - < ../side-history
  cmp ../out ../proposed-changes
  check 2 deps --compare-lock --candidate - --min-age 2d --as-of now --observations -
  check 0 deps --compare-lock - --candidate '../proposed lock' --observe-at 2026-12-28T12:00:00Z < ../original
  mv ../out ../proposed-history
  cmp ../side-history ../proposed-history
  check 1 deps --compare-lock ../original --candidate '../proposed lock' --min-age 2d \
    --as-of 2026-12-30T11:59:59Z --observations ../proposed-history
  cmp /dev/null ../out
  [[ $(grep -c 'Wait until' ../err) == 3 ]] || exit 1
  check 0 deps --workspace .. --json --compare-lock ../original --candidate '../proposed lock' --min-age 2d \
    --as-of 2026-12-30T12:00:00Z --observations - . < ../proposed-history
  cmp ../out ../proposed-changes
  check 0 deps --workspace .. --json --compare-lock ../original --candidate '../proposed lock' --files \
    --min-age 2d --as-of 2026-12-30T12:00:00Z --observations - . < ../proposed-history
  cmp ../side-files ../out
  python3 -I - <<'PY'
import json
from pathlib import Path

files = json.loads(Path('../out').read_bytes())
assert files['format'] == 'dx-lock-file-changes-v1'
assert {item['name']: item.pop('modified') for item in files['packages']} == {
    'common': ['names.csv'], 'left': ['lib.dx'], 'right': ['lib.dx']}
files['format'] = 'dx-lock-changes-v1'
assert files == json.loads(Path('../proposed-changes').read_bytes())
PY
  # A regular comparison needs no old files, even when a file review would fail.
  mv "$cache/$digest" ../missing-baseline
  check 1 deps --compare-lock ../original --candidate - --files < '../proposed lock'
  cmp /dev/null ../out
  grep -Fq 'baseline snapshot for "common"' ../err
  check 1 deps --json --compare-lock ../original --candidate - --api < '../proposed lock'
  cmp /dev/null ../out
  grep -Fq 'baseline snapshot for "common"' ../err
  check 0 deps --json --compare-lock ../original --candidate '../proposed lock'
  cmp ../out ../proposed-changes
  mv ../missing-baseline "$cache/$digest"
  # The original CSV is still intact when the candidate's copy changes.
  changed=$(grep -lFx changed "$cache"/*/names.csv)
  grep -Fxq shared "$cache/$digest/names.csv"
  mv "$changed" ../pending.csv
  printf 'title\nedited\n' > "$changed"
  check 1 deps --compare-lock ../original --candidate '../proposed lock' --observe-at 2026-12-28T12:00:00Z
  cmp /dev/null ../out
  grep -Fq 'Git dependency content differs from dx.lock (locked library "common")' ../err
  check 1 fetch --accept-lock '../proposed lock'
  cmp /dev/null ../out
  grep -Fq 'Git dependency content differs from dx.lock (locked library "common")' ../err
  cmp dx.lock ../original
  mv ../pending.csv "$changed"
  check 1 deps --compare-lock ../original --candidate ../original
  cmp /dev/null ../out
  grep -Fq 'stale Git dependency' ../err
  check 1 deps --compare-lock ../original --candidate - </dev/null
  cmp /dev/null ../out
  grep -Fq 'candidate lock:' ../err
  check 1 fetch --accept-lock ../original
  cmp /dev/null ../out
  grep -Fq 'stale Git dependency' ../err
  printf '\377' | check 1 fetch --accept-lock -
  grep -Fq 'cannot read fetch input' ../err
  check 1 fetch --accept-lock ..
  grep -Fq 'Expected a readable --accept-lock file' ../err
  check 2 fetch --accept-lock
  check 2 fetch --accept-lock --locked
  check 2 fetch --accept-lock '../proposed lock' --print-lock
  [[ ! -e dx.lock.dx-stage ]] || exit 1
  cmp dx.lock ../original
  printf 'busy\n' > dx.lock.dx-stage
  check 1 fetch --accept-lock '../proposed lock'
  grep -Fq 'cannot create stage' ../err
  printf 'busy\n' | cmp - dx.lock.dx-stage
  cmp dx.lock ../original
  rm dx.lock.dx-stage
  check 0 fetch --workspace .. --accept-lock '../proposed lock' . <<< ignored
  cmp /dev/null ../out
  cmp dx.lock '../proposed lock'
  [[ ! -e ../blocked/called && ! -e dx.lock.dx-stage && ! -e ../dx.lock ]] || exit 1
  # Repeat the transition through an ordinary fetch.
  mv dx.lock ../accepted-proposal
  cp ../original dx.lock
)
review_proposed_lock
check 0 fetch
cmp dx.lock '../proposed lock'
python3 -I - "$other" "$digest" <<'PY'
import json
import pathlib
import sys

common = json.loads(pathlib.Path('dx.lock').read_bytes())['libraries']['common']
assert common['commit'] == sys.argv[1]
assert common['files'] == ['api.dx', 'labels.json', 'lib.dx', 'names.csv']
assert common['digest'] != sys.argv[2]
PY
check 0 run "$entry"
printf 'changed\n' | cmp - ../out
# Compare the shared leaf once, selecting its path by nickname on both sides.
cp dx.lock ../updated
PATH="$work/blocked:$PATH" check 0 deps --json --compare-lock ../original
mv ../out ../changes
cmp ../changes ../proposed-changes
PATH="$work/blocked:$PATH" check 0 deps --workspace .. --compare-lock - --json . < ../original
cmp ../changes ../out
cmp ../updated dx.lock
[[ ! -e ../blocked/called && ! -e dx.lock.dx-stage ]] || false
python3 -I - <<'PY'
import json
from pathlib import Path

def side(file, name, path):
    data = json.loads(Path(file).read_bytes())['libraries'][name]
    return dict(repository=data['repository'], directory='.', commit=data['commit'], digest=data['digest'], path=path)

expected = [
    dict(name=name, before=side('../original', name, via), after=side('dx.lock', name, via), added=[], removed=[])
    for name, via in [('common', ['factory', 'model']), ('left', ['factory']), ('right', ['view'])]
]
assert json.loads(Path('../changes').read_bytes()) == dict(format='dx-lock-changes-v1', packages=expected, bindings=[])
PY

# A backdated leaf needs its own observation even when the two direct pins have waited.
(
  export PATH="$work/blocked:$PATH"
  early=2026-12-30T11:59:59.999999999Z
  ready=2026-12-30T12:00:00Z
  check 0 deps --compare-lock ../original --observe-at 2026-12-28T13:00:00+01:00
  mv ../out '../pin history'
  cmp '../pin history' ../proposed-history
  cp '../pin history' ../saved-history
  [[ $(wc -l < '../pin history') -eq 1 && ! -s ../err ]] || false
  grep -Fq '"observedAt":"2026-12-28T12:00:00Z"' '../pin history'
  check 1 deps --json --compare-lock ../original --min-age 48h --as-of "$ready" --observations - </dev/null
  [[ ! -s ../out && $(grep -c 'has no observation' ../err) == 3 ]] || false
  grep -Fq "\"common\" at $other " ../err
  check 1 deps --compare-lock - --min-age 2d --as-of "$early" --observations '../pin history' < ../original
  [[ ! -s ../out && $(grep -c "Wait until $ready." ../err) == 3 ]] || false
  grep -Fq "\"common\" at $other " ../err
  sed "s/$other/$shared/" '../pin history' > ../prior
  check 1 deps --compare-lock ../original --min-age 2d --as-of "$ready" --observations ../prior
  [[ ! -s ../out && $(wc -l < ../err) -eq 1 ]] || false
  grep -Fq "\"common\" at $other " ../err
  grep -Fq 'has no observation' ../err
  check 0 deps --json --compare-lock ../original --min-age 48h --as-of "$ready" --observations - < '../pin history'
  cmp ../changes ../out
  [[ ! -s ../err ]] || false
  check 0 deps --workspace .. --compare-lock - --min-age 48h --as-of "$ready" --observations '../pin history' . < ../original
  grep -Fq '(via "factory" "model")' ../out
  [[ ! -s ../err && ! -e ../blocked/called ]] || false
  cmp '../pin history' ../saved-history
  cmp ../updated dx.lock
)

mkdir -p "$repos/monorepo/pkg"/{client/wit,events/wit,unused} wit
printf '%s\n' 'package demo:app@1.0.0; world root {}' >wit/root.wit
(
  cd "$repos/monorepo"
  fixture_git init -q
  printf '%s\n' '(library "unused-root")' >lib.dx
  printf '%s\n' '(library "client" (depend data (path "../events")) (expose api)
    (wit (depend data))
    (target widget (component "api.dx") (world "demo:client/widget@1.0.0" (depend data))))' >pkg/client/lib.dx
  printf '%s\n' '(import data/api :as event) (export/fn make [] event/T (event/make))' >pkg/client/api.dx
  printf '%s\n' '(library "events" (expose api))' >pkg/events/lib.dx
  printf '%s\n' '(export/struct/opaque T [(value i32/T)]) (export/fn make [] T (new T 42)) (export/fn read [(item T)] i32/T (get item value))' >pkg/events/api.dx
  printf '%s\n' 'package demo:client@1.0.0; world widget { use demo:events/values@1.0.0.{count}; }' >pkg/client/wit/root.wit
  printf '%s\n' 'package demo:events@1.0.0; interface values { type count = s32; }' >pkg/events/wit/root.wit
  ln -s ../client/api.dx pkg/unused/ignored.dx
  fixture_git add .
  fixture_git commit -qm 'Sibling packages'
)
revision=$(cd "$repos/monorepo" && fixture_git rev-parse HEAD)
printf '(library "app" (depend caller (git "../repos/monorepo" "%s" "pkg/client"))\n(depend direct (git "../repos/monorepo" "%s" "pkg/events"))\n(depend again (git "../repos/monorepo/" "%s" "./pkg/events/")))' \
  "$revision" "$revision" "$revision" >lib.dx
printf '%s\n' '(import std/cli) (import caller/api :as client) (import direct/api :as events) (import again/api :as alias)
(export/fn same [(item alias/T)] i32/T (events/read item))
(fn main [] unit/T (cli/println (same (client/make))))' >main.dx
# Apple's developer tool launcher selects the program by its file name.
mkdir -p "$work/trace-bin/real"
ln -s "$(type -P git)" "$work/trace-bin/real/git"
(set -C; cat >"$work/trace-bin/git" <<'SH'
#!/bin/sh
if [ "${5-}" = fetch ]; then
  printf '%s\n' fetch >> "${0%/*}/trace"
  export GIT_TRACE2_EVENT="${0%/*}/fetch-events"
fi
# Take back the private listing on the first batch to catch repeated reads for siblings.
if [ "${3-}" = cat-file ] && [ "${4-}" = --batch ]; then
  # Each sibling needs one batch and its staging directory must still be absent.
  if [ -e "$2/snapshot" ] || [ -L "$2/snapshot" ]; then
    echo 'Unexpected snapshot directory before the first batch' >&2
    exit 1
  fi
  if [ -f "$2/tree" ]; then
    mv "$2/tree" "$2/consumed" || exit 1
    printf '%s\n' tree >> "${0%/*}/batches"
  fi
  printf '%s\n' batch >> "${0%/*}/batches"
fi
exec "${0%/*}/real/git" "$@"
SH
)
chmod +x "$work/trace-bin/git"
PATH="$work/trace-bin:$PATH" check 0 fetch
printf 'fetch\n' | cmp - "$work/trace-bin/trace"
printf 'tree\nbatch\nbatch\n' | cmp - "$work/trace-bin/batches"
printf 'client %s\nevents %s\n' "$revision" "$revision" | cmp - ../out
cp dx.lock ../subdirectory.lock
python3 -I - "$revision" "$work/trace-bin/fetch-events" <<'PY'
import json
import pathlib
import sys

# The bare repository lasts only for this fetch.
events = map(json.loads, pathlib.Path(sys.argv[2]).read_bytes().splitlines())
children = [event['argv'] for event in events if event['event'] == 'child_start']
assert children
assert not any('--auto' in args and ('gc' in args or 'maintenance' in args) for args in children), children

lock = json.loads(pathlib.Path('dx.lock').read_bytes())
assert lock['roots'] == {'caller': 'client', 'direct': 'events', 'again': 'events'}
assert list(lock['libraries']) == ['client', 'events']
for name, entry in lock['libraries'].items():
    assert entry['repository'] == '../repos/monorepo'
    assert entry['commit'] == sys.argv[1]
    assert entry['directory'] == 'pkg/' + name
    assert entry['files'] == ['api.dx', 'lib.dx', 'wit/root.wit']
assert lock['libraries']['client']['dependencies'] == {'data': 'events'}
assert lock['libraries']['events']['dependencies'] == {}
lock['libraries']['events']['directory'] = 'pkg/client'
pathlib.Path('../wrong-directory.lock').write_text(json.dumps(lock))
PY
# Two Git aliases and a transitive reference share one package.
check 0 deps --why events
grep -Fq '(depend "again" "events")' ../out
grep -Fq '(depend "direct" "events")' ../out
grep -Fq '(depend "caller" "client")' ../out
grep -Fq '(depend "data" "events")' ../out
[[ $(grep -c '(library "events"' ../out) == 1 ]] || false
grep -Fq "(pin \"../repos/monorepo\" \"$revision\" \"pkg/events\")" ../out
check 0 fetch --prepare-update ../one-alias --remove direct
check 0 fetch --resolve-update ../one-alias --offline
check 0 deps --why events --candidate ../one-alias
grep -Fq '(depend "again" "events")' ../out
grep -Fq '(depend "data" "events")' ../out
if grep -Fq '"direct"' ../out; then exit 1; fi
# A warm fetch still checks both packages but only removes the shared Git job.
ln -s "$(type -P rm)" "$work/trace-bin/real/rm"
(set -C; cat >"$work/trace-bin/rm" <<'SH'
#!/bin/sh
for file do
  case $file in
    */.fetch-*/snapshot)
      {
        echo snapshot
        for staged in "$file"/*; do echo "${staged##*/}"; done
      } >> "${0%/*}/cleanup" ;;
    */.fetch-*) echo job >> "${0%/*}/cleanup" ;;
  esac
done
exec "${0%/*}/real/rm" "$@"
SH
)
chmod +x "$work/trace-bin/rm"
mv "$work/trace-bin/batches" ../cold-batches
PATH="$work/trace-bin:$PATH" check 0 fetch --locked
cmp ../cold-batches "$work/trace-bin/batches"
printf 'job\n' | cmp - "$work/trace-bin/cleanup"
cmp ../subdirectory.lock dx.lock
mv "$repos/monorepo" ../offline-monorepo
# Keep the original sibling paths and omit aliases of the same package.
check 0 fetch --workspace .. --locked --unpack-tree caller '../client tree'
printf 'client %s\nevents %s\n' "$revision" "$revision" | cmp - ../out
for name in client events; do
  diff -r "../offline-monorepo/pkg/$name" "../client tree/pkg/$name"
done
[[ ! -e '../client tree/lib.dx' && ! -e '../client tree/pkg/unused' ]] || exit 1
check 0 check --workspace '../client tree' '../client tree/pkg/client/api.dx'
check 0 fetch --locked --unpack-tree again ../leaf
printf 'events %s\n' "$revision" | cmp - ../out
[[ ! -e ../leaf/pkg/client ]] || exit 1
diff -r ../leaf/pkg/events ../offline-monorepo/pkg/events
check 1 fetch --locked --unpack-tree direct ../leaf
cmp dx.lock ../subdirectory.lock
check 0 run "$entry"
printf '42\n' | cmp - ../out
check 0 deps --json
python3 -I -c 'import json,sys
libs = json.load(sys.stdin)["libraries"]
assert {p["name"]: p["git"]["directory"] for p in libs if "git" in p} == {"client": "pkg/client", "events": "pkg/events"}' <../out
check 0 deps --json --package-index
python3 -I -c 'import json,sys
packages = json.load(sys.stdin)["packages"]
assert packages["client"]["targets"]["widget"]["world"] == "demo:client/widget@1.0.0"
assert packages["events"]["interfaces"] == ["demo:events/values@1.0.0"]' <../out
# Check the entire proposed graph even when a valid installed lock could supply the same nickname.
check 1 fetch --locked --unpack-tree caller ../unexpected --candidate ../wrong-directory.lock
grep -Fq 'stale Git dependency' ../err
[[ ! -s ../out && ! -e ../unexpected ]] || exit 1
check 1 fetch --locked --unpack-tree caller ../unexpected --candidate - </dev/null
[[ ! -s ../out && ! -e ../unexpected ]] || exit 1
printf '\377' | check 1 fetch --locked --unpack direct ../unexpected --candidate -
grep -Fq 'candidate dx.lock: invalid UTF-8' ../err
check 2 fetch --locked --unpack caller ../unexpected --candidate
check 2 fetch --locked --unpack-tree caller ../unexpected --candidate - . .
check 2 fetch --locked --unpack-tree caller ../unexpected --candidate - --candidate -
check 1 fetch --locked --unpack caller ../unexpected --candidate ../absent.lock
grep -Fq 'Expected a readable --candidate file' ../err
[[ ! -e ../unexpected ]] || exit 1
if compgen -G '../.dx-export-*'; then exit 1; fi
cmp dx.lock ../subdirectory.lock
cp ../wrong-directory.lock dx.lock
check 1 check "$entry"
grep -Fq 'stale Git dependency' ../err
PATH="$work/blocked:$PATH" check 0 fetch --workspace .. --locked --unpack-tree caller ../preview --candidate - . < ../subdirectory.lock
diff -r '../client tree' ../preview
cmp dx.lock ../wrong-directory.lock
cp ../subdirectory.lock dx.lock

# Editable imports may share an exact root pin without changing the lock or reading a second one.
mv ../offline-monorepo "$repos/monorepo"
mkdir -p ../edit/pkg
printf 'stale local lock\n' >../edit/pkg/dx.lock
printf '%s\n' '(import via/api :as e)' '(export/fn read [(value e/T)] i32/T (e/read value))' >../edit/pkg/api.dx
printf '%s\n' '(import local/api :as lib)' '(import caller/api :as client)' '(test "shared" (= (lib/read (client/make)) 42))' >local.test.dx
local_pin() {
  printf '(library "local" (expose api) (depend via (git "../../repos/monorepo/" "%s" "./pkg/events/")))' "$1" >../edit/pkg/lib.dx
}
local_pin "$revision"
cp lib.dx ../pinned.dx
sed 's|(library "app"|(library "app" (depend local (path "../edit/pkg"))|' ../pinned.dx >lib.dx
check 0 fetch --workspace .. .
cmp dx.lock ../subdirectory.lock
PATH="$work/blocked:$PATH" check 0 fetch --workspace .. --locked --export ../known-deps .
printf 'client %s\nevents %s\n' "$revision" "$revision" | cmp - ../out
mv _build/dx-deps ../with-old-revisions
check 0 fetch --workspace .. --locked .
cmp dx.lock ../subdirectory.lock
mv _build/dx-deps ../via-git
PATH="$work/blocked:$PATH" check 0 fetch --workspace .. --locked --from ../known-deps .
diff -r ../via-git _build/dx-deps
printf 'client %s\nevents %s\n' "$revision" "$revision" | cmp - ../out
cmp dx.lock ../subdirectory.lock
test ! -e ../blocked/called
check 0 deps --workspace .. --json .
grep -Fq '"dependencies":{"via":"events"}' ../out
check 0 test --workspace .. local.test.dx
grep -Fxq '1 passed, 0 failed, 0 file errors' ../out
check 1 test --workspace .. --stdin-import ../edit/pkg/api.dx local.test.dx <<'DX'
(import via/api :as e)
(export/fn read [(value e/T)] i32/T (+ 1 (e/read value)))
DX
grep -Fq 'actual: 43' ../err
check 0 test --workspace .. local.test.dx

# Failed fetches leave the root lock intact even for an authorized transitive package.
denied="edit/pkg/lib.dx: Git dependency 'via' requires a matching direct root pin"
local_pin "$other"
check 1 fetch --workspace .. --locked .
grep -Fq "$denied" ../err
cmp dx.lock ../subdirectory.lock
# Only the root repository can be requested even if the editable library names another one.
printf '(library "local" (depend via (git "../../repos/common" "%s")))' "$other" >../edit/pkg/lib.dx
mv "$work/trace-bin/trace" ../prior-trace
PATH="$work/trace-bin:$PATH" check 1 fetch --workspace .. .
grep -Fq "$denied" ../err
printf 'fetch\n' | cmp - "$work/trace-bin/trace"
cmp dx.lock ../subdirectory.lock
local_pin "$revision"
printf '(library "app" (depend local (path "../edit/pkg")) (depend caller (git "../repos/monorepo" "%s" "pkg/client")))' "$revision" >lib.dx
check 1 fetch --workspace .. .
grep -Fq "$denied" ../err
cmp dx.lock ../subdirectory.lock
mv dx.lock ../with-pins.lock
printf '(library "app" (depend local (path "../edit/pkg")) (allow-git "../repos/monorepo"))' >lib.dx
check 1 deps --workspace .. .
grep -Fq "$denied" ../err
[[ ! -e dx.lock ]] || false

# Two direct pins can advance independently while a package keeps its original types.
newer=$(
  cd "$repos/monorepo"
  mkdir pkg/reader
  printf '(library "reader" (depend item (git "." "%s" "pkg/events")) (expose api))\n' "$revision" >pkg/reader/lib.dx
  printf '%s\n' '(import item/api :as item) (export/fn read [(x item/T)] i32/T (item/read x))' >pkg/reader/api.dx
  sed 's/new T 42/new T 99/' pkg/events/api.dx >pkg/events/new.dx
  mv pkg/events/new.dx pkg/events/api.dx
  fixture_git add .
  fixture_git commit -qm 'Reader uses the previous events package'
  fixture_git rev-parse HEAD
)
mkdir ../independent
cd ../independent
printf '(library "app" (depend direct (git "../repos/monorepo/" "%s" "./pkg/events/"))
  (depend view (git "../repos/monorepo" "%s" "pkg/reader")))\n' "$revision" "$newer" >lib.dx
printf '%s\n' '(import std/cli) (import direct/api :as event) (import view/api :as view)
(fn main [] unit/T (cli/println (view/read (event/make))))' >main.dx
mv "$work/trace-bin/trace" ../editable-trace
PATH="$work/trace-bin:$PATH" check 0 fetch
printf 'fetch\nfetch\n' | cmp - "$work/trace-bin/trace"
printf 'events %s\nreader %s\n' "$revision" "$newer" | cmp - ../out
cp dx.lock ../independent.lock
mv _build/dx-deps ../first-deps
check 0 fetch --locked
cmp dx.lock ../independent.lock
mv "$repos/monorepo" ../two-revisions
check 0 run "$PWD/main.dx"
printf '42\n' | cmp - ../out

# Removing the older root pin leaves a reachable dependency with an unapproved revision.
printf '(library "app" (depend view (git "../repos/monorepo" "%s" "pkg/reader")))\n' "$newer" >lib.dx
python3 -I - <<'PY'
import json
from pathlib import Path

path = Path('dx.lock')
doc = json.loads(path.read_bytes())
assert doc['roots'].pop('direct') == 'events'
assert doc['libraries']['reader']['dependencies'] == {'item': 'events'}
path.write_text(json.dumps(doc))
PY
check 1 deps
grep -Fq 'multiple pins for Git repository ../repos/monorepo' ../err
mv ../two-revisions "$repos/monorepo"
cp dx.lock ../unapproved.lock
mv "$work/trace-bin/trace" ../mixed-trace
PATH="$work/trace-bin:$PATH" check 1 fetch --locked
grep -Fq "app -> reader at $newer and app -> reader -> item at $revision" ../err
printf 'fetch\n' | cmp - "$work/trace-bin/trace"
cmp dx.lock ../unapproved.lock

# A path dependency keeps the revision of its owner even if the root selects a later sibling.
printf '(library "app" (depend caller (git "../repos/monorepo" "%s" "pkg/client"))
  (depend direct (git "../repos/monorepo" "%s" "pkg/events")))\n' "$revision" "$newer" >lib.dx
check 1 fetch
grep -Fq "app -> events at $newer and app -> client -> data at $revision" ../err
cmp dx.lock ../unapproved.lock

# The source and CSV batches fit separately but together exceed the per-package buffer.
mkdir "$repos/sized" "$work/sized-client"
printf ';%131072s\n' comment > "$repos/sized/pad.dx"
printf 'title\n%131072s\n' value > "$repos/sized/names.csv"
sized=$(snapshot sized '' '(import "names.csv" :as names) (export/fn value [] text/T (immutable-array/get (names/title) 0))')
cd "$work/sized-client"
printf '(library "app" %s)\n' "$(depend example ../repos/sized "$sized")" > lib.dx
check 0 fetch
cp dx.lock ../sized.lock
cmp "$repos/sized/pad.dx" _build/dx-deps/*/pad.dx
cmp "$repos/sized/names.csv" _build/dx-deps/*/names.csv
mv "$work/trace-bin/cleanup" ../small-cleanup
PATH="$work/trace-bin:$PATH" check 0 fetch --locked
printf 'snapshot\nnames.csv\njob\n' | cmp - "$work/trace-bin/cleanup"
cmp dx.lock ../sized.lock

# A repository root and one nested library both select the nested dX files.
mkdir -p "$repos/nested/child/share" "$work/root-app"
printf '%s\n' '(library "child" (expose api))' >"$repos/nested/child/lib.dx"
printf '%s\n' '(export/fn answer [] i32/T 42) ; Returns the answer.' >"$repos/nested/child/api.dx"
printf 'child only\n' >"$repos/nested/child/share/input"
nested=$(snapshot nested '(depend alias (path "child"))' '(import alias/api) (export/fn value [] i32/T (api/answer))')
cd "$work/root-app"
printf '(library "app" %s)\n' "$(depend group ../repos/nested "$nested")" >lib.dx
check 0 fetch
check 0 fetch --locked --unpack-tree group ../nested-tree
printf 'child %s\nnested %s\n' "$nested" "$nested" | cmp - ../out
diff -r ../nested-tree/child "$repos/nested/child"
cmp ../nested-tree/api.dx "$repos/nested/api.dx"
cmp ../nested-tree/lib.dx "$repos/nested/lib.dx"
[[ ! -e ../nested-tree/.git ]] || exit 1

# Pair a verified nested inventory with a different verified copy of its file in the outer package.
cp lib.dx ../nested-original.dx
cp dx.lock ../nested-original.lock
printf '%s\n' '(export/fn answer [] i32/T 43) ; Returns the updated answer.' >"$repos/nested/child/api.dx"
fixture_git -C "$repos/nested" commit -qam 'Change only the child'
later=$(fixture_git -C "$repos/nested" rev-parse HEAD)
printf '(library "app" %s)\n' "$(depend group ../repos/nested "$later")" >lib.dx
check 0 fetch
child_digest() {
  awk -F '"' '/"child": \{/ { child=1 } child && /"digest":/ { print $4; exit }' "$1"
}
original=$(child_digest ../nested-original.lock)
changed=$(child_digest dx.lock)
[[ -n $original && -n $changed && $original != "$changed" ]] || exit 1
cp ../nested-original.dx lib.dx
sed "s/$original/$changed/" ../nested-original.lock >dx.lock
check 0 deps --json
check 1 fetch --locked --unpack-tree group ../ambiguous
grep -Fxq 'Conflicting package contents for child/api.dx' ../err
[[ ! -s ../out && ! -e ../ambiguous ]] || exit 1
if compgen -G '../.dx-export-*'; then exit 1; fi
