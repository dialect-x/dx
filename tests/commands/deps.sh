#!/usr/bin/env bash
# Checks standalone local library reports, imports and diagnostics.
set -euo pipefail

if [[ $# != 2 || $1 != --compiler || -z $2 ]]; then
  printf 'Usage: bash tests/commands/deps.sh --compiler FILE.wasm\n' >&2
  exit 2
fi
repo=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
seed=$2
if [[ $seed != /* ]]; then
  seed=$PWD/$seed
fi

workspace=$(mktemp -d "${TMPDIR:-/tmp}/dx deps XXXXXX")
trap 'rm -rf -- "$workspace"' EXIT
checks=$(mktemp -d "${TMPDIR:-/tmp}/dx deps checks XXXXXX")
trap 'rm -rf -- "$workspace" "$checks"' EXIT
workspace=$(cd -P -- "$workspace" && pwd)
app=$workspace/app
stdout=$checks/stdout
stderr=$checks/stderr
compiler=(--compiler "$seed")
granted=("${compiler[@]}" --workspace "$workspace")

capture() {
  local expected=$1 status=0
  shift
  "$@" </dev/null >"$stdout" 2>"$stderr" || status=$?
  if [[ $status != "$expected" ]]; then
    cat "$stdout" "$stderr" >&2
    printf '%s returned %s, expected %s\n' "$*" "$status" "$expected" >&2
    exit 1
  fi
}

invoke() {
  local status=$1
  shift
  capture "$status" "$repo/dx" "$@"
  if (( status )); then
    cmp /dev/null "$stdout"
  fi
}

deps() {
  local status=$1
  shift
  invoke "$status" deps "$@"
  if (( status == 0 )); then
    cmp /dev/null "$stderr"
  fi
}

expect_stdout() {
  printf '%s\n' "$1" | cmp - "$stdout"
}

expect_text() {
  local file=$1 expected=$2
  if ! grep -Fq -- "$expected" "$file"; then
    printf 'Expected %s in %s\n' "$expected" "$file" >&2
    cat "$file" >&2
    exit 1
  fi
}

put() {
  printf '%s' "$2" >"$workspace/$1/lib.dx"
}

write() (
  set -C
  printf '%s' "$2" >"$workspace/$1"
)

# Compare help with a client that imports types and mutable state from the same declaration list.
(
  export DX_COMPILER=$seed
  cd "$checks"
  mkdir api client
  set -C
  echo '(library "widgets" (expose work))' >api/lib.dx
  echo '(library "demo" (depend svc (path "../api")))' >client/lib.dx
  cat >api/work.dx <<'DX'
(export/array/type Row (array/T i32/T)) ; Stores one row.
(export/fn/type Emit (FnRef i32/T unit/T)) ; Receives a value.
(export/cont/type Pause Emit) ; Suspends an emitter.
(export/global (mut count) i32/T 73) ; Counts calls.
(export/import/global (mut ready) "host" "ready" i32/T) ; Tracks readiness.
(export/tag trouble [i32/T]) ; Reports an error.
(export/import/tag fault "host" "fault" []) ; Receives an error.
(fn tick [(_ i32/T)] unit/T ())
(export/table slots (FnRef i32/T unit/T) 1 :init (ref/func tick)) ; Stores one emitter.
(export/import/table saved "host" "saved" funcref 1) ; Holds existing functions.
(export/memory heap 1) ; Holds bytes.
(export/import/memory store "host" "store" 1) ; Reuses memory.
(data heap 0 [42])
(export/data live heap 1 [72]) ; Names the active segment.
(export/passive-data initial [11 12]) ; Names the passive bytes.
(export/passive-elements hooks (FnRef i32/T unit/T) [tick]) ; Contains callbacks.
(export/passive-elements erased [tick]) ; Holds untyped functions.
(fn internal [] unit/T ())
(global (mut total) i32/T 7)
DX
  cat >client/check.dx <<'DX'
(import svc/work)
(export/fn keep [(r work/Row) (k work/Pause) (f work/Emit)] i32/T (global/get work/count))
DX
  set +C
  invoke 0 check api/work.dx
  invoke 0 check --workspace . client/check.dx
  invoke 0 help --sexp --library client --dependency svc --workspace .
  grep -F '(member "' "$stdout" | sed 's/^.*(member "//;s/".*$//' | cmp - <(
    printf 'svc/work/%s\n' Row Emit Pause count ready trouble fault slots saved heap store live initial hooks erased
  )
  if grep -E 'tick|internal|total|:init|\[11 12\]|\[72\]' "$stdout"; then exit 1; fi
  invoke 0 help --library client --dependency svc --workspace . --search count
  expect_stdout 'svc/work/count  Counts calls.'
)

# List unrelated libraries without loading imports or descending into packages.
registry='any shelf'
mkdir -p "$workspace/$registry"/{Z/fixture,'one two'/v2,_build,empty,.hidden,node_modules}
put "$registry" '(export/fn answer [] i32/T 42)'
put "$registry/Z" '(library "same" (depend local (path "../absent")))'
put "$registry/Z/fixture" '(library'
put "$registry/one two/v2" '(library "same" (source "src/") (expose z a/b) (target tool (command "main.dx")))'
for skip in _build .hidden node_modules; do
  put "$registry/$skip" '(library'
done
ln -s '../.hidden/lib.dx' "$workspace/$registry/empty/lib.dx"
ln -s . "$workspace/$registry/loop"
ln -s .hidden "$workspace/$registry/link"
cd -- "$workspace/$registry"
deps 0 "${compiler[@]}" --registry
cmp - "$stdout" <<'DX'
(registry
  (library "same"
    (directory "Z")
    (source "."))
  (library "same"
    (directory "one two/v2")
    (source "src")
    (expose "a/b" "z")
    (targets "tool")))
DX
deps 0 "${granted[@]}" --json --registry "$PWD"
expect_stdout '{"format":"dx-registry-v1","packages":[{"name":"same","directory":"Z","source":".","expose":[],"targets":[]},{"name":"same","directory":"one two/v2","source":"src","expose":["a/b","z"],"targets":["tool"]}]}'
# The documentation view uses the declared source path and never opens a dependency.
(
  export DX_COMPILER=$seed
  invoke 2 help --library .
  expect_text "$stderr" 'expected (library'
  invoke 2 help --library empty
  expect_text "$stderr" 'regular lib.dx'
  invoke 0 help --library Z
  cmp /dev/null "$stdout"
  cmp /dev/null "$stderr"
  lib='one two/v2'
  mkdir -p "$lib/src/a"
  write "$registry/$lib/src/a/b.dx" '(export/fn value [] i32/T 1) ; Returns one.'
  invoke 2 help --library "$lib"
  expect_text "$stderr" 'src/z.dx'
  invoke 2 help --library "$lib" --search value
  expect_text "$stderr" 'src/z.dx'
  ln -s a/b.dx "$lib/src/z.dx"
  invoke 2 help --library "$lib"
  expect_text "$stderr" 'regular module file'
  rm "$lib/src/z.dx"
  (set -C; printf '\377' >"$lib/src/z.dx")
  invoke 2 help --library "$lib"
  expect_text "$stderr" 'src/z.dx: invalid UTF-8'
  mv "$lib/src/z.dx" "$lib/src/unexposed.dx"
  write "$registry/$lib/src/z.dx" '(fn hidden [] unit/T ())'
  invoke 0 help --library "$lib" --search VALUE
  expect_stdout 'same/a/b/value  Returns one.'
  mkdir .consumer
  write "$registry/.consumer/lib.dx" '(library "screen" (depend ui (path "../one two/v2")))'
  invoke 2 help --library .consumer --dependency ui
  expect_text "$stderr" 'outside the granted directory'
  invoke 0 help --library .consumer --dependency ui --workspace . --search VALUE
  expect_stdout 'ui/a/b/value  Returns one.'
  invoke 2 help --library .consumer --dependency same --workspace .
  expect_text "$stderr" 'Expected a direct dependency named same.'
  invoke 2 help --library .consumer --dependency ui --workspace . --search hidden
  expect_text "$stderr" 'No documentation in ui matches hidden.'
  invoke 2 help --library .consumer --dependency ui --workspace
  expect_text "$stderr" 'Usage: dx help'
  invoke 2 help --library .consumer --candidate -
  invoke 2 help --library .consumer --dependency ui --candidate
  invoke 2 help --library .consumer --dependency ui --candidate missing --workspace .
  expect_text "$stderr" 'readable --candidate file'
  invoke 2 help --library .consumer --dependency ui --candidate "$checks" --workspace .
  expect_text "$stderr" 'readable lib.dx in the --candidate directory'
  invoke 2 help --library .consumer --dependency ui --candidate - --workspace .
  expect_text "$stderr" 'candidate lock'
  deps 2 "${granted[@]}" --wit --candidate
  deps 2 "${granted[@]}" --wit --candidate - --candidate -
  deps 2 "${granted[@]}" --wit --candidate - --target viewer --candidate -
  deps 2 "${granted[@]}" --wit --target viewer --candidate - --target viewer
  deps 2 "${granted[@]}" --wit --dependency ui --target viewer --dependency ui
  deps 2 "${granted[@]}" --wit --target viewer --candidate
  deps 2 "${granted[@]}" --wit --target viewer --candidate --api
  deps 2 "${granted[@]}" --wit --target - --candidate -
  deps 2 "${granted[@]}" --wit --candidate - --dependency -
  deps 1 "${granted[@]}" --wit --candidate - .consumer
  expect_text "$stderr" 'candidate lock:'
  deps 2 "${granted[@]}" --wit --dependency ui --candidate - --candidate -
  deps 1 "${granted[@]}" --wit --dependency ui --candidate missing .consumer
  expect_text "$stderr" 'readable --candidate file'
  invoke 2 help --library "$lib" --search hidden
  expect_text "$stderr" 'No documentation in same matches hidden.'
  mv "$lib/src/a" "$lib/src/other"
  ln -s other "$lib/src/a"
  invoke 2 help --library "$lib"
  expect_text "$stderr" 'src/a/b.dx'
)
# Keep the package directory as one argument even if the display name is repeated.
deps 0 "${granted[@]}" --print0 --registry "$PWD"
printf '%s\0' Z 'one two/v2' | cmp - "$stdout"
deps 0 "${compiler[@]}" --registry --print0 empty
cmp /dev/null "$stdout"
deps 0 "${compiler[@]}" --registry --print0 Z
printf '.\0' | cmp - "$stdout"
deps 0 "${compiler[@]}" --registry --json empty
expect_stdout '{"format":"dx-registry-v1","packages":[]}'
deps 0 "${granted[@]}" --registry Z
expect_stdout '(registry
  (library "same"
    (directory ".")
    (source ".")))'
deps 1 "${compiler[@]}" --workspace Z --registry .
expect_text "$stderr" 'inside the granted workspace'
deps 2 "${compiler[@]}" --registry --target tool
deps 2 "${compiler[@]}" --json --registry --package-index
deps 2 "${compiler[@]}" --registry Z empty
deps 2 "${compiler[@]}" --print0
deps 2 "${compiler[@]}" --json --registry --print0
deps 2 "${compiler[@]}" --print0 --registry --subject ui --json
deps 2 "${compiler[@]}" --registry --print0 --print0
deps 2 "${compiler[@]}" --registry --subject
deps 2 "${compiler[@]}" --registry --subject --json
deps 2 "${compiler[@]}" --registry --subject ui --subject web
deps 2 "${compiler[@]}" --registry --name
deps 2 "${compiler[@]}" --registry --name page --name page
deps 2 "${compiler[@]}" --registry --exposes --json
deps 2 "${compiler[@]}" --registry --exposes view --exposes other
deps 2 "${compiler[@]}" --registry --name page --affected demo
deps 2 "${compiler[@]}" --registry --pin-group demo --exposes view
deps 1 "${compiler[@]}" --registry --exposes ../view
expect_text "$stderr" 'Expected one exposed namespace path'
deps 1 "${compiler[@]}" --registry --subject ../ui
expect_text "$stderr" 'Expected one registry subject name'
# Both subjects discover the same directory, including when a link with that name exists.
mkdir -p stable/format/vector stable/ui
ln -s ../format/vector stable/ui/vector
put "$registry/stable/format/vector" $'; @module\n; @subject ui\n; @subject 3D art\n\n(library "vector" (expose shape))'
for subject in ui format '3D art'; do
  deps 0 "${granted[@]}" --json --registry --subject "$subject" .
  expect_stdout '{"format":"dx-registry-v1","packages":[{"name":"vector","directory":"stable/format/vector","source":".","expose":["shape"],"targets":[],"subjects":["3D art","ui"]}]}'
done
# A search checks the declared library and namespace even when the directory has a different name.
deps 0 "${granted[@]}" --registry --subject ui --json --name vector --exposes shape .
expect_stdout '{"format":"dx-registry-v1","packages":[{"name":"vector","directory":"stable/format/vector","source":".","expose":["shape"],"targets":[],"subjects":["3D art","ui"]}]}'
deps 0 "${compiler[@]}" --registry --print0 --exposes shape --name vector --subject '3D art' stable
printf 'format/vector\0' | cmp - "$stdout"
deps 0 "${compiler[@]}" --registry --name vector --exposes shapes --print0
cmp /dev/null "$stdout"
deps 0 "${compiler[@]}" --registry --subject ui stable/ui
expect_stdout '(registry)'
deps 0 "${compiler[@]}" --registry --json --subject ui stable
expect_text "$stdout" '"directory":"format/vector"'
# Preserve even a trailing newline and keep paths relative to the selected tree.
unusual=$'β\ttools \n'
mkdir "stable/ui/$unusual"
put "$registry/stable/ui/$unusual" $'; @module\n; @subject ui\n\n(library "pane")'
deps 0 "${granted[@]}" --registry --subject ui --print0 stable
printf '%s\0' format/vector "ui/$unusual" | cmp - "$stdout"
deps 0 "${compiler[@]}" --registry --print0 --subject missing .
cmp /dev/null "$stdout"
[[ ! -e stable/format/vector/dx.lock && ! -e stable/format/vector/_build ]] || false
# A change selects its own package and consumers across subjects, without following Git pins.
mkdir -p stable/{charts,app,demo}
put "$registry/stable/charts" '(library "panel" (depend draw (path "../format/vector")))'
put "$registry/stable/app" '(library "show" (depend display (path "../charts")))'
put "$registry/stable/demo" '(library "panel" (depend old (git "example" "0123456789abcdef0123456789abcdef01234567" "format/vector")))'
deps 0 "${granted[@]}" --registry --affected ./format/vector/ --print0 stable
printf '%s\0' app charts format/vector | cmp - "$stdout"
deps 0 "${compiler[@]}" --registry --affected charts --affected "ui/$unusual" --print0 --affected app stable
printf '%s\0' app charts "ui/$unusual" | cmp - "$stdout"
deps 0 "${granted[@]}" --json --registry --affected demo stable
expect_stdout '{"format":"dx-registry-v1","packages":[{"name":"panel","directory":"demo","source":".","expose":[],"targets":[]}]}'
deps 0 "${compiler[@]}" --registry --affected . stable/format/vector
expect_text "$stdout" '(directory ".")'
deps 0 "${compiler[@]}" --registry --pin-group ./app/ --print0 stable
printf '%s\0' app charts format/vector | cmp - "$stdout"
deps 0 "${granted[@]}" --registry --print0 --pin-group charts --pin-group "ui/$unusual" --pin-group app stable
printf '%s\0' app charts format/vector "ui/$unusual" | cmp - "$stdout"
deps 0 "${granted[@]}" --registry --pin-group demo --json stable
expect_stdout '{"format":"dx-registry-v1","packages":[{"name":"panel","directory":"demo","source":".","expose":[],"targets":[]}]}'
deps 0 "${compiler[@]}" --registry --pin-group . stable/demo
expect_text "$stdout" '(directory ".")'
deps 2 "${compiler[@]}" --registry --pin-group
deps 2 "${compiler[@]}" --registry --pin-group --json
deps 2 "${compiler[@]}" --registry --pin-group app --subject charts stable
deps 2 "${compiler[@]}" --registry --subject charts --pin-group app stable
deps 2 "${compiler[@]}" --registry --affected charts --pin-group app stable
deps 2 "${compiler[@]}" --registry --pin-group app --affected charts stable
deps 1 "${compiler[@]}" --registry --pin-group charts --pin-group ui/vector --print0 stable
expect_text "$stderr" 'Expected a package directory in the registry: "ui/vector"'
deps 1 "${granted[@]}" --registry --pin-group stable/app --print0 .
expect_text "$stderr" 'Z/lib.dx: local dependency "absent" is missing from the registry'
deps 2 "${compiler[@]}" --registry --affected
deps 2 "${compiler[@]}" --registry --subject charts --affected demo stable
deps 2 "${compiler[@]}" --registry --affected demo --subject charts stable
deps 1 "${compiler[@]}" --registry --affected charts --affected ui/vector --print0 stable
expect_text "$stderr" 'Expected a package directory in the registry: "ui/vector"'
deps 1 "${granted[@]}" --registry --affected stable/app --print0 .
expect_text "$stderr" 'Z/lib.dx: local dependency "absent" is missing from the registry'
[[ ! -e stable/demo/dx.lock && ! -e stable/demo/_build ]] || false
# Explicit nested dependencies belong to the public package, even when another package shares them.
mkdir -p bundle/{app/.vendor/{wire,peer,unused},client,base}
put "$registry/bundle/app" '(library "app" (depend wire (path ".vendor/wire")))'
put "$registry/bundle/app/.vendor/wire" '(library "wire" (depend peer (path "../peer")))'
put "$registry/bundle/app/.vendor/peer" '(library "peer" (depend base (path "../../../base")))'
put "$registry/bundle/app/.vendor/unused" '(library'
put "$registry/bundle/base" '(library "base")'
put "$registry/bundle/client" '(library "client" (depend wire (path "../app/.vendor/wire")))'
deps 0 "${compiler[@]}" --registry --print0 bundle
printf '%s\0' app base client | cmp - "$stdout"
deps 0 "${granted[@]}" --registry --affected base --print0 bundle
printf '%s\0' app base client | cmp - "$stdout"
deps 0 "${compiler[@]}" --registry --affected app --print0 bundle
printf '%s\0' app client | cmp - "$stdout"
deps 0 "${compiler[@]}" --registry --pin-group client --print0 bundle
printf '%s\0' app base client | cmp - "$stdout"
deps 1 "${compiler[@]}" --registry --pin-group . bundle/app
expect_text "$stderr" '.vendor/peer/lib.dx: local dependency "../base" is missing from the registry'
deps 1 "${compiler[@]}" --registry --affected app/.vendor/wire --print0 bundle
expect_text "$stderr" 'Expected a package directory in the registry'
mv bundle/app/.vendor bundle/app/bundled
ln -s bundled bundle/app/.vendor
deps 1 "${compiler[@]}" --registry --affected base --print0 bundle
expect_text "$stderr" 'local dependency "app/.vendor/wire" is missing from the registry'
mkdir broken
put "$registry/broken" '(library "bad" (expose x x))'
deps 1 "${compiler[@]}" --json --registry
expect_text "$stderr" 'broken/lib.dx:'
deps 1 "${compiler[@]}" --registry --name vector --exposes shape --print0
expect_text "$stderr" 'broken/lib.dx:'
cmp /dev/null "$stdout"
deps 1 "${compiler[@]}" --registry --print0 --subject ui
expect_text "$stderr" 'broken/lib.dx:'
deps 1 "${compiler[@]}" --json --registry --subject ui
expect_text "$stderr" 'broken/lib.dx:'
[[ ! -e dx.lock && ! -e Z/dx.lock && ! -e Z/_build ]] || false

mkdir "$workspace"/{app,left,right,shared}
cd -- "$app"
put app '(library "sample 🙂" (source "src/") (expose z a/b))'
deps 0 "${compiler[@]}"
cmp - "$stdout" <<'DX'
(dependencies "sample 🙂"
  (library "sample 🙂"
    (manifest "lib.dx")
    (source "src")
    (expose "a/b" "z")))
DX
# A baseline can live outside the workspace and carries no project grants.
baseline="$checks/earlier lock"
printf '%s\n' '{"libraries":{},"version":2,"roots":{}}' > "$baseline"
deps 0 "${compiler[@]}" --compare-lock "$baseline"
expect_stdout '(lock-changes)'
deps 0 "${granted[@]}" --compare-lock "$baseline" --json .
expect_stdout '{"format":"dx-lock-changes-v1","packages":[],"bindings":[]}'
at=2026-12-28T12:00:00Z
deps 0 "${granted[@]}" --compare-lock "$baseline" --observe-at "$at"
expect_stdout '{"format":"dx-pin-observation-v1","observedAt":"2026-12-28T12:00:00Z","pins":[]}'
history="$checks/observation history"
cp "$stdout" "$history"
deps 0 "${compiler[@]}" --compare-lock "$baseline" --min-age 48h --as-of "$at" --observations "$history"
expect_stdout '(lock-changes)'
# A reader can return a valid prefix and still fail before EOF.
mkdir "$checks/reader"
cat > "$checks/reader/cat" <<'SH'
#!/bin/sh
/bin/cat "$@" || exit 62
if [ "$1" = -- ]; then shift; fi
if [ "$1" = "$FAIL_AFTER" ]; then echo 'late read failure' >&2; exit 61; fi
SH
chmod +x "$checks/reader/cat"
for file in "$baseline" "$history"; do
  PATH="$checks/reader:$PATH" FAIL_AFTER=$file deps 61 "${compiler[@]}" --compare-lock "$baseline" \
    --min-age 1h --as-of "$at" --observations "$history"
  expect_text "$stderr" 'late read failure'
done
candidate="$checks/candidate lock"
cp "$baseline" "$candidate"
deps 2 "${compiler[@]}" --candidate
deps 2 "${compiler[@]}" --candidate "$candidate" --candidate -
deps 2 "${compiler[@]}" --candidate "$candidate" --target viewer
deps 2 "${compiler[@]}" --json --candidate "$candidate" --package-index
deps 2 "${compiler[@]}" --candidate "$candidate" --registry
deps 2 "${compiler[@]}" --print0 --candidate "$candidate"
invoke 2 build "${compiler[@]}" --candidate "$candidate"
invoke 2 build "${compiler[@]}" --candidate "$candidate" -
invoke 2 build "${compiler[@]}" --candidate "$candidate" --target share
invoke 2 build "${compiler[@]}" --candidate "$candidate" lib.dx --source-map
invoke 2 build "${compiler[@]}" --candidate "$candidate" lib.dx --format native
invoke 1 build "${compiler[@]}" --candidate "$checks/missing" lib.dx
expect_text "$stderr" 'readable --candidate file'
invoke 2 check "${compiler[@]}" --candidate "$candidate"
invoke 2 check "${compiler[@]}" --candidate "$candidate" -
invoke 2 check "${compiler[@]}" --candidate "$candidate" --stdio lib.dx
invoke 2 check "${compiler[@]}" --candidate "$candidate" --target share
invoke 1 check "${compiler[@]}" --candidate "$checks/missing" lib.dx
expect_text "$stderr" 'readable --candidate file'
invoke 1 check "${compiler[@]}" --candidate "$candidate" lib.dx
expect_text "$stderr" '--candidate requires a source file in a library'
for file in "$baseline" "$candidate" "$history"; do
  PATH="$checks/reader:$PATH" FAIL_AFTER=$file deps 61 "${compiler[@]}" --compare-lock "$baseline" \
    --candidate "$candidate" --min-age 1h --as-of "$at" --observations "$history"
  expect_text "$stderr" 'late read failure'
done
for file in "$candidate" "$history"; do
  PATH="$checks/reader:$PATH" FAIL_AFTER=$file deps 61 "${compiler[@]}" --compare-lock \
    --candidate "$candidate" --min-age 1h --as-of "$at" --observations "$history"
  expect_text "$stderr" 'late read failure'
done
# Cross multiple reads before and after the NUL without changing either JSON value.
printf '%131072s' '' > "$checks/long lock"
cat "$baseline" >> "$checks/long lock"
printf '%131072s' '' > "$checks/long observation"
cat "$history" >> "$checks/long observation"
deps 0 "${compiler[@]}" --compare-lock "$checks/long lock" --min-age 1h --as-of "$at" --observations "$checks/long observation"
expect_stdout '(lock-changes)'
offset=$(wc -c < "$checks/long observation")
printf '\377' >> "$checks/long observation"
deps 1 "${compiler[@]}" --compare-lock "$checks/long lock" --min-age 1h --as-of "$at" --observations "$checks/long observation"
expect_text "$stderr" "pin observation history: invalid UTF-8 at byte $((offset))"
deps 1 "${compiler[@]}" --compare-lock "$baseline" --min-age 1h --as-of "$at" --observations "$checks/absent"
expect_text "$stderr" 'readable --observations file'
deps 1 "${compiler[@]}" --compare-lock "$baseline" --min-age 1h --as-of "$at" --observations "$checks"
expect_text "$stderr" 'readable --observations file'
printf 'x\377' > "$checks/invalid"
deps 1 "${compiler[@]}" --compare-lock "$baseline" --min-age 48h --as-of "$at" --observations "$checks/invalid"
expect_text "$stderr" 'pin observation history: invalid UTF-8 at byte 1'
deps 1 "${compiler[@]}" --compare-lock "$checks/invalid" --min-age 48h --as-of "$at" --observations "$history"
expect_text "$stderr" 'baseline dx.lock: invalid UTF-8 at byte 1'
deps 1 "${compiler[@]}" --compare-lock "$checks/long lock" --candidate "$checks/invalid" --min-age 48h --as-of "$at" --observations "$history"
expect_text "$stderr" 'candidate dx.lock: invalid UTF-8 at byte 1'
deps 1 "${compiler[@]}" --compare-lock "$baseline" --candidate "$checks"
expect_text "$stderr" 'readable lib.dx in the --candidate directory'
deps 2 "${compiler[@]}" --compare-lock - --candidate -
deps 2 "${compiler[@]}" --compare-lock "$baseline" --candidate - --min-age 1h --as-of "$at" --observations -
deps 2 "${compiler[@]}" --compare-lock "$baseline" --candidate
deps 2 "${compiler[@]}" --compare-lock "$baseline" --candidate "$candidate" --candidate "$candidate"
deps 0 "${compiler[@]}" --compare-lock "$baseline" --files
expect_stdout '(lock-file-changes)'
deps 1 "${compiler[@]}" --json --compare-lock "$baseline" --candidate "$candidate" --files
expect_text "$stderr" 'remove stale dx.lock'
deps 0 "${compiler[@]}" --json --compare-lock "$baseline" --files
expect_stdout '{"format":"dx-lock-file-changes-v1","packages":[],"bindings":[]}'
deps 0 "${compiler[@]}" --compare-lock "$baseline" --api
expect_stdout '(lock-api-changes)'
deps 0 "${compiler[@]}" --json --compare-lock "$baseline" --api
expect_stdout '{"format":"dx-lock-api-changes-v1","packages":[],"bindings":[]}'
deps 2 "${compiler[@]}" --compare-lock "$baseline" --api --files
deps 2 "${compiler[@]}" --compare-lock "$baseline" --files --api
deps 2 "${compiler[@]}" --compare-lock "$baseline" --api --observe-at "$at"
for detail in --api --files; do
  deps 1 "${compiler[@]}" --compare-lock "$baseline" --candidate "$candidate" "$detail"
  expect_text "$stderr" 'remove stale dx.lock'
  cp "$stderr" "$checks/stale"
  deps 1 "${compiler[@]}" --compare-lock "$baseline" "$detail" --candidate "$candidate"
  cmp "$stderr" "$checks/stale"
done
deps 2 "${compiler[@]}" --compare-lock "$baseline" --files --observe-at "$at"
deps 2 "${compiler[@]}" --compare-lock "$baseline" --files --files
deps 1 "${compiler[@]}" --compare-lock "$baseline" --min-age '2🕐' --as-of "$at" --observations "$history"
expect_text "$stderr" 'expected a positive integer and s, m, h or d for --min-age'
deps 1 "${compiler[@]}" --compare-lock "$baseline" --observe-at 2001-01-01
expect_text "$stderr" 'RFC 3339'
deps 2 "${compiler[@]}" --compare-lock - --min-age 48h --as-of "$at" --observations -
deps 2 "${compiler[@]}" --compare-lock "$baseline" --min-age 48h --as-of "$at"
deps 2 "${compiler[@]}" --compare-lock "$baseline" --min-age 48h --observations "$history"
deps 2 "${compiler[@]}" --compare-lock "$baseline" --observe-at "$at" --observe-at "$at"
deps 2 "${compiler[@]}" --observe-at "$at"
deps 2 "${compiler[@]}" --compare-lock "$baseline" --observe-at
deps 1 "${compiler[@]}" --compare-lock "$checks/absent"
expect_text "$stderr" 'readable --compare-lock file'
deps 1 "${compiler[@]}" --compare-lock -
expect_text "$stderr" 'baseline dx.lock: invalid JSON'
deps 2 "${compiler[@]}" --compare-lock
deps 2 "${compiler[@]}" --compare-lock --json
deps 2 "${compiler[@]}" --compare-lock "$baseline" --registry
deps 2 "${compiler[@]}" --json --compare-lock "$baseline" --target widget
deps 2 "${compiler[@]}" --json --compare-lock "$baseline" --json
[[ ! -e dx.lock && ! -e _build ]] || false
ln -s ../left external
deps 1 "${compiler[@]}" --workspace . --compare-lock "$baseline" external
expect_text "$stderr" 'inside the granted workspace'
deps 1 "${compiler[@]}" --workspace . external
expect_text "$stderr" 'inside the granted workspace'

# A shell search path must never redirect an explicit directory grant.
mkdir left
put app/left '(library "nested")'
CDPATH="$workspace" invoke 0 deps "${compiler[@]}" --json left
python3 -I -c 'import json, sys
assert json.load(sys.stdin)["root"] == "nested"' <"$stdout"

diamond='(library "app" (depend z (path "../right/")) (depend a (path "../left")))'
put app "$diamond"
put left '(library "left" (depend data (path "../shared")))'
put right '(library "right" (depend model (path "../shared/.")))'
put shared '(library "common" (source "src/") (expose z a/b))'
deps 1 "${compiler[@]}"
expect_text "$stderr" 'outside the granted directory'
deps 1 "${compiler[@]}" --workspace ../left
expect_text "$stderr" 'inside the granted workspace'
deps 0 "${granted[@]}" "$app"
mv "$stdout" "$checks/diamond"
deps 0 "${granted[@]}" --json ../app
python3 -I - "$stdout" <<'PY'
import json
import pathlib
import sys

actual = json.loads(pathlib.Path(sys.argv[1]).read_bytes())
assert actual == {
    "root": "app",
    "libraries": [
        {"name": "app", "manifest": "lib.dx", "source": ".", "expose": [],
         "dependencies": {"a": "left", "z": "right"}},
        {"name": "common", "manifest": "../shared/lib.dx", "source": "../shared/src",
         "expose": ["a/b", "z"], "dependencies": {}},
        {"name": "left", "manifest": "../left/lib.dx", "source": "../left", "expose": [],
         "dependencies": {"data": "common"}},
        {"name": "right", "manifest": "../right/lib.dx", "source": "../right", "expose": [],
         "dependencies": {"model": "common"}},
    ],
}, actual
PY
cmp - "$checks/diamond" <<'DX'
(dependencies "app"
  (library "app"
    (manifest "lib.dx")
    (source ".")
    (depend "a" "left")
    (depend "z" "right"))
  (library "common"
    (manifest "../shared/lib.dx")
    (source "../shared/src")
    (expose "a/b" "z"))
  (library "left"
    (manifest "../left/lib.dx")
    (source "../left")
    (depend "data" "common"))
  (library "right"
    (manifest "../right/lib.dx")
    (source "../right")
    (depend "model" "common")))
DX

# Explain ownership by declared name and keep both paths through the shared leaf.
deps 0 "${granted[@]}" --why common "$app"
cmp - "$stdout" <<'DX'
(why "common" (root "app")
  (library "app" (manifest "lib.dx")
    (depend "a" "left")
    (depend "z" "right"))
  (library "common" (manifest "../shared/lib.dx"))
  (library "left" (manifest "../left/lib.dx")
    (depend "data" "common"))
  (library "right" (manifest "../right/lib.dx")
    (depend "model" "common")))
DX
deps 0 "${compiler[@]}" --why left "$app" --json --workspace "$workspace"
cmp - "$stdout" <<'JSON'
{"root":"app","why":"left","libraries":[{"name":"app","manifest":"lib.dx","dependencies":{"a":"left"}},{"name":"left","manifest":"../left/lib.dx","dependencies":{}}]}
JSON
deps 1 "${granted[@]}" --why data
expect_text "$stderr" 'No dependency named "data" in "app".'
deps 1 "${granted[@]}" --why app
expect_text "$stderr" 'Choose a dependency below the root library.'
deps 2 "${granted[@]}" --why
deps 2 "${granted[@]}" --why --json
deps 2 "${granted[@]}" --why left --why right
deps 2 "${granted[@]}" --why left --compare-lock -
deps 2 "${granted[@]}" --compare-lock - --why left
deps 2 "${granted[@]}" --why left --registry
deps 2 "${granted[@]}" --json --why left --json
deps 2 "${granted[@]}" --why left --workspace "$workspace"
deps 2 "${granted[@]}" --why left --candidate - --candidate -
deps 2 "${granted[@]}" --why left "$app" "$app"

# Each arm imports the same opaque type through a different local nickname.
put left '(library "left" (expose api) (depend data (path "../shared")))'
put right '(library "right" (expose api) (depend model (path "../shared")))'
shared='(library "common" (source "src") (expose item))'
put shared "$shared"
mkdir "$workspace/shared/src"

# A namespace cycle within the shared library must preserve one opaque identity on both arms.
write shared/src/item.dx '(import helper) (export/struct/opaque T [(s text/T)]) (export/fn make [(s text/T)] T (new T (helper/id s))) (export/fn read [(x T)] text/T (get x s))'
write shared/src/helper.dx '(import item) (export/fn id [(s text/T)] text/T s)'
write left/detail.dx '(export/fn label [] text/T "shared")'
write left/api.dx '(import data/item) (import detail) (export/fn make [] item/T (item/make (detail/label)))'
write right/detail.dx '(export/fn suffix [] text/T "!")'
write right/api.dx '(import std/text) (import model/item :as i) (import detail) (export/fn read [(x i/T)] text/T (text/format (i/read x) (detail/suffix)))'
imports='(import std/text) (import a/api :as f) (import z/api :as q)'
call='(export/fn message [] text/T (q/read (f/make)))'
write app/main.dx "$(printf '%s\n' "$imports" "$call" '(import std/cli)' '(fn main [] unit/T (cli/println (message)))')"
write app/use.test.dx "$imports (test \"shared type\" (text/= (q/read (f/make)) \"shared!\"))"
write app/guide.md "$(printf '%s\n' '```dx' "$imports" '(test "docs" (text/= (q/read (f/make)) "shared!"))' '```')"

invoke 1 check "${compiler[@]}" main.dx
expect_text "$stderr" 'outside the granted directory'
invoke 0 check "${granted[@]}" main.dx
invoke 0 run "${granted[@]}" main.dx
expect_stdout 'shared!'
invoke 0 build "${granted[@]}" main.dx -o main.wasm
capture 0 wasmtime main.wasm
expect_stdout 'shared!'
invoke 0 test "${granted[@]}" use.test.dx guide.md
expect_text "$stdout" '2 passed'
invoke 1 test "${compiler[@]}" use.test.dx
expect_text "$stderr" 'outside the granted directory'

# Following the link before its parent grants both arms of the diamond.
through=("${compiler[@]}" --workspace external/..)
invoke 0 test "${through[@]}" use.test.dx
expect_text "$stdout" '1 passed'
invoke 1 fetch "${through[@]}" --locked ../left
expect_text "$stderr" 'No direct Git dependencies in lib.dx'

# The two directories named left belong to different libraries.
sibling=("${compiler[@]}" --workspace external/../left)
write app/left/local.test.dx '(test "local" true)'
invoke 1 test "${sibling[@]}" --list left/local.test.dx
printf '%s\n' 'left/local.test.dx: Expected an entry inside the granted workspace' | cmp - "$stderr"
invoke 1 fetch "${sibling[@]}" --locked left
expect_text "$stderr" 'inside the granted workspace'
put shared '(library "common" (source "src"))'
invoke 1 test "${granted[@]}" guide.md
expect_text "$stderr" "not exposed by library 'common'"
put shared "$shared"
write app/dx.lock '{}'
invoke 1 test "${granted[@]}" use.test.dx
expect_text "$stderr" 'stale dx.lock'
rm -- dx.lock

prefix=${call%%q/read*}
column=$((${#prefix} + 1))
invoke 0 type "${granted[@]}" main.dx 2 "$column"
expect_stdout '(-> common/item/T text/T)'
invoke 0 definition "${granted[@]}" main.dx 2 "$column"
expect_stdout "$workspace/right/api.dx:1:72"
write app/grant.dx "$(cat <<'DX'
(import std/cli)
(fn main [] unit/T
  (match (cli/read-file-text "left/lib.dx")
    ((Ok _) (cli/println "readable"))
    ((Err _) (cli/println "unavailable"))))
DX
)"
invoke 0 run "${granted[@]}" grant.dx
expect_stdout unavailable
invoke 0 run "${granted[@]}" --read-dir "$workspace" grant.dx
expect_stdout readable
invoke 1 check "${compiler[@]}" --workspace ../left main.dx
printf '%s\n' 'Expected an entry inside the granted workspace' | cmp - "$stderr"
write app/hidden.dx '(import a/api) (import indirect)'
write app/indirect.dx '(import a/detail)'
write app/inline.dx '(namespace a/api (export/fn f [] i32/T 0))'
for file in hidden.dx inline.dx; do
  invoke 1 check "${granted[@]}" "$file"
  expect_text "$stderr" "not exposed by library 'left'"
done
put shared '(library "common" (depend parent (path "../app")))'
deps 1 "${granted[@]}"
expect_text "$stderr" 'library dependency cycle: app -> right -> common -> app'

manifest_error() {
  local match
  put app "$1"
  deps 1 "${compiler[@]}"
  match=$(LC_ALL=C grep -aobFm1 'lib.dx:' "$stderr")
  local offset=${match%%:*}
  printf 'lib.dx: %s\n' "$2" | cmp - <(tail -c "+$((offset + 1))" "$stderr")
}

repeated='invalid or repeated library field (expected source, expose, depend or allow-git)'
manifest_error '(library "std")' 'expected (library "name" ...)'
manifest_error '(library "a" (source "src") (source "."))' "$repeated"
manifest_error '(library "a" (expose x x))' 'expected unique namespace paths in expose'
manifest_error '(library "a" (expose x/a) (depend x (path "sub")))' "exposed namespace 'x/a' overlaps a dependency prefix"
manifest_error '(library "a" (depend x (path "a")) (depend x (path "b")))' "$repeated"
manifest_error $'; header\n(library "🙂") ]' 'manifest:2:15: unexpected closing delimiter ]'
put app '(library "app" (depend x (git "repo" "commit")))'
deps 1 "${compiler[@]}"
expect_text "$stderr" 'full lowercase commit ID'
put app '(library "app" (depend x (git "repo" "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")))'
deps 1 "${compiler[@]}"
expect_text "$stderr" 'missing dx.lock'
put shared "$shared"
put app "${diamond%)} (target share (command \"main.dx\")))"
invoke 1 check "${compiler[@]}" --target share
expect_text "$stderr" 'outside the granted directory'
invoke 0 run "${granted[@]}" --target share
expect_stdout 'shared!'

# Discovery works before the command sources exist and keeps names local to each library.
put app '(library "app" (depend lib (path "../shared")) (target z (command "late.dx")) (target a (command "first file.dx")))'
put shared '(library "common" (source "src") (expose item) (target a (command "other🙂.dx")))'
deps 0 "${granted[@]}" --json
python3 -I - "$stdout" <<'PY'
import json
import pathlib
import sys

report = json.loads(pathlib.Path(sys.argv[1]).read_bytes())
targets = [(library["name"], library["targets"]) for library in report["libraries"]]
assert targets == [
    ("app", [{"name": "a", "command": "first file.dx"}, {"name": "z", "command": "late.dx"}]),
    ("common", [{"name": "a", "command": "../shared/other🙂.dx"}]),
], targets
PY
deps 0 "${granted[@]}"
cmp - "$stdout" <<'DX'
(dependencies "app"
  (library "app"
    (manifest "lib.dx")
    (source ".")
    (target "a" (command "first file.dx"))
    (target "z" (command "late.dx"))
    (depend "lib" "common"))
  (library "common"
    (manifest "../shared/lib.dx")
    (source "../shared/src")
    (expose "item")
    (target "a" (command "../shared/other🙂.dx"))))
DX
invoke 1 check "${granted[@]}" --target z
expect_text "$stderr" 'regular command entry'

# Targets use the same library resolver and output path checks as direct files.
named=("${compiler[@]}" --target greet)
output=$app/target.wasm

target() {
  put app "$(printf '(library "app"\n  (target greet (command "%s")))' "$1")"
}

greeting() {
  printf '(import std/cli) (fn main [] unit/T (cli/println "%s"))' "$1"
}

parity() {
  invoke 0 build "${compiler[@]}" "$1" -o direct.wasm
  invoke 0 build "${named[@]}" -o target.wasm
  cmp direct.wasm "$output"
}

write app/first.dx "$(greeting one)"
write 'app/other name.dx' '(import std/cli) (fn main [] unit/T (match (cli/args) ((:array x) (cli/println x)) (_ ())))'
target first.dx
invoke 0 check "${named[@]}"
invoke 0 check "${compiler[@]}" .
invoke 0 run "${compiler[@]}" .
expect_stdout one
invoke 0 build "${compiler[@]}" ./ -o project.wasm
parity first.dx
cmp project.wasm "$output"
# A command in the library root needs the same output checks as a nested target.
cp lib.dx "$checks/original.dx"
ln lib.dx manifest-link
ln -s . self
invoke 2 build "${compiler[@]}" . -o lib.dx
expect_text "$stderr" 'Invalid output path: lib.dx'
invoke 2 build "${named[@]}" -o manifest-link
expect_text "$stderr" 'Invalid output path: manifest-link'
invoke 2 build "${compiler[@]}" first.dx -o self/dx.lock
expect_text "$stderr" 'Invalid output path: self/dx.lock'
test ! -e dx.lock
invoke 2 build "${compiler[@]}" --stdin-file first.dx -o self/lib.dx
expect_text "$stderr" 'Invalid output path: self/lib.dx'
printf '%s\n' stale >dx.lock
ln dx.lock lock-link
invoke 2 build "${compiler[@]}" . -o lock-link
expect_text "$stderr" 'Invalid output path: lock-link'
test dx.lock -ef lock-link
printf '%s\n' stale | cmp - dx.lock
rm dx.lock lock-link
cmp lib.dx "$checks/original.dx"
cmp manifest-link lib.dx
# The same basename in a different directory is outside the library.
invoke 0 build "${compiler[@]}" . -o "$checks/dx.lock"
cmp "$checks/dx.lock" "$output"
rm self manifest-link
invoke 0 run "${named[@]}"
expect_stdout one
greeting two >first.dx
parity first.dx
invoke 0 run "${named[@]}"
expect_stdout two
target 'other name.dx'
parity 'other name.dx'
invoke 0 run "${named[@]}" --target
expect_stdout --target
invoke 0 run "${compiler[@]}" . --compose-providers
expect_stdout --compose-providers
cp "$output" "$checks/good.wasm"
put app '(library "app" (target guest (component "guest.dx") (world "base:time/clock@1.0.0")) (target greet (command "first.dx")))'
invoke 0 run "${compiler[@]}" .
expect_stdout two
put app '(library "app" (target z (command "first.dx")) (target a (command "other name.dx")))'
invoke 1 build "${compiler[@]}" . -o "$output"
expect_text "$stderr" 'lib.dx:1:1: multiple commands, use --target NAME to choose from z, a'
cmp "$output" "$checks/good.wasm"
invoke 0 run "${compiler[@]}" --target z
expect_stdout two
target 'other name.dx'
invoke 1 check "${compiler[@]}" --target unknown
expect_text "$stderr" 'lib.dx:1:1: unknown target'
invoke 2 build "${compiler[@]}" --module --target greet
expect_text "$stderr" Usage
invoke 2 check "${compiler[@]}" --stdio --target greet
expect_text "$stderr" Usage
put app $'(library "app" (target greet (command "first.dx"))\n  (target greet (command "other name.dx")))'
invoke 1 check "${named[@]}"
expect_text "$stderr" 'lib.dx:2:11: duplicate target'
target ../left/api.dx
invoke 1 build "${named[@]}" -o "$output"
expect_text "$stderr" 'lib.dx:2:26: expected a .dx file relative to the package'
ln -s ../left/api.dx link.dx
target link.dx
invoke 1 build "${named[@]}" -o "$output"
expect_text "$stderr" 'regular command entry'
invoke 1 build "${compiler[@]}" . -o "$output"
expect_text "$stderr" 'regular command entry'
cmp "$output" "$checks/good.wasm"
put app '(library "app")'
invoke 1 check "${compiler[@]}" .
expect_text "$stderr" 'lib.dx:1:1: no command target in this project'
write app/dx.lock ''
deps 1 "${compiler[@]}"
expect_text "$stderr" 'stale dx.lock'
invoke 1 check "${granted[@]}" main.dx
expect_text "$stderr" 'stale dx.lock'
check_module_queries() {
  local file=$1 draft=app/src/menu/draft.dx
  local -a context=("${compiler[@]}" --workspace . --as-module)
  invoke 0 type "${context[@]}" --with-definition "$file" --select '(atom view/width)'
  expect_stdout "[{\"start\":49,\"end\":59,\"type\":\"(-> i32/T)\",\"definition\":\"$PWD/app/src/view.dx:2:12\"}]"
  invoke 0 definition "${context[@]}" "$file" 2 37
  expect_stdout "$PWD/app/src/view.dx:2:12"
  invoke 0 effects "${context[@]}" "$file" select
  expect_stdout '(effects)'
  invoke 0 references "${context[@]}" "$file" 2 33
  expect_stdout "[{\"start\":46,\"end\":47,\"definition\":\"$PWD/$file:2:33\"},{\"start\":69,\"end\":70,\"definition\":\"$PWD/$file:2:33\"}]"
  invoke 0 rename "${context[@]}" --edits "$file" 2 33 y
  expect_stdout '{"spans":[[46,47],[69,70]],"replacement":"y"}'
  invoke 0 bindings "${context[@]}" "$file"
  expect_text "$stdout" "(file \"$file\""
  expect_text "$stdout" '(bind 0 "x" 46 47) (read 0 69 70)'
  invoke 0 calls "${context[@]}" --bindings "$file"
  expect_text "$stdout" '(file 1 "app/src/view.dx"'
  expect_text "$stdout" '(call 0 48 60 (direct 0))'
  expect_text "$stdout" '(bindings 1'

  # Keep imports and the revision's positions even before the file exists.
  "$repo/dx" definition "${context[@]}" --stdin-file "$draft" 2 33 <"$file" >"$stdout"
  expect_stdout "$PWD/$draft:2:33"
  "$repo/dx" rename "${context[@]}" --stdin-file "$draft" 2 33 y <"$file" >"$stdout"
  printf '%s' $'(import view)\n(export/fn select [] i32/T (let y (view/width) (select y 0 true)))' | cmp - "$stdout"
  [[ ! -e $draft ]] || false
  invoke 1 type "${compiler[@]}" --workspace app/src --as-module "$file" 2 5
  expect_text "$stderr" '--as-module requires a module in a library'
  invoke 1 type "${compiler[@]}" --workspace app/tests --as-module "$file" 2 5
  expect_text "$stderr" 'Expected an entry inside the granted workspace'
  invoke 1 type "${compiler[@]}" --find-library "$file" 2 5
  expect_text "$stderr" "'select' is reserved"
  invoke 2 type "${context[@]}" - 2 5
  invoke 2 bindings "${context[@]}" --find-library "$file"
  invoke 2 calls "${context[@]}" --as-module "$file"

  # Direct queries and the launcher share the same named entry.
  local -a raw=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y
    --dir "$PWD::." --dir "$repo/std::std" "$seed" --std-preopen --entry "$file" --as-module)
  capture 0 "${raw[@]}" definition-at 2 37
  expect_stdout 'app/src/view.dx:2:12'
  capture 0 "${raw[@]}" rename 2 33 y
  expect_stdout '"(import view)\n(export/fn select [] i32/T (let y (view/width) (select y 0 true)))"'
  capture 1 "${raw[@]}" build
  expect_text "$stderr" '--as-module requires a named library source check, inspection or test'
}

check_named_module() (
  local file=app/src/menu/items.dx
  local -a named=("$repo/dx" check "${compiler[@]}" --workspace . --as-module)
  local reserved="'select' is reserved for a built-in operation"
  local saved=$'(import view)\n(export/fn select [] i32/T (let x (view/width) (select x 0 true)))'
  write "nested/$file" "$saved"
  write nested/app/use.dx $'(import menu/items)\n(export/fn width [] i32/T (items/select))'
  invoke 0 check "${compiler[@]}" --workspace . app/use.dx
  # The same saved file must keep its entry diagnostics after a warm module check.
  capture 0 "${named[@]}" "$file"
  capture 0 "${named[@]}" "$file"
  check_module_queries "$file"
  "${named[@]}" --stdin-import app/src/view.dx "$file" <<< '(export/fn width [] i32/T 5)'
  local failed=0
  "${named[@]}" --stdin-import app/src/view.dx "$file" >"$stdout" 2>"$stderr" <<'DX' || failed=$?
(export/fn width [] bool/T true)
DX
  [[ $failed == 1 ]] || false
  cmp /dev/null "$stdout"
  expect_text "$stderr" "$file:2:"
  expect_text "$stderr" "argument 2 of 'select' expects bool/T"
  invoke 1 check "${compiler[@]}" --workspace . --find-library "$file"
  expect_text "$stderr" "$file:2:12: $reserved"
  capture 1 "${named[@]}" app/tests/other.dx
  expect_text "$stderr" 'expected a local .dx module under app/src'
  capture 1 "${named[@]}" loose/std/value.dx
  expect_text "$stderr" '--as-module requires a module in a library'
  capture 2 "${named[@]}" -
  capture 2 "${named[@]}" --target sample

  printf '%s\n' '(export/fn select [] i32/T 1)' | "${named[@]}" --stdin-file app/src/unsaved.dx
  [[ ! -e app/src/unsaved.dx ]] || false
  local status=0
  printf '%s\n' '(export/fn select [] i32/T false)' | "${named[@]}" --stdin-file "$file" >"$stdout" 2>"$stderr" || status=$?
  [[ $status == 1 ]] || false
  cmp /dev/null "$stdout"
  expect_text "$stderr" "$file:1:28: function result expects i32/T, got bool/T"
  "${named[@]}" --stdio "$file" >"$stdout" 2>"$stderr" <<'REQUESTS'
check
rename 2 33 y
patch (replace (atom 0) 2)
check-source "(export/fn select [] i32/T false)"
check-source "(export/fn select [] i32/T (select 1 0 true))"
check-source "(export/fn select [] i32/T 42) (export/fn select [] i32/T 9)"
check-source "(export/fn select [] i32/T 42) (fn bad [] i32/T false)"
check-source "(export/fn select [] i32/T 42) (test \"bad\" 0)"
check-source "(export/fn select [(x i32/T)] i32/T x)" rename --offset 20 y
check-source "(export/fn select [] i32/T 1)" patch (replace (atom 1) 2)
check-import "app/src/view.dx" "(export/fn width [] i32/T 5)" patch (replace (atom 0) 3)
check
REQUESTS
  cmp /dev/null "$stderr"
  cmp - "$stdout" <<EXPECTED
{"ok":true}
{"ok":true,"source":"(import view)\n(export/fn select [] i32/T (let y (view/width) (select y 0 true)))"}
{"ok":true,"source":"(import view)\n(export/fn select [] i32/T (let x (view/width) (select x 2 true)))"}
{"ok":false,"diagnostic":"$PWD/$file:1:28: function result expects i32/T, got bool/T"}
{"ok":true}
{"ok":false,"diagnostic":"$PWD/$file:1:43: duplicate name select"}
{"ok":false,"diagnostic":"$PWD/$file:1:49: function result expects i32/T, got bool/T"}
{"ok":false,"diagnostic":"$PWD/$file:1:44: test expects bool/T, got i32/T"}
{"ok":true,"source":"(export/fn select [(y i32/T)] i32/T y)"}
{"ok":true,"source":"(export/fn select [] i32/T 2)"}
{"ok":true,"source":"(import view)\n(export/fn select [] i32/T (let x (view/width) (select x 3 true)))"}
{"ok":true}
EXPECTED
  printf '%s' "$saved" | cmp - "$file"
)

check_library_context() (
  cd "$workspace"
  export DX_CACHE_DIR=$checks/library-context
  mkdir -p nested/{app/{src,tests},second/{src,tests},units,loose/std}
  write nested/units/lib.dx '(library "units" (expose size))'
  write nested/units/size.dx '(export/fn width [] i32/T 3)'
  mkdir nested/app/src/menu
  write nested/app/lib.dx '(library "app" (source "src") (depend measure (path "../units")) (expose view menu/items))'
  write nested/app/src/view.dx $'(import measure/size)
(export/fn width [] i32/T (size/width))'
  write 'nested/app/tests/width 令.test.dx' $'(import view)
(test "width" (= (view/width) 3))'
  write nested/second/lib.dx '(library "second" (source "src") (expose view))'
  write nested/second/src/view.dx '(export/fn width [] i32/T 4)'
  write nested/second/tests/width.test.dx $'(import view)
(test "second width" (= (view/width) 4))'
  write nested/loose/std/value.dx '(export/fn width [] i32/T 5)'
  write nested/loose/std/answer.dx $'(import value)\n(export/fn answer [] i32/T (let x (value/width) (+ x 2)))'
  write nested/loose/std/local.test.dx $'(import value)
(test "loose width" (= (value/width) 5))'
  cd nested
  check_named_module

  context=("${compiler[@]}" --workspace . --find-library)
  test='app/tests/width 令.test.dx'
  invoke 1 check "${compiler[@]}" --workspace . app/src/view.dx
  expect_text "$stderr" 'measure/size.dx: not found'
  invoke 1 test "${compiler[@]}" --workspace . "$test"
  expect_text "$stderr" 'view.dx: not found'
  invoke 0 definition "${context[@]}" "$test" --select '(atom view/width)'
  expect_text "$stdout" "$PWD/app/src/view.dx:2:12"
  "$repo/dx" check "${compiler[@]}" --workspace loose --find-library --stdin-import loose/std/value.dx loose/std/answer.dx <<'DX'
(export/fn width [] i32/T 7)
DX
  invoke 0 rename "${compiler[@]}" --workspace loose --find-library --edits loose/std/answer.dx 2 33 y
  expect_text "$stdout" '"replacement":"y"'
  invoke 0 check "${context[@]}" app/src/view.dx
  cmp /dev/null "$stdout"
  cmp /dev/null "$stderr"
  invoke 1 check "${compiler[@]}" --workspace app/src --find-library app/src/view.dx
  expect_text "$stderr" 'measure/size.dx: not found'

  "$repo/dx" check "${context[@]}" --stdin-file 'app/src/unsaved 令.dx' <app/src/view.dx >"$stdout" 2>"$stderr"
  cmp /dev/null "$stdout"
  cmp /dev/null "$stderr"
  "$repo/dx" test "${context[@]}" --list --stdin-file 'app/tests/unsaved 令.test.dx' <"$test" >"$stdout" 2>"$stderr"
  expect_stdout 'app/tests/unsaved 令.test.dx:2:15 width'
  cmp /dev/null "$stderr"
  "$repo/dx" test "${context[@]}" --stdin-file 'app/tests/unsaved 令.test.dx' <"$test" >"$stdout" 2>"$stderr"
  expect_text "$stdout" 'ok app/tests/unsaved 令.test.dx · width'

  write nested/app/tests/example.md '# Example

```dx
(import view)
(test "document width" (= (view/width) 3))
```
'
  invoke 0 test "${context[@]}" app/tests/example.md
  expect_text "$stdout" 'ok app/tests/example.md · document width'
  "$repo/dx" test "${context[@]}" --stdin-file 'app/tests/unsaved 令.md' <app/tests/example.md >"$stdout" 2>"$stderr"
  expect_text "$stdout" 'ok app/tests/unsaved 令.md · document width'

  invoke 0 test "${context[@]}" --list app second
  cmp - "$stdout" <<'DX'
app/tests/width 令.test.dx:2:15 width
second/tests/width.test.dx:2:22 second width
DX
  invoke 0 test "${context[@]}" app second
  expect_text "$stdout" 'ok app/tests/width 令.test.dx · width'
  expect_text "$stdout" 'ok second/tests/width.test.dx · second width'
  expect_text "$stdout" '2 passed, 0 failed, 0 file errors'
  invoke 0 test "${context[@]}" 'loose/std/local.test.dx'
  expect_text "$stdout" 'ok loose/std/local.test.dx · loose width'
  invoke 0 test "${compiler[@]}" --workspace loose --find-library 'loose/std/local.test.dx'
  expect_text "$stdout" 'ok loose/std/local.test.dx · loose width'

  # A project directory named std keeps its own siblings when the preview reloads the entry.
  "$repo/dx" check "${compiler[@]}" --workspace loose --find-library --stdio loose/std/answer.dx > "$stdout" 2> "$stderr" <<'REQUESTS'
check
rename 2 33 y
patch (replace (atom 2) 1)
check-source "(import value)\n(export/fn answer [] i32/T (let z (value/width) (+ z 3)))" rename 2 33 v
check-source "(import value)\n(export/fn answer [] i32/T (let z (value/width) (+ z 3)))" patch (replace (atom 3) 4)
check-import "std/value.dx" "(export/fn width [] i32/T 5)" patch (replace (atom 2) 5)
check
REQUESTS
  cmp /dev/null "$stderr"
  cmp - "$stdout" <<'EXPECTED'
{"ok":true}
{"ok":true,"source":"(import value)\n(export/fn answer [] i32/T (let y (value/width) (+ y 2)))"}
{"ok":true,"source":"(import value)\n(export/fn answer [] i32/T (let x (value/width) (+ x 1)))"}
{"ok":true,"source":"(import value)\n(export/fn answer [] i32/T (let v (value/width) (+ v 3)))"}
{"ok":true,"source":"(import value)\n(export/fn answer [] i32/T (let z (value/width) (+ z 4)))"}
{"ok":true,"source":"(import value)\n(export/fn answer [] i32/T (let x (value/width) (+ x 5)))"}
{"ok":true}
EXPECTED

  python3 -I - "$repo/dx" "$seed" <<'PY_SESSION'
import json
from pathlib import Path
import subprocess
import sys

entry = Path('app/src/view.dx')
candidate = entry.with_name('lib.dx')
with subprocess.Popen([sys.argv[1], 'check', '--compiler', sys.argv[2], '--workspace', '.',
                       '--find-library', '--stdio', entry],
                      stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) as worker:
    def query(line):
        worker.stdin.write(line + '\n')
        worker.stdin.flush()
        return json.loads(worker.stdout.readline())

    assert query('check') == {'ok': True}
    assert query('check-source ' + json.dumps(entry.read_text())) == {'ok': True}
    with candidate.open('x') as out:
        out.write('(library "closer")')
    problem = query('check')
    assert not problem['ok'] and 'app/src/view.dx:1:1:' in problem['diagnostic'], problem
    assert 'measure/size.dx: not found' in problem['diagnostic'], problem
    candidate.rename(candidate.with_name('former-manifest.dx'))
    assert query('check') == {'ok': True}
    worker.stdin.close()
    assert worker.wait() == 0 and worker.stderr.read() == ''
PY_SESSION
  check_nested_target() (
    cd app
    write nested/app/src/lib.dx '(library "closer" (target same (command "entry.dx")))'
    write nested/app/src/entry.dx $'(import measure/size)\n(import std/cli)\n(import std/text)\n(fn main [] unit/T (cli/println (text/format (size/width))))'
    put nested/app '(library "app" (source "src") (depend measure (path "../units")) (target nested (command "src/entry.dx")))'
    selected=("${compiler[@]}" --workspace .. --target nested)
    invoke 0 check "${selected[@]}"
    invoke 0 run "${selected[@]}"
    expect_stdout 3
    invoke 0 build "${selected[@]}" -o "$checks/nested.wasm"
    capture 0 wasmtime "$checks/nested.wasm"
    expect_stdout 3
    invoke 0 build "${selected[@]}" --format wat -o "$checks/nested.wat"
    expect_text "$checks/nested.wat" '(module'
    invoke 0 build "${compiler[@]}" --workspace .. --source-map --target nested -o "$checks/mapped.wasm"
    expect_text "$checks/mapped.wasm.map" 'app/src/entry.dx'
    invoke 2 build "${selected[@]}" -o dx.lock
    expect_text "$stderr" 'Invalid output path: dx.lock'
    test ! -e dx.lock
    check_closer_target() (
      cd src
      invoke 1 check "${compiler[@]}" --workspace ../.. --target same
      expect_text "$stderr" 'app/src/entry.dx:1:1:'
      expect_text "$stderr" 'measure/size.dx: not found'
    )
    check_closer_target
    ln -s src alias
    put nested/app '(library "app" (target nested (command "alias/entry.dx")))'
    invoke 1 check "${selected[@]}"
    expect_text "$stderr" 'expected a regular command entry inside the package'
    put nested/app '(library "app" (source "src") (depend measure (path "../units")) (expose view))'
  )
  check_nested_target
  printf '%s\n' list test | "$repo/dx" test "${context[@]}" --stdio "$test" >"$stdout" 2>"$stderr"
  expect_text "$stdout" '"stdout":"app/tests/width 令.test.dx:2:15 width\n"'
  expect_text "$stdout" '"stdout":"ok app/tests/width 令.test.dx · width\n1 passed, 0 failed, 0 file errors\n"'
  cmp /dev/null "$stderr"

  write nested/app/tests/lib.dx $'(import measure/size)
(export/fn ordinary [] i32/T (size/width))'
  invoke 0 check "${context[@]}" app/tests/lib.dx
  invoke 0 test "${context[@]}" "$test"
  expect_text "$stdout" 'ok app/tests/width 令.test.dx · width'
  put nested/app/tests '(library "nearby")'
  invoke 0 check "${context[@]}" app/tests/lib.dx
  capture 1 "$repo/dx" test "${context[@]}" "$test"
  expect_text "$stderr" 'app/tests/width 令.test.dx:1:1: app/tests/view.dx: not found'
  invoke 1 test "${context[@]}" --list "$test"
  expect_text "$stderr" 'app/tests/width 令.test.dx:1:1: app/tests/view.dx: not found'
  mv -- app/tests/lib.dx app/tests/nearby.dx
  invoke 0 test "${context[@]}" "$test"
  expect_text "$stdout" 'ok app/tests/width 令.test.dx · width'
)
check_library_context
printf 'Standalone local library reports, imports and diagnostics matched\n'
