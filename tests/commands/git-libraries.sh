#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/git-fixture.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx pinned libraries XXXXXX")
trap 'rm -rf -- "$work"' EXIT

plan() {
  printf '(library "%s" (depend n (git "../%s" "%s")))' "${2-app}" "$name" "$1" > lib.dx
}

snapshot() (
  set -e
  cd "$lib"
  fixture_git add .
  fixture_git commit -qm Snapshot
  fixture_git rev-parse HEAD
)

reject() {
  local reason=$1
  shift
  check 1 "$@"
  grep -Fq "$reason" ../err || { cat ../err >&2; exit 1; }
}

# Keep a caller open across a changed lock, a damaged unimported asset and a repair.
check_evaluation_refresh() (
  local client=$PWD
  work=$(mktemp -d "$work/evaluation.XXXXXXXX")
  source "$repo/tests/stdio-session.sh"
  cd "$work"
  mkdir _build
  cp -R "$client/_build/dx-deps" _build/
  plan "$first"
  cp "$client/dx.lock" dx.lock
  start_timed_session 90 "$repo/dx" eval ${compiler[@]+"${compiler[@]}"} --workspace . --import n/api --stdio
  query_message() {
    printf '%s\n' '(text/code-unit-length (api/message))' >&3
    expect_line "{\"ok\":true,\"type\":\"i32/T\",\"value\":\"$1\"}" 30
  }
  query_message 9
  query_message 9
  printf '#define VALUE 43\r\n' > "$cached/share/include/greeting.h"
  printf '%s\n' '(text/code-unit-length (api/message))' >&3
  expect_line "{\"ok\":false,\"diagnostic\":\"$cached: Git dependency content differs from dx.lock (locked library \\\"messages\\\")\"}"
  cp "$client/$cached/share/include/greeting.h" "$cached/share/include/greeting.h"
  query_message 9
  plan "$second"
  cp "$client/../second-$format" dx.lock
  query_message 3
  plan "$first"
  cp "$client/dx.lock" dx.lock
  query_message 9
  stop_session

  # Exercise the staged lock without changing the project that supplied the snapshots.
  mkdir proposal
  cp lib.dx dx.lock proposal/
  start_timed_session 90 "$repo/dx" eval ${compiler[@]+"${compiler[@]}"} --workspace . --candidate proposal --import n/api --stdio
  query_message 9
  mv proposal/dx.lock original
  printf '%s\n' '(text/code-unit-length (api/message))' >&3
  expect_line '{"ok":false,"diagnostic":"candidate: dx.lock: missing dx.lock for the Git dependencies in lib.dx"}'
  cp -p original proposal/dx.lock
  query_message 9
  sed '1s/^{/!/' original > proposal/dx.lock
  touch -r original proposal/dx.lock
  printf '%s\n' '(text/code-unit-length (api/message))' >&3
  expect_line '{"ok":false,"diagnostic":"candidate: dx.lock: invalid JSON"}'
  (cd proposal && plan "$second")
  cp "$client/../second-$format" proposal/dx.lock
  query_message 3
  cp lib.dx dx.lock proposal/
  query_message 9
  stop_session
  cmp dx.lock original
)

# Recreate the earlier inventory at the same revision by leaving out just the header.
check_shared_upgrade() (
  local dir="$work/upgrade-$1"
  mkdir "$dir"
  cd "$dir"
  plan "$2"
  check 0 fetch --print-lock
  sed "s/$2/$3/" ../out > dx.lock
  cp dx.lock ../before-share
  plan "$3"
  reject 'Review the additional share/ files' fetch
  reject 'Review the additional share/ files' fetch --locked
  cmp dx.lock ../before-share
  check 0 fetch --print-lock
  cmp dx.lock ../before-share
  mv ../out ../with-share
  check 0 deps --json --compare-lock dx.lock --candidate ../with-share --files
  grep -Fq '"added":["share/include/greeting.h"]' ../out
  sed 's/"digest": "[0-9a-f]*"/"digest": "0000000000000000000000000000000000000000000000000000000000000000"/' ../before-share > dx.lock
  cp dx.lock ../wrong-digest
  reject 'Pinned Git content differs' fetch --print-lock
  [[ ! -s ../out ]] || exit 1
  if grep -Fq 'Review the additional share/' ../err; then exit 1; fi
  cmp dx.lock ../wrong-digest
)

