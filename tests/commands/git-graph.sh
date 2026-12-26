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
item='(import "labels.json" :as cfg) (import "names.csv" :as labels) (struct/opaque T [(v text/T)]) '
item+='(fn make [] T (new T (immutable-array/get (labels/title) (cfg/row)))) (fn read [(x T)] text/T (get x v))'
shared=$(snapshot common '' "$item")
printf 'title\nchanged\n' > "$repos/common/names.csv"
other=$(snapshot common '' "$item")
factory='(import model/api :as i) (fn make [] i/T (i/make))'
reader='(import data/api :as d) (fn read [(x d/T)] text/T (d/read x))'
left=$(snapshot left "$(depend model ../common "$shared")" "$factory")
right=$(snapshot right "$(depend data ../common/ "$shared")" "$reader")
allow='(allow-git "../repos/common")'
printf %s '(import std/cli) (import factory/api :as f) (import view/api :as v) (fn main [] unit/T (cli/println (v/read (f/make))))' > main.dx
plan "$right" ''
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
mv ../repos ../offline
check 0 run "$entry"
printf 'shared\n' | cmp - ../out
check 0 deps --json
python3 -I -c 'import json, sys
assert [lib["name"] for lib in json.load(sys.stdin)["libraries"]] == ["app", "common", "left", "right"]' < ../out
mv "$cache/$digest" ../missing
check 1 run "$entry"
grep -Fq api.dx ../err
mv ../missing "$cache/$digest"
plan "$right" ''
check 1 deps
grep -Fq 'not allowed by root' ../err
plan "$right"
cp ../altered dx.lock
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
check 0 fetch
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

mkdir -p "$repos/monorepo/pkg"/{client/wit,events/wit,unused} wit
printf '%s\n' 'package demo:app@1.0.0; world root {}' >wit/root.wit
(
  cd "$repos/monorepo"
  fixture_git init -q
  printf '%s\n' '(library "unused-root")' >lib.dx
  printf '%s\n' '(library "client" (depend data (path "../events")) (expose api)
    (wit (depend data))
    (target widget (component "api.dx") (world "demo:client/widget@1.0.0" (depend data))))' >pkg/client/lib.dx
  printf '%s\n' '(import data/api :as event) (fn make [] event/T (event/make))' >pkg/client/api.dx
  printf '%s\n' '(library "events" (expose api))' >pkg/events/lib.dx
  printf '%s\n' '(struct/opaque T [(value i32/T)]) (fn make [] T (new T 42)) (fn read [(item T)] i32/T (get item value))' >pkg/events/api.dx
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
(fn same [(item alias/T)] i32/T (events/read item))
(fn main [] unit/T (cli/println (same (client/make))))' >main.dx
# Apple's developer tool launcher selects the program by its file name.
mkdir -p "$work/trace-bin/real"
ln -s "$(type -P git)" "$work/trace-bin/real/git"
(set -C; cat >"$work/trace-bin/git" <<'SH'
#!/bin/sh
if [ "${5-}" = fetch ]; then printf '%s\n' fetch >> "${0%/*}/trace"; fi
exec "${0%/*}/real/git" "$@"
SH
)
chmod +x "$work/trace-bin/git"
PATH="$work/trace-bin:$PATH" check 0 fetch
printf 'fetch\n' | cmp - "$work/trace-bin/trace"
printf 'client %s\nevents %s\n' "$revision" "$revision" | cmp - ../out
cp dx.lock ../subdirectory.lock
python3 -I - "$revision" <<'PY'
import json
import pathlib
import sys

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
check 0 fetch --locked
cmp ../subdirectory.lock dx.lock
mv "$repos/monorepo" ../offline-monorepo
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
cp ../wrong-directory.lock dx.lock
check 1 check "$entry"
grep -Fq 'stale Git dependency' ../err
cp ../subdirectory.lock dx.lock
