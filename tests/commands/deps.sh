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
  printf '%s' "$2" >"$workspace/$1/dx.lib"
}

write() (
  set -C
  printf '%s' "$2" >"$workspace/$1"
)

mkdir "$workspace"/{app,left,right,shared}
cd -- "$app"
put app '(library "sample 🙂" (source "src/") (expose z a/b))'
deps 0 "${compiler[@]}"
cmp - "$stdout" <<'DX'
(dependencies "sample 🙂"
  (library "sample 🙂"
    (manifest "dx.lib")
    (source "src")
    (expose "a/b" "z")))
DX
ln -s ../left external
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
        {"name": "app", "manifest": "dx.lib", "source": ".", "expose": [],
         "dependencies": {"a": "left", "z": "right"}},
        {"name": "common", "manifest": "../shared/dx.lib", "source": "../shared/src",
         "expose": ["a/b", "z"], "dependencies": {}},
        {"name": "left", "manifest": "../left/dx.lib", "source": "../left", "expose": [],
         "dependencies": {"data": "common"}},
        {"name": "right", "manifest": "../right/dx.lib", "source": "../right", "expose": [],
         "dependencies": {"model": "common"}},
    ],
}, actual
PY
cmp - "$checks/diamond" <<'DX'
(dependencies "app"
  (library "app"
    (manifest "dx.lib")
    (source ".")
    (depend "a" "left")
    (depend "z" "right"))
  (library "common"
    (manifest "../shared/dx.lib")
    (source "../shared/src")
    (expose "a/b" "z"))
  (library "left"
    (manifest "../left/dx.lib")
    (source "../left")
    (depend "data" "common"))
  (library "right"
    (manifest "../right/dx.lib")
    (source "../right")
    (depend "model" "common")))
DX

# Each arm imports the same opaque type through a different local nickname.
put left '(library "left" (expose api) (depend data (path "../shared")))'
put right '(library "right" (expose api) (depend model (path "../shared")))'
shared='(library "common" (source "src") (expose item))'
put shared "$shared"
mkdir "$workspace/shared/src"

# A namespace cycle within the shared library must preserve one opaque identity on both arms.
write shared/src/item.dx '(import helper) (struct/opaque T [(s text/T)]) (fn make [(s text/T)] T (new T (helper/id s))) (fn read [(x T)] text/T (get x s))'
write shared/src/helper.dx '(import item) (fn id [(s text/T)] text/T s)'
write left/detail.dx '(fn label [] text/T "shared")'
write left/api.dx '(import data/item) (import detail) (fn make [] item/T (item/make (detail/label)))'
write right/detail.dx '(fn suffix [] text/T "!")'
write right/api.dx '(import std/text) (import model/item :as i) (import detail) (fn read [(x i/T)] text/T (text/format (i/read x) (detail/suffix)))'
imports='(import std/text) (import a/api :as f) (import z/api :as q)'
call='(fn message [] text/T (q/read (f/make)))'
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
expect_text "$stderr" 'No direct Git dependencies in dx.lib'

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
expect_stdout "$workspace/right/api.dx:1:65"
write app/grant.dx "$(cat <<'DX'
(import std/cli)
(fn main [] unit/T
  (match (cli/read-file-text "left/dx.lib")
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
write app/inline.dx '(namespace a/api (fn f [] i32/T 0))'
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
  match=$(LC_ALL=C grep -aobFm1 'dx.lib:' "$stderr")
  local offset=${match%%:*}
  printf 'dx.lib: %s\n' "$2" | cmp - <(tail -c "+$((offset + 1))" "$stderr")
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
    (manifest "dx.lib")
    (source ".")
    (target "a" (command "first file.dx"))
    (target "z" (command "late.dx"))
    (depend "lib" "common"))
  (library "common"
    (manifest "../shared/dx.lib")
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
parity first.dx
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
cp "$output" "$checks/good.wasm"
invoke 1 check "${compiler[@]}" --target unknown
expect_text "$stderr" 'dx.lib:1:1: unknown target'
invoke 2 build "${compiler[@]}" --module --target greet
expect_text "$stderr" Usage
invoke 2 check "${compiler[@]}" --stdio --target greet
expect_text "$stderr" Usage
put app $'(library "app" (target greet (command "first.dx"))\n  (target greet (command "other name.dx")))'
invoke 1 check "${named[@]}"
expect_text "$stderr" 'dx.lib:2:11: duplicate target'
target ../left/api.dx
invoke 1 build "${named[@]}" -o "$output"
expect_text "$stderr" 'dx.lib:2:26: expected a .dx file'
ln -s ../left/api.dx link.dx
target link.dx
invoke 1 build "${named[@]}" -o "$output"
expect_text "$stderr" 'regular command entry'
cmp "$output" "$checks/good.wasm"
put app '(library "app")'
write app/dx.lock ''
deps 1 "${compiler[@]}"
expect_text "$stderr" 'stale dx.lock'
invoke 1 check "${granted[@]}" main.dx
expect_text "$stderr" 'stale dx.lock'
printf 'Standalone local library reports, imports and diagnostics matched\n'