# Search a pinned revision before the project has a manifest or a cache.
check_registry() (
  local name="registry $1" lib="$work/registry $1" revision
  fixture_git init -q --object-format="$1" "$lib"
  mkdir -p "$lib"/{stable/data/reader/fixture,other,.hidden,_build,node_modules,link}
  printf '%s\n' '(fn total [] i32/T 1)' > "$lib/lib.dx"
  printf '%s\n' '; @module' '; @subject stream' '' '(library "reader" (expose csv/file))' > "$lib/stable/data/reader/lib.dx"
  printf '%s\n' '(library "reader" (expose json))' > "$lib/other/lib.dx"
  printf '%s\n' '(export/fn value [] i32/T 42) ; Returns the sample value.' > "$lib/other/json.dx"
  ln -s ../other/lib.dx "$lib/link/lib.dx"
  for invalid in .hidden _build node_modules stable/data/reader/fixture; do
    printf '\xff' > "$lib/$invalid/lib.dx"
  done
  printf '\xff' > "$lib/stable/data/reader/source.dx"
  revision=$(snapshot)
  check 0 deps --registry --json "$lib"
  cp ../out ../expected
  printf '(library "incomplete"' > "$lib/other/lib.dx"
  check 0 fetch --workspace .. --registry "../$name" "$revision" --json .
  cmp ../expected ../out
  check 0 fetch --registry "../$name" "$revision" --subject stream --json --exposes csv/file --name reader
  printf '%s\n' '{"format":"dx-registry-v1","packages":[{"name":"reader","directory":"stable/data/reader","source":".","expose":["csv/file"],"targets":[],"subjects":["stream"]}]}' | cmp - ../out
  check 0 fetch --registry "../$name" "$revision" --name missing
  printf '(registry)\n' | cmp - ../out
  reject 'other/lib.dx:' fetch --registry "../$name" "$(snapshot)" --name missing
  [[ ! -s ../out ]] || false
  reject 'full lowercase Git commit' fetch --registry ../absent main
  check 2 fetch --registry "../$name"
  check 2 fetch --registry "../$name" "$revision" --name one --name two
  check 2 fetch --registry "../$name" "$revision" --print0
  check 2 fetch --registry "../$name" "$revision" --affected other
  check 2 fetch --locked --registry "../$name" "$revision"
  [[ ! -e lib.dx && ! -e dx.lock && ! -e _build ]] || false

  mkdir "$work/buyer-$1"
  cd "$work/buyer-$1"
  echo '(library "buyer")' > lib.dx
  cp lib.dx ../accepted
  local review='../registry review'
  check 2 fetch --registry "../$name" "$revision" --directory other
  check 2 fetch --registry "../$name" "$revision" --json --propose data "$review"
  check 2 fetch --registry "../$name" "$revision" --propose data "$review" --json
  check 2 deps --registry --propose data "$review"
  check 2 fetch --registry "../$name" "$revision" --with-lock
  check 2 fetch --registry "../$name" "$revision" --propose data "$review" --with-lock --with-lock
  reject '2 matching registry packages' fetch --registry "../$name" "$revision" --name reader --propose data "$review" --with-lock
  reject '2 matching registry packages' fetch --registry "../$name" "$revision" --name reader --propose data "$review"
  grep -Fq '"other", "stable/data/reader"' ../err
  reject 'No matching registry package' fetch --registry "../$name" "$revision" --name absent --propose data "$review"
  reject 'No matching registry package at "other"' fetch --registry "../$name" "$revision" --subject data \
    --propose data "$review" --directory other
  [[ ! -e $review && ! -e _build && ! -e dx.lock && ! -s ../out ]] || false
  cmp lib.dx ../accepted
  check 0 fetch --workspace .. --registry "../$name" "$revision" --name reader --propose data "$review" --directory other .
  [[ ! -e _build && ! -e dx.lock && ! -e $review/dx.lock && ! -s ../out ]] || false
  cmp lib.dx "$review/base/lib.dx"
  grep -Fq "(depend data (git \"../$name\" \"$revision\" \"other\"))" "$review/lib.dx"
  check 0 fetch --plan --summary --candidate "$review"
  grep -Fq 'directory "other"' ../out
  reject 'Invalid Git UTF-8 in "fixture/lib.dx"' fetch --registry "../$name" "$revision" --subject stream --propose data ../broken --with-lock
  [[ ! -e ../broken && ! -e dx.lock && ! -s ../out ]] || false
  cmp lib.dx ../accepted

  # Resolve the selected revision in one trip and compare it with both separate steps.
  local trace="$work/trace-$1" combined="../combined-$1"
  mkdir -p "$trace/real"
  ln -s "$(type -P git)" "$trace/real/git"
  (set -C; cat > "$trace/git" <<'SH'
#!/bin/sh
if [ "${5-}" = fetch ]; then printf '%s\n' fetch >> "${0%/*}/calls"; fi
exec "${0%/*}/real/git" "$@"
SH
  )
  chmod +x "$trace/git"
  PATH="$trace:$PATH" check 0 fetch --workspace .. --registry "../$name" "$revision" --name reader \
    --propose data "$combined" --with-lock --directory other .
  printf 'fetch\n' | cmp - "$trace/calls"
  [[ ! -e dx.lock && -s $combined/dx.lock && ! -s ../out ]] || false
  cmp lib.dx ../accepted
  check 0 fetch --resolve-update "$review"
  diff -r "$combined" "$review"

  # An identical commit in a different repository still requires its own fetch.
  mkdir "$work/unavailable-$1"
  (
    cd "$work/unavailable-$1"
    printf '(library "app" (depend separate (git "../missing" "%s" "other")))\n' "$revision" > lib.dx
    PATH="$trace:$PATH" check 1 fetch --registry "../$name" "$revision" --exposes json --propose data ../incomplete --with-lock
    grep -Fq 'missing' ../err
    printf 'fetch\nfetch\nfetch\n' | cmp - "$trace/calls"
    [[ ! -e ../incomplete && ! -e dx.lock ]] || false
  )
  printf '%s\n' '(import data/json)' '(test "use the selected package" (= (json/value) 42))' > use.test.dx
  # Check an unsaved call against the proposed Git snapshot before installing its manifest.
  tail -n 1 use.test.dx > ../trial
  check 0 fix --suggest-import --json --candidate "$combined" --stdin-file use.test.dx < ../trial
  printf '%s\n' '[{"target":"data/json","name":"json/value","signature":"(fn value [] i32/T)","documentation":"Returns the sample value."}]' | cmp - ../out
  check 0 fix --import data/json --candidate "$combined" --stdin-file use.test.dx < ../trial
  { printf '(import data/json)\n\n'; cat ../trial; } | cmp - ../out
  cp -R "$combined" "../stale-$1"
  sed 's/"digest": "[0-9a-f]*"/"digest": "0000000000000000000000000000000000000000000000000000000000000000"/' \
    "$combined/dx.lock" > "../stale-$1/dx.lock"
  check 2 fix --suggest-import --candidate "../stale-$1" --stdin-file use.test.dx < ../trial
  grep -Fq 'candidate lock:' ../err
  [[ ! -s ../out && ! -e dx.lock ]] || false
  check 0 test --candidate "$review" use.test.dx
  grep -Fq '1 passed' ../out
  cmp lib.dx ../accepted
  [[ ! -e dx.lock ]] || false
  check 0 fetch --accept-update "$review"
  cmp lib.dx "$review/lib.dx"
  cmp dx.lock "$review/dx.lock"
  check 0 test use.test.dx
  mv "$review" "../review-$1"
)

