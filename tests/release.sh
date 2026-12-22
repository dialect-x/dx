#!/usr/bin/env bash
set -euC -o pipefail
if [[ $# != 1 && ( $# != 2 || ${2-} != --native ) ]]; then
  echo 'Usage: tests/release.sh RELEASE_DIRECTORY [--native]' >&2
  exit 2
fi
tests=$(cd -- "$(dirname -- "$0")" && pwd)
release=$(cd -- "$1" && pwd)
(
  cd -- "$release"
  if [[ $(uname -s) == Darwin ]]; then
    shasum -a 256 -c dx.wasm.sha256 dx-tools.tar.gz.sha256
  else
    sha256sum --check dx.wasm.sha256 dx-tools.tar.gz.sha256
  fi
)
node "$(dirname -- "$0")/release.mjs" "$release"
bash "$(dirname -- "$0")/install.sh" "$@"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
work=$(cd "$work" && pwd)
mkdir "$work/installed tools" "$work/project" "$work/home"
tar -xzf "$release/dx-tools.tar.gz" -C "$work/installed tools"
bundle="$work/installed tools/dx-tools"
cmp "$release/dx.wasm" "$bundle/lib/dx.wasm"
node "$(dirname -- "$0")/help.mjs" "$bundle"
[[ ! -e $bundle/_build && ! -e $bundle/.local && ! -e $bundle/compiler/lookup.dx ]]
# Exercise the installed bundle’s own cache even when the caller redirects builds.
unset DX_COMPILER DX_CACHE_DIR
export WASMTIME_C_API=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
export HOME="$work/home" PATH="$bundle:$PATH"
cd "$work/project"
[[ $(command -v dx) == "$bundle/dx" ]]
source "$tests/release-loop.sh"
release_project
expect 'two words' ./greet 'two words'
expect --help ./greet --help
dx check main.dx
# Check an unsaved revision under the original entry name and return to disk.
expect $'{"ok":true}\n{"ok":true,"type":"(-> i32/T)"}\n{"ok":true}' dx check --stdio main.dx <<'DX'
check-source "(import answer)\n(fn other [] i32/T (answer/value))"
check-source "(import answer)\n(fn other [] i32/T (answer/value))" type 2 5
check
DX
expect '{"ok":true,"source":"(fn f [(n i32/T)] i32/T n)"}' dx check --stdio main.dx <<'DX'
check-source "(fn f [(x i32/T)] i32/T x)" rename --offset 8 n
DX
expect '{"ok":true,"source":"(fn f [] i32/T 42)"}' dx check --stdio main.dx <<'DX'
check-source "(fn f [] i32/T true)" patch (replace (atom true) 42)
DX
check_pipeline general
# Exercise resident tools through the installed launcher in a project outside the bundle.
printf '%s\n' check 'type 5 34' 'definition 5 34' 'effects main' | dx check --stdio main.dx | node -e '
  const assert = require("node:assert/strict")
  const replies = require("node:fs").readFileSync(0, "utf8").trimEnd().split("\n").map(line => JSON.parse(line))
  assert.equal(replies.length, 4)
  assert.deepEqual(replies[0], {ok: true})
  assert.deepEqual(replies[1], {ok: true, type: "(-> i32/T)"})
  assert.deepEqual(replies[2], {ok: true, definition: process.cwd() + "/answer.dx:2:5"})
  assert.equal(replies[3].ok, true)
  assert.match(replies[3].effects, /"fd_write"/)
'
printf '%s\n' build build | expect $'{"ok":true}\n{"ok":true}' dx build --module --stdio answer.dx
expect 42 node -e '
  const wasm = new WebAssembly.Module(require("node:fs").readFileSync("answer.wasm"))
  console.log(new WebAssembly.Instance(wasm).exports.value())
'
dx recover answer.wasm value > recovered.dx
dx build --module recovered.dx
cmp answer.wasm recovered.wasm
# Check that the installed tool bundle carries the evaluator and the isolated host can run it.
dx build --module - > constant.wasm <<'DX'
(fn/private compute [] i32/T (* 6 7))
(fn value [] i32/T (compile (compute)))
DX
dx build --module - > literal.wasm <<'DX'
(fn value [] i32/T 42)
DX
cmp constant.wasm literal.wasm
dx test
expect 42 dx run main.dx
expect main.dx dx search -l 'answer/value' main.dx
expect 'answer.dx:2:1: (fn value [] i32/T (+ 40 2))' dx select '(form fn value)' answer.dx
dx build main.dx -o main.wasm
expect 42 wasmtime main.wasm
[[ -d $bundle/_build ]]
rm -r -- "$bundle/_build"
cmp "$release/dx.wasm" "$bundle/lib/dx.wasm"
expect 42 dx run main.dx
if [[ ${2-} == --native ]]; then
  if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then
    bash "$bundle/tools/build-host.sh"
    bash "$bundle/tools/test-host.sh"
    node "$tests/build-session.mjs" --compiler "$bundle/lib/dx.wasm" --launcher "$bundle/dx"
    mkdir "$work/no-node"
    : > "$work/no-node/calls"
    cat > "$work/no-node/node" <<'BLOCK'
#!/bin/sh
echo "Unexpected Node invocation: $1" >> "${0%/*}/calls"
exit 42
BLOCK
    chmod +x "$work/no-node/node"
    (
      # Keep the earlier general runner from warming any dX command or tool cache.
      export PATH="$work/no-node:$PATH" DX_CACHE_DIR="$work/native cache"
      check_release_loop "$bundle/lib/dx.wasm"
      if [[ -s $work/no-node/calls ]]; then
        cat "$work/no-node/calls" >&2
        exit 1
      fi
    )
  fi
  dx build main.dx --format native -o main
  PATH='' expect 42 ./main
fi
echo 'Packaged dX passed external project and cache reset checks'
