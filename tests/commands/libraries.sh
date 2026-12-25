#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx libraries XXXXXX")
cleanup() {
  if [[ -n ${pid-} ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" || true
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
mkdir -p "$work/app/numbers"
cd "$work/app"
entry=$PWD/main.dx
scope=(--workspace "$work")

# Keep one checker alive from before the first source exists until the final edit.
coproc CHECKER { exec "$repo/dx" check "${scope[@]}" --stdio "$entry"; }
pid=$CHECKER_PID
input=${CHECKER[1]}
output=${CHECKER[0]}

query() {
  local request=${1-check} reply
  printf '%s\n' "$request" >&"$input"
  IFS= read -r -t 30 reply <&"$output" || { echo "No reply to $request" >&2; exit 1; }
  if [[ $reply != "${2-$ok}" ]]; then
    printf 'Unexpected reply to %s\n%s\n' "$request" "$reply" >&2
    exit 1
  fi
}
ok='{"ok":true}'

# Compare the full diagnostic, including any location in the workspace.
reject_query() {
  local message=$1
  if [[ $message == *['"\']* || $message == *[[:cntrl:]]* ]]; then
    message=$(python3 -I -c 'import json, sys; print(json.dumps(sys.argv[1], ensure_ascii=False)[1:-1])' "$message")
  fi
  query "${2-check}" '{"ok":false,"diagnostic":"'"$message"'"}'
}

invoke() {
  local expected=$1 status=0
  shift
  "$repo/dx" "$@" </dev/null > ../out 2> ../err || status=$?
  if [[ $status != "$expected" ]]; then
    cat ../out ../err >&2
    echo "$* returned $status, expected $expected" >&2
    exit 1
  fi
  if (( status )); then cmp /dev/null ../out; fi
}

scoped() {
  local expected=$1 mode=$2
  shift 2
  invoke "$expected" "$mode" "${scope[@]}" "$@"
}

run() {
  scoped 0 run "$entry"
  if (( $# )); then printf '%s\n' "$1" | cmp - ../out
  else cmp /dev/null ../out
  fi
}

connect() {
  printf '(library "app" (depend numbers (path "../%s")))' "$1" > lib.dx
}

# A declaration can be checked before its dependencies or targets exist.
mkdir declaration
printf '%s\n' '(library "demo" (target t (command "missing.dx")))' > declaration/lib.dx
scoped 0 check declaration/lib.dx
scoped 1 build --module declaration/lib.dx -o declaration/module.wasm
grep -Fq 'cannot build a library declaration as a module' ../err
test ! -e declaration/module.wasm
printf '%s\n' '(test "ordinary suite" true)' > declaration/normal.test.dx
scoped 0 test --list declaration
printf '%s\n' 'declaration/normal.test.dx:1:24 ordinary suite' | cmp - ../out
"$repo/dx" check "${scope[@]}" --stdio declaration/lib.dx > ../out <<'EOF'
check
check-source "(library \"app\" (target t (command \"../bad.dx\")))"
check-source "(fn answer [] i32/T 42)"
check
EOF
cat <<EOF | cmp - ../out
$ok
{"ok":false,"diagnostic":"$PWD/declaration/lib.dx:1:35: expected a .dx file relative to the package"}
$ok
$ok
EOF
printf '%s\n' '(fn answer [] i32/T 42)' > declaration/lib.dx
printf '%s\n' '(import lib) (fn value [] i32/T (lib/answer))' > declaration/caller.dx
scoped 0 check declaration/caller.dx
scoped 1 deps declaration
grep -Fq 'expected (library' ../err
printf '%s\n' '(library "demo" (depend missing (path "../missing")))' > declaration/lib.dx
scoped 0 check declaration/lib.dx
scoped 1 check declaration/caller.dx
grep -Fq 'missing/lib.dx' ../err
printf '%s\n' '(fn answer [] i32/T 42)' > declaration/lib.dx
scoped 0 check declaration/caller.dx

invoke 0 deps -h
grep -Fq 'dx deps' ../out
scoped 2 deps --unknown
grep -Fq Usage ../err
scoped 1 deps
grep -Fq lib.dx ../err
program=$'(import std/cli)\n(import numbers/math :as m)\n(fn main [] unit/T (cli/println (m/message)))'
printf %s "$program" > main.dx
printf %s '(fn message [] text/T "local")' > numbers/math.dx
printf %s '(fn value [] text/T "wrong")' > detail.dx
for name in first second; do
  mkdir -p "../$name/src"
  printf %s '(library "arithmetic" (source "src") (expose math))' > "../$name/lib.dx"
  printf %s '(import detail) (fn/private secret [] text/T (detail/value)) (fn message [] text/T (secret))' > "../$name/src/math.dx"
  printf '(fn value [] text/T "%s")' "$name" > "../$name/src/detail.dx"
done
run local
query
connect first

# Resolve checked edits with the same imports as a regular check.
patch='(replace (atom cli/println) cli/eprintln)'
outside='first/lib.dx: outside the granted directory'
invoke 2 select --check --write "$patch" "$entry"
grep -Fq "$outside" ../err
scoped 0 select --check "$patch" "$entry"
grep -Fq 'cli/println => cli/eprintln' ../out
printf %s "$program" | cmp - main.dx
invoke 1 check "$entry"
grep -Fq "$outside" ../err
run first
run first
invoke 1 run "$entry"
grep -Fq "$outside" ../err

# Stale locks invalidate patch and rename previews as well as saved checks.
query
draft='(import numbers/math :as m) (fn result [] text/T (let x (m/message) x))'
patch="check-source \"$draft\" patch (replace (atom x) label)"
rename="check-source \"$draft\" rename --offset 54 label"
preview='{"ok":true,"source":"(import numbers/math :as m) (fn result [] text/T (let label (m/message) label))"}'
query "$patch" "$preview"
query "$rename" "$preview"
printf invalid > dx.lock
stale='app/dx.lock: remove stale dx.lock after removing the last Git dependency'
reject_query "$stale" "$patch"
reject_query "$stale" "$rename"
reject_query "$stale"
scoped 1 run "$entry"
grep -Fq "$stale" ../err
rm dx.lock
query "$patch" "$preview"
query "$rename" "$preview"
query
run first
scoped 0 type "$entry" 3 34
printf '(-> text/T)\n' | cmp - ../out
query 'type 3 34' '{"ok":true,"type":"(-> text/T)"}'
rm lib.dx
query
run local
connect first
query
printf %s '(fn value [] text/T "edited")' > ../first/src/detail.dx
run edited
printf %s '(fn value [] i32/T 1)' > ../first/src/detail.dx
mismatch="$work/first/src/math.dx:1:46: function result expects text/T, got i32/T"
reject_query "$mismatch"
scoped 1 check "$entry"
printf '%s\n' "$mismatch" | cmp - ../err
connect second
query
run second
connect first
reject_query "$mismatch"
scoped 1 run "$entry"
grep -Fq "$mismatch" ../err
connect second
scoped 0 build "$entry" --source-map -o "$PWD/app.wasm"
python3 -I -c 'import json, sys
assert "../second/src/detail.dx" in json.load(sys.stdin)["sources"]' < app.wasm.map
printf %s '(import numbers/math :as m) (test "message" (text/= (m/message) "second"))' > client.test.dx
scoped 0 test "$PWD/client.test.dx"
printf %s "${program/m\/message/m\/secret}" > main.dx
reject_query "$entry:3:34: unbound name 'm/secret'"
printf %s '(import numbers/detail)' > main.dx
scoped 1 check "$entry"
grep -Fq 'not exposed' ../err
printf %s "$program" > main.dx
printf %s '(library "arithmetic" (source "src"))' > ../second/lib.dx
reject_query "$entry:2:1: namespace 'numbers/math' is not exposed by library 'arithmetic'"
scoped 1 run "$entry"
grep -Fq 'not exposed' ../err
scoped 1 test "$PWD/client.test.dx"
grep -Fq 'not exposed' ../err
rm lib.dx
run local
query

# Both arms of the diamond must agree on a single opaque type.
edge() {
  printf '(library "%s" (expose api) (depend %s (path "../%s")))' "$@" > "../$1/lib.dx"
}
item() {
  printf '(struct/opaque T [(s text/T)]) (fn new-item [] T (new T "%s")) (fn read [(x T)] text/T (get x s))' "$1" > ../common/item.dx
}
mkdir ../{left,right,common,other}
shared='(library "common" (expose item))'
printf %s "$shared" > ../common/lib.dx
printf %s "$shared" > ../other/lib.dx
item shared
edge left model common
edge right data common/
printf %s '(import model/item) (fn make [] item/T (item/new-item))' > ../left/api.dx
printf %s '(import data/item :as i) (fn read [(x i/T)] text/T (i/read x))' > ../right/api.dx
diamond='(library "app" (depend factory (path "../left")) (depend query (path "../right")))'
printf %s "$diamond" > lib.dx
scoped 0 deps
mv ../out ../report
scoped 0 deps "$PWD"
cmp ../report ../out
scoped 0 deps ../app
cmp ../report ../out
scoped 0 deps --json
python3 -I - <<'PY'
import json
import pathlib

def library(name, expose, **dependencies):
    path = '.' if name == 'app' else '../' + name
    return dict(name=name, manifest='lib.dx' if path == '.' else path + '/lib.dx',
                source=path, expose=expose, dependencies=dependencies)

assert json.loads(pathlib.Path('../out').read_bytes()) == dict(root='app', libraries=[
    library('app', [], factory='left', query='right'),
    library('common', ['item']),
    library('left', ['api'], model='common'),
    library('right', ['api'], data='common'),
])
PY
[[ $(grep -Fo '(library "common"' ../report | wc -l) == 1 ]]
grep -Fq '(depend "data" "common")' ../report
printf %s '(import factory/api :as f) (import query/api :as q) (import std/cli) (fn main [] unit/T (cli/println (q/read (f/make))))' > main.dx
query
run shared
item changed
run changed
edge right data other
conflict="other/lib.dx: conflicting library 'common': app -> left -> common (common/lib.dx) and app -> right -> common (other/lib.dx)"
reject_query "$conflict"
scoped 1 run "$entry"
grep -Fq "$conflict" ../err
scoped 1 deps
grep -Fq "$conflict" ../err
edge right data common/
printf %s '(library "common" (depend parent (path "../app")))' > ../common/lib.dx
cycle='common/lib.dx: library dependency cycle: app -> left -> common -> app'
reject_query "$cycle"
scoped 1 deps --json
grep -Fq "$cycle" ../err
printf %s "$shared" > ../common/lib.dx
query
run changed

# Only the chosen binding changes after both providers have loaded.
chosen() {
  scoped 0 deps --json
  python3 -I -c 'import json, sys
libs = json.load(sys.stdin)["libraries"]
assert next(lib for lib in libs if lib["name"] == "bridge")["dependencies"]["chosen"] == sys.argv[1]' "$1" < ../out
}
mkdir ../bridge
printf %s '(fn value [] i32/T 42)' > ../left/api.dx
printf %s '(fn value [] bool/T true)' > ../right/api.dx
printf %s '(import chosen/api :as c) (fn (unused A) [(x A)] i32/T (c/value))' > ../bridge/api.dx
edge bridge chosen left
printf '%s (depend link (path "../bridge")))' "${diamond%)}" > lib.dx
printf %s '(import factory/api :as a) (import query/api :as b) (import link/api) (fn main [] unit/T ())' > main.dx
query
run
chosen left
edge bridge chosen right
chosen right
scoped 1 check "$entry"
grep -Eq 'bridge/api\.dx:.*expects i32/T, got bool/T' ../err
fresh=$(<../err)
reject_query "$fresh"
scoped 1 run "$entry"
grep -Fq "$fresh" ../err
exec {input}>&-
wait "$pid"
pid=