exercise() (
  local format=$1 name="provider $1" lib="$work/provider $1"
  fixture_git init -q --object-format="$format" "$work/app-$format"
  fixture_git init -q --object-format="$format" "$lib"
  cd "$work/app-$format"
  check_registry "$format"
  entry=$PWD/main.dx
  mkdir -p "$lib/src" "$lib/wit/examples" "$lib/host/default/examples" "$lib/host/compact"
  printf '%s\n' 'package dx:messages@1.0.0;' 'interface greeting { message: func() -> string; }' > "$lib/wit/api.wit"
  printf '%s\n' 'world app { export greeting; }' > "$lib/wit/app.wit"
  printf '\xff' > "$lib/wit/examples/ignored.wit"
  printf '%s\n' '{"id":"default","module":"dx:messages/greeting@1.0.0","platform":"linux-x86-64","abi":"component","features":[],"functions":[{"name":"message","signature":"() -> string","grant":"greeting"}]}' > "$lib/host/default/provider.json"
  sed 's/"default"/"compact"/' "$lib/host/default/provider.json" > "$lib/host/compact/provider.json"
  printf '\xff' > "$lib/host/default/build.json"
  printf '\xff' > "$lib/host/default/examples/provider.json"
  printf %s '(library "messages" (source "src") (expose api))' > "$lib/lib.dx"
  printf %s '(import value) (export/fn message [] text/T (value/get-message))' > "$lib/src/api.dx"
  settings='src/labels 🌱.json'
  printf %s '{"message":"pinned 🙂"}' > ../data
  printf '%s\n' '(import "labels 🌱.json" :as cfg) (export/fn get-message [] text/T (cfg/message))' > ../source
  cp ../data "$lib/$settings"
  printf '\xff' > "$lib/src/example.json"
  cp ../source "$lib/src/value.dx"
  printf %s '(import "example.json" :as example)' > "$lib/src/unused.dx"
  printf ignored > "$lib/README"
  before_share=$(snapshot)
  mkdir -p "$lib/share/include"
  printf '#define VALUE 42\r\n' > "$lib/share/include/greeting.h"
  printf '\xff' > "$lib/share/unlisted.wit"
  first=$(snapshot)
  printf %s '(export/fn get-message [] text/T "new")' > "$lib/src/value.dx"
  printf '#define VALUE 43\r\n' > "$lib/share/include/greeting.h"
  second=$(snapshot)
  printf 'broken worktree' > "$lib/src/value.dx"
  printf %s '(import std/cli) (import n/api) (fn main [] unit/T (cli/println (api/message)))' > main.dx
  printf %s '(import std/text) (import n/api) (test "pin" (text/= (api/message) "pinned 🙂"))' > app.test.dx
  plan HEAD
  reject 'full lowercase commit ID' fetch
  plan "$first"
  reject dx.lock check "$entry"

  check_shared_upgrade "$format" "$before_share" "$first"
  check 0 fetch --print-lock .
  cmp ../out ../with-share
  mv ../out "../candidate-$format"
  # A first proposal can supply the only lock without publishing it.
  check 0 fetch --locked --unpack n "../first preview-$format" --candidate "../candidate-$format" .
  printf 'messages %s\n' "$first" | cmp - ../out
  printf '#define VALUE 42\r\n' | cmp - "../first preview-$format/share/include/greeting.h"
  [[ ! -e dx.lock && ! -e dx.lock.dx-stage ]] || exit 1
  printf '%s\n' '{"version":2,"roots":{},"libraries":{}}' |
    check 0 deps --compare-lock - --candidate "../candidate-$format"
  grep -Fq '(package "messages"' ../out
  check 0 deps --json --wit --dependency n --candidate - --api < "../candidate-$format"
  grep -Fq '"functions":{"message":"() -> string"}' ../out
  grep -Fq '"exports":{"dx:messages/greeting@1.0.0":null}' ../out
  mv ../out "../package-$format.json"
  check 0 deps --wit --dependency n --candidate "../candidate-$format" --compare-api "../package-$format.json"
  printf '%s\n' '(wit-package-api-changes)' | cmp - ../out
  test ! -e dx.lock
  # Check the caller and a nested module without installing the proposed lock.
  check 0 check --candidate "../candidate-$format" "$entry"
  cmp /dev/null ../out
  cmp /dev/null ../err
  mkdir nested
  cp main.dx nested/main.dx
  check 0 check --workspace .. --find-library --candidate - nested/main.dx < "../candidate-$format"
  check 0 check --as-module --candidate "../candidate-$format" nested/main.dx
  cp app.test.dx nested/pin.dx
  check 0 test --workspace .. --find-library --list --candidate - nested/pin.dx < "../candidate-$format"
  grep -Eq '^nested/pin\.dx:1:[0-9]+ pin$' ../out
  ln -s "app-$format" "../current-$format"
  check 0 test --as-module --filter pin --candidate "../candidate-$format" "$work/current-$format/nested/pin.dx"
  grep -Fxq "ok $work/current-$format/nested/pin.dx · pin" ../out
  grep -Fxq '1 passed, 0 failed, 0 file errors' ../out
  [[ ! -e dx.lock && ! -e dx.lock.dx-stage ]] || exit 1
  # Acceptance must preserve the reviewed bytes even when the lock is new.
  { printf '\r\n'; cat "../candidate-$format"; printf '\t'; } > "../reviewed-$format"
  check 0 fetch --accept-lock - . < "../reviewed-$format"
  cmp /dev/null ../out
  cmp dx.lock "../reviewed-$format"
  mv dx.lock "../installed-$format"
  check 0 fetch
  cmp dx.lock "../candidate-$format"
  printf 'messages %s\n' "$first" | cmp - ../out
  cp dx.lock ../original
  digest=$(python3 -I - "$first" "$settings" <<'PY'
import hashlib
import json
import pathlib
import re
import sys

raw = pathlib.Path('dx.lock').read_bytes()
lock = json.loads(raw)
pin = lock['libraries']['messages']
assert lock['roots']['n'] == 'messages'
assert pin['commit'] == sys.argv[1]
assert re.fullmatch('[a-f0-9]{64}', pin['digest'])
assert pin['files'] == sorted(['host/compact/provider.json', 'host/default/provider.json',
                               'lib.dx', 'share/include/greeting.h', 'src/api.dx', 'src/unused.dx', 'src/value.dx', sys.argv[2],
                               'wit/api.wit', 'wit/app.wit'])
cache = pathlib.Path('_build/dx-deps') / pin['digest']
lines = ''.join(f"{hashlib.sha256((cache / name).read_bytes()).hexdigest()}  {name}\n" for name in pin['files'])
assert hashlib.sha256(lines.encode()).hexdigest() == pin['digest']
pathlib.Path('../altered').write_bytes(raw.replace(pin['digest'].encode(), b'0' * 64, 1))
print(pin['digest'])
PY
)
  cached=_build/dx-deps/$digest
  value=$cached/src/value.dx
  cmp ../source "$value"
  cmp ../data "$cached/$settings"
  cmp "$lib/wit/api.wit" "$cached/wit/api.wit"
  cmp "$lib/wit/app.wit" "$cached/wit/app.wit"
  printf '#define VALUE 42\r\n' | cmp - "$cached/share/include/greeting.h"
  test ! -e "$cached/share/unlisted.wit"
  test ! -e "$cached/wit/examples/ignored.wit"
  cmp "$lib/host/default/provider.json" "$cached/host/default/provider.json"
  test ! -e "$cached/host/default/build.json"
  test ! -e "$cached/host/default/examples/provider.json"
  cp ../altered dx.lock
  reject 'differs from dx.lock' fetch
  cmp ../altered dx.lock
  cp ../original dx.lock
  rm -r "$cached"
  check 0 fetch --locked .
  cmp ../original dx.lock
  mv "$lib" "$lib.offline"
  check 0 fetch --locked --export "../saved-$format" .
  diff -r "../saved-$format" _build/dx-deps
  mv _build/dx-deps "../local-$format"
  check 0 fetch --locked --from "../saved-$format" .
  diff -r "../saved-$format" _build/dx-deps
  cmp ../original dx.lock
  # Only the lock inventory can contribute an implementation to the offline index.
  mkdir "$cached/host/unlisted"
  sed 's/"default"/"unlisted"/' "$cached/host/default/provider.json" > "$cached/host/unlisted/provider.json"
  check 0 fetch --locked --unpack n "../unpacked-$format"
  printf 'messages %s\n' "$first" | cmp - ../out
  diff -r "../saved-$format/$digest" "../unpacked-$format"
  printf '#define VALUE 42\r\n' | cmp - "../unpacked-$format/share/include/greeting.h"
  cmp ../original dx.lock
  index=(deps --json --wit --provider-dependency n)
  check 0 "${index[@]}"
  python3 -I - "$cached" <<'PY'
import json
from pathlib import Path
import sys

report = json.loads(Path('../out').read_bytes())
entry = json.loads(Path('dx.lock').read_bytes())['libraries']['messages']
assert report == {
    'dependency': {'nickname': 'n', 'library': 'messages', 'directory': sys.argv[1]},
    'git': {key: entry[key] for key in ('repository', 'commit', 'digest')},
    'package': 'dx:messages@1.0.0', 'interfaces': ['dx:messages/greeting@1.0.0'],
    'worlds': ['dx:messages/app@1.0.0'], 'providers': ['compact', 'default'],
}
PY
  printf changed > "$cached/host/compact/provider.json"
  reject 'differs from dx.lock' "${index[@]}"
  rm "$cached/host/compact/provider.json"
  ln -s ../default/provider.json "$cached/host/compact/provider.json"
  reject 'host/compact/provider.json' "${index[@]}"
  rm "$cached/host/compact/provider.json"
  cp "$lib.offline/host/compact/provider.json" "$cached/host/compact/provider.json"
  check 0 check "$entry"
  # The aliased package and its imported data are inputs even with Git offline.
  check 0 test --list --affected "$cached/$settings" app.test.dx
  cp ../out ../pinned-names
  check 0 test --list --affected "$value" app.test.dx
  cmp ../out ../pinned-names
  check 0 test --affected dx.lock app.test.dx
  grep -Fxq '1 passed, 0 failed, 0 file errors' ../out
  # The loader must keep the locked snapshot even when a draft names its cache path.
  check 0 check --stdio "$entry" <<REQUESTS
check-import "$value" "("
check
REQUESTS
  cmp /dev/null ../err
  cmp - ../out <<EXPECTED
{"ok":false,"diagnostic":"$value: not an editable import of main.dx"}
{"ok":true}
EXPECTED
  cmp ../source "$value"
  check 0 build "$entry" -o app.wasm --source-map
  python3 -I - "$value" "$cached/$settings" <<'PY'
import json
import pathlib
import re
import sys
from urllib.parse import unquote

sources = json.loads(pathlib.Path('app.wasm.map').read_bytes())['sources']
assert sys.argv[1] in sources, sources
# Split before decoding so an escaped slash cannot introduce a directory.
paths = []
for path in sources:
    assert not re.search(r'%(?![0-9A-Fa-f]{2})', path), path
    paths.append([unquote(part, errors='strict') for part in path.split('/')])
assert sys.argv[2].split('/') in paths, sources
PY
  check 0 run "$entry"
  printf 'pinned 🙂\n' | cmp - ../out
  # The generated caller can see the public API and its locked data while Git is offline.
  check 0 eval --workspace . --import n/api '(api/message)'
  printf '"pinned 🙂" : text/T\n' | cmp - ../out
  reject "namespace 'n/value' is not exposed" eval --workspace . --import n/value '(value/get-message)'
  check 0 test app.test.dx
  grep -Fq '1 passed' ../out

  page='review notes.Md'
  cat > "$page" <<'MD'
# Messages

```dx
(import std/text)
(import n/api)
(test "nonempty" (! (text/= (api/message) "")))
```

```dx
(import std/text)
(import n/api)
(test "pinned text" (text/= (api/message) "pinned 🙂"))
```
MD
  check 0 test "$page"
  grep -Fxq '2 passed, 0 failed, 0 file errors' ../out
  check 0 test --list "$page"
  cp ../out ../installed-list
  cp "$page" nested/README.md
  check 0 test --workspace .. --find-library --filter nonempty --list --candidate - \
    "$work/current-$format/nested/README.md" < "../candidate-$format"
  grep -Fq "$work/current-$format/nested/README.md:6:" ../out

  # Offline verification covers both WIT files even for a pure dX consumer.
  printf changed > "$cached/wit/api.wit"
  reject 'differs from dx.lock' deps --wit --dependency n --candidate "../candidate-$format" --compare-api "../package-$format.json"
  cmp /dev/null ../out
  reject 'differs from dx.lock' "${index[@]}"
  reject 'differs from dx.lock' check --candidate "../candidate-$format" "$entry"
  reject 'differs from dx.lock' test --candidate "../candidate-$format" app.test.dx
  reject 'differs from dx.lock' test --list --candidate "../candidate-$format" "$page"
  cmp /dev/null ../out
  reject 'differs from dx.lock' test --candidate "../candidate-$format" "$page"
  cmp /dev/null ../out
  cmp /dev/null ../out
  reject 'differs from dx.lock' check "$entry"
  cp "$lib.offline/wit/api.wit" "$cached/wit/api.wit"
  rm "$cached/wit/app.wit"
  reject 'wit/app.wit' deps
  cp "$lib.offline/wit/app.wit" "$cached/wit/app.wit"

  # Warm builds must still verify shared files that the dX code does not read.
  printf edited > "$cached/share/include/greeting.h"
  reject 'differs from dx.lock' run "$entry"
  reject 'differs from dx.lock' check "$entry"
  printf '#define VALUE 42\r\n' > "$cached/share/include/greeting.h"
  # The full snapshot includes unused sources and imported data.
  printf changed > "$cached/src/unused.dx"
  reject 'differs from dx.lock' run "$entry"
  reject 'differs from dx.lock' test app.test.dx
  cp "$lib.offline/src/unused.dx" "$cached/src/unused.dx"
  printf %s '{"message":"pinned 😀"}' > "$cached/$settings"
  reject 'differs from dx.lock' test app.test.dx
  cp ../data "$cached/$settings"
  rm dx.lock
  reject dx.lock run "$entry"
  reject dx.lock test app.test.dx
  cp ../original dx.lock
  check 0 deps
  grep -Fq "$first" ../out
  check 0 deps --json
  python3 -I - "$first" "$digest" <<'PY'
import json
import pathlib
import sys

pin = json.loads(pathlib.Path('dx.lock').read_bytes())['libraries']['messages']
reported = json.loads(pathlib.Path('../out').read_bytes())['libraries'][1]['git']
assert reported == dict(repository=pin['repository'], commit=sys.argv[1], digest=sys.argv[2])
PY
  printf broken > "$value"
  reject 'differs from dx.lock' deps
  reject 'differs from dx.lock' run "$entry"
  reject 'differs from dx.lock' check "$entry"
  reject 'differs from dx.lock' test app.test.dx
  rm "$value"
  reject value.dx run "$entry"
  cp ../source "$value"

  # Failed updates leave the last usable lock intact.
  plan "$second"
  reject 'stale Git dependency' run "$entry"
  check 1 fetch
  cmp ../original dx.lock
  mv "$lib.offline" "$lib"
  plan "$second" messages
  reject 'conflicting library' fetch
  cmp ../original dx.lock
  plan "$second"
  check 0 fetch --print-lock
  mv ../out "../second-$format"
  check 0 check --candidate "../second-$format" "$entry"
  check 0 build --candidate "../second-$format" "$entry" -o "../preview-$format.wasm"
  cmp /dev/null ../out
  ln -s "app-$format" "../client-$format"
  check 0 build --candidate - "$work/client-$format/main.dx" < "../second-$format"
  cmp ../out "../preview-$format.wasm"
  check_evaluation_refresh
  check 0 deps --json --candidate "../second-$format"
  grep -Fq "$second" ../out
  cp ../out ../proposed-graph
  check 0 deps --json --candidate - < "../second-$format"
  cmp ../out ../proposed-graph
  check 0 fetch --locked --unpack n "../next preview-$format" --candidate - < "../second-$format"
  printf 'messages %s\n' "$second" | cmp - ../out
  printf '#define VALUE 43\r\n' | cmp - "../next preview-$format/share/include/greeting.h"
  printf '#define VALUE 42\r\n' | cmp - "../unpacked-$format/share/include/greeting.h"
  cmp dx.lock ../original
  # Only the exposed namespace in src contributes to the API, even when an internal export changes.
  check 0 deps --json --compare-lock ../original --candidate - --api < "../second-$format"
  grep -Fq '"modified":["share/include/greeting.h","src/value.dx"],"api":{"exposed":[],"hidden":[],"members":[]}' ../out
  cp ../out ../api-review
  printf '%s\n' '{"version":2,"roots":{},"libraries":{}}' |
    check 0 deps --compare-lock - --candidate "../second-$format" --api
  grep -Fq '(exposed "api")' ../out
  grep -Fq '(member "api/message"' ../out
  grep -Fq '(after (fn message [] text/T))' ../out
  if grep -Fq 'get-message' ../out; then exit 1; fi
  # The signature still checks but the caller expects the earlier behavior.
  check 1 test --candidate - app.test.dx < "../second-$format"
  grep -Fq 'FAIL pin (returned false)' ../err
  cp ../out ../proposed-out
  cp ../err ../proposed-failure
  check 1 test --jobs 2 --candidate - . < "../second-$format"
  cmp ../proposed-out ../out
  cmp ../proposed-failure ../err
  check 0 test --list --candidate "../second-$format" .
  grep -Fq 'app.test.dx:1:' ../out
  # Only the proposal matches the revised manifest until the original pin is restored.
  reject 'stale Git dependency' test .
  cmp dx.lock ../original
  # The same two fenced suites must report the same positions before and after acceptance.
  check 0 test --list --candidate "../second-$format" "$page"
  cmp ../installed-list ../out
  cp ../out ../proposed-list
  check 0 test --filter nonempty --candidate - "$page" < "../second-$format"
  printf 'ok %s · nonempty\n1 passed, 0 failed, 0 file errors\n' "$page" | cmp - ../out
  check 1 test --jobs 2 --candidate - "$page" < "../second-$format"
  grep -Fxq '1 passed, 1 failed, 0 file errors' ../out
  grep -Fq "$page:12:" ../err
  grep -Fq 'FAIL pinned text (returned false)' ../err
  grep -Fq '(text/= (api/message) "pinned 🙂")' ../err
  cp ../out ../page-out
  cp ../err ../page-error
  # A streamed lock supplies every reviewer, including tests in independent fences.
  check 0 test --list --candidate - app.test.dx "$page" < "../second-$format"
  cp ../out ../mixed-list
  check 1 test --jobs 2 --candidate - app.test.dx "$page" < "../second-$format"
  grep -Fxq '1 passed, 2 failed, 0 file errors' ../out
  cp ../out ../mixed-tests
  cp ../err ../mixed-errors
  # The accepted lock must never fill in for a missing lock in the proposal.
  local proposal="../next graph-$format"
  cp lib.dx ../next-declaration
  plan "$first"
  check 0 test .
  grep -Fq '1 passed, 0 failed, 0 file errors' ../out
  reject 'Expected a direct Git dependency' fetch --prepare-update "$proposal" --pin missing "$second"
  [[ ! -e $proposal ]] || false
  check 0 fetch --prepare-update "$proposal" --pin n "$second"
  cmp lib.dx "$proposal/base/lib.dx"
  cmp dx.lock "$proposal/base/dx.lock"
  cmp ../next-declaration "$proposal/lib.dx"
  cmp dx.lock "$proposal/dx.lock"
  rm "$proposal/dx.lock"
  reject 'missing dx.lock' check --candidate "$proposal" "$entry"
  reject 'missing dx.lock' build --candidate "$proposal" "$entry"
  cmp /dev/null ../out
  reject 'missing dx.lock' deps --candidate "$proposal"
  cmp /dev/null ../out
  reject 'missing dx.lock' deps --compare-lock dx.lock --candidate "$proposal"
  cmp /dev/null ../out
  if grep -Fq 'run dx fetch' ../err; then exit 1; fi
  ln -s "../second-$format" "$proposal/dx.lock"
  reject 'Expected a readable dx.lock' test --list --candidate "$proposal" "$page"
  rm "$proposal/dx.lock"
  check 0 fetch --resolve-update "$proposal"
  cmp "../second-$format" "$proposal/dx.lock"
  check 0 deps --json --candidate "$proposal"
  cmp ../out ../proposed-graph
  check 0 deps
  grep -Fq "$first" ../out
  check 0 deps --json --compare-lock - --candidate "$proposal" --api < dx.lock
  cmp ../api-review ../out
  check 0 check --candidate "$proposal" "$entry"
  check 0 build --candidate "$proposal" "$entry"
  cmp ../out "../preview-$format.wasm"
  wasmtime run -W gc=y,function-references=y "../preview-$format.wasm" > ../preview-result
  printf 'new\n' | cmp - ../preview-result
  check 0 run "$entry"
  printf 'pinned 🙂\n' | cmp - ../out
  check 0 test --list --candidate "$proposal" "$page"
  cmp ../proposed-list ../out
  check 1 test --jobs 2 --candidate "$proposal" "$page"
  cmp ../page-out ../out
  cmp ../page-error ../err
  check 0 test --list --candidate "$proposal" app.test.dx "$page"
  cmp ../mixed-list ../out
  check 1 test --jobs 1 --candidate "$proposal" app.test.dx "$page"
  cmp ../mixed-tests ../out
  cmp ../mixed-errors ../err
  check 1 test --candidate "$proposal" app.test.dx
  cmp ../proposed-out ../out
  cmp ../proposed-failure ../err
  check 0 test app.test.dx
  check 0 test "$page"
  cmp dx.lock ../original
  cp "$proposal/lib.dx" lib.dx
  reject 'candidate lock' test --list --candidate "../candidate-$format" "$page"
  cmp /dev/null ../out
  reject 'stale Git dependency' check "$entry"
  reject 'stale Git dependency' test --list --affected "$value" app.test.dx
  cmp ../original dx.lock
  check 0 fetch
  # The suite now resolves through a different package directory.
  check 1 test --list --affected "$value" app.test.dx
  cmp /dev/null ../out
  grep -Fxq 'No tests found' ../err
  check 0 test --list --affected dx.lock app.test.dx
  cmp ../out ../pinned-names
  check 0 check "$entry"
  reject 'candidate lock' check --candidate "../candidate-$format" "$entry"
  check 1 test app.test.dx
  cmp ../out ../proposed-out
  cmp ../err ../proposed-failure
  check 0 test --list "$page"
  cmp ../out ../proposed-list
  check 1 test --jobs 1 "$page"
  cmp ../out ../page-out
  cmp ../err ../page-error
  check 0 deps --json
  cmp ../out ../proposed-graph
  check 1 test app.test.dx "$page"
  cmp ../mixed-tests ../out
  cmp ../mixed-errors ../err
  check 0 deps --json --compare-lock ../original --api
  cmp ../api-review ../out
  reject 'candidate lock: dx.lock: stale Git dependency' test --list --candidate "../candidate-$format" app.test.dx
  cmp /dev/null ../out
  check 0 build "$entry" -o -
  cmp ../out "../preview-$format.wasm"
  check 0 run "$entry"
  printf 'new\n' | cmp - ../out
  cp dx.lock ../updated
  python3 -I -c 'import json, sys
assert json.load(sys.stdin)["libraries"]["messages"]["files"] == [
    "host/compact/provider.json", "host/default/provider.json", "lib.dx", "share/include/greeting.h",
    "src/api.dx", "src/unused.dx", "src/value.dx", "wit/api.wit", "wit/app.wit"]' < dx.lock
  printf %s '(library "app")' > lib.dx
  reject 'stale dx.lock' deps
  mv dx.lock "../last-$format"
  check 0 deps --compare-lock "../last-$format" --api
  grep -Fq '(hidden "api")' ../out
  grep -Fq '(member "api/message"' ../out
  grep -Fq '(before (fn message [] text/T))' ../out
  [[ ! -e dx.lock ]] || exit 1
  mv "../last-$format" dx.lock
  # A well-formed lock can still point to a module with an invalid source export.
  cp "$lib/src/api.dx" "../public-$format"
  printf '%s\n' '(export/fn message [] text/T "ok")' '(export missing)' > "$lib/src/api.dx"
  revision=$(snapshot)
  plan "$revision"
  check 0 fetch --print-lock
  mv ../out "../invalid-$format"
  reject 'unknown export missing' deps --json --compare-lock dx.lock --candidate "../invalid-$format" --api
  cmp /dev/null ../out
  cmp ../updated dx.lock
  mv "../public-$format" "$lib/src/api.dx"
  cp ../source "$lib/src/value.dx"
  printf '\xff' > "$lib/share/include/greeting.h"
  revision=$(snapshot)
  plan "$revision"
  reject 'Invalid Git UTF-8 in "share/include/greeting.h" at byte 0' fetch
  cmp ../updated dx.lock
  rm "$lib/share/include/greeting.h"
  ln -s ../../src/api.dx "$lib/share/include/greeting.h"
  revision=$(snapshot)
  plan "$revision"
  reject 'Unsupported Git source entry "share/include/greeting.h"' fetch
  cmp ../updated dx.lock
  rm "$lib/share/include/greeting.h"
  rm "$lib/$settings"
  revision=$(snapshot)
  plan "$revision"
  reject "Missing Git source entry \"$settings\"" fetch
  cmp ../updated dx.lock
  ln -s value.dx "$lib/$settings"
  revision=$(snapshot)
  plan "$revision"
  reject "Unsupported Git source entry \"$settings\"" fetch
  rm "$lib/$settings"
  ln -s value.dx "$lib/src/alias.dx"
  revision=$(snapshot)
  plan "$revision"
  reject 'Unsupported Git source entry' fetch
  cmp ../updated dx.lock
)

exercise sha1
exercise sha256
