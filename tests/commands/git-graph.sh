#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
compiler=()
if (( $# )); then
  [[ $# == 2 && $1 == --compiler && -f $2 ]]
  if [[ $2 == /* ]]; then compiler=(--compiler "$2"); else compiler=(--compiler "$PWD/$2"); fi
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx git graph XXXXXX")
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/client" "$work/repos"
cd "$work/client"
repos=$PWD/../repos
entry=$PWD/main.dx

fixture_git() {
  git -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false \
    -c core.hooksPath=/dev/null "$@"
}

snapshot() (
  set -e
  cd "$repos/$1"
  fixture_git init -q
  printf '(library "%s" (expose api) %s)' "$1" "$2" > dx.lib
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
    "$(depend factory ../repos/left "${3-$left}")" "$(depend view ../repos/right "$1")" > dx.lib
}

check() {
  local expected=$1 mode=$2 status=0
  shift 2
  "$repo/dx" "$mode" "${compiler[@]}" "$@" > ../out 2> ../err || status=$?
  if [[ $status != "$expected" ]]; then
    cat ../out ../err >&2
    echo "$mode $* returned $status, expected $expected" >&2
    exit 1
  fi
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
assert common['files'] == ['api.dx', 'dx.lib', 'labels.json', 'names.csv']
assert libs['left']['files'] == libs['right']['files'] == ['api.dx', 'dx.lib']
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
grep -Fq 'cannot declare editable paths' ../err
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
assert common['files'] == ['api.dx', 'dx.lib', 'labels.json', 'names.csv']
assert common['digest'] != sys.argv[2]
PY
check 0 run "$entry"
printf 'changed\n' | cmp - ../out
