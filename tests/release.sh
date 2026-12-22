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
cat > answer.dx <<'DX'
; Computes the example result.
(fn value [] i32/T (+ 40 2))
DX
cat > main.dx <<'DX'
(import answer)
(import std/cli)

; Prints the example result.
(fn main [] unit/T (cli/println (answer/value)))
DX
cat > answer.test.dx <<'DX'
(import answer)

(test "answer" (= (answer/value) 42))
DX
expect() {
  local expected=$1 actual
  shift
  actual=$("$@")
  if [[ $actual != "$expected" ]]; then
    printf 'Expected %q from %q but got %q\n' "$expected" "$*" "$actual" >&2
    exit 1
  fi
}
# Run an extensionless script through the installed launcher and preserve arguments.
cat > greet <<'DX'
#!/usr/bin/env dx
(import std/cli)

; Prints the first script argument.
(fn main [] unit/T
  (cli/println (match (cli/args) ((:array first :rest) first) (_ "missing"))))
DX
chmod +x greet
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
# Check a generated program without writing source to the project.
check_pipeline() {
  local output=$work/$1
  mkdir "$output"
  printf '%s\n' '(fn root [(x i32/T)] i32/T (+ x 1))' |
    dx fix - |
    dx rename - --select '(inside (form +) (atom x))' amount |
    dx select --check --source '(replace (atom 1) 2)' - |
    dx fmt - |
    tee "$output/revision" |
    dx check -
  grep -Fxq '(fn root [(amount i32/T)] i32/T (+ amount 2))' "$output/revision"
  if dx rename - 1 9 y >"$output/preview" 2>"$output/diagnostic" <<< '(fn f [(x i32/T)] i32/T (let y 2 (+ x y)))'; then
    echo 'Expected rename to reject capture' >&2
    exit 1
  fi
  [[ ! -s $output/preview ]]
  grep -q '^<stdin>:.*would change the binding' "$output/diagnostic"
  local patch='(replace (atom 1) 2)' source='(import answer) (fn f [] i32/T (+ 1 (answer/value)))'
  expect "${source/1/2}" dx select --source --check --workspace . "$patch" - <<< "$source"
  if dx select --check --source "$patch" - >"$output/isolated" 2>"$output/missing" <<< "$source"; then exit 1
  else [[ $? == 2 ]]; fi
  [[ ! -s $output/isolated ]]
  grep -Fq 'answer.dx: not found' "$output/missing"
  if dx select --check --json '(replace (atom 1) true)' - >"$output/rows" 2>"$output/error" <<< '(fn f [] i32/T 1)'; then exit 1
  else [[ $? == 2 ]]; fi
  [[ ! -s $output/rows ]]
  grep -Fxq '<stdin>:1:16: function result expects i32/T, got bool/T' "$output/error"
}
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
      expect 'two words' ./greet 'two words'
      check_pipeline native
      expect 42 dx run main.dx
      dx check main.dx
      dx check - <<< '(fn value [] i32/T 42)'
      expect '{"ok":true,"source":"(fn f [] i32/T 42)"}' dx check --stdio main.dx <<'DX'
check-source "(fn f [] i32/T true)" patch (replace (atom true) 42)
DX
      printf 'check\r\ntype 5 34\rcheck' | expect $'{"ok":true}\n{"ok":true,"type":"(-> i32/T)"}\n{"ok":true}' dx check --stdio main.dx
      dx build main.dx -o checked.wasm
      cmp main.wasm checked.wasm
      # Exercise saved sources with both a cold and a populated proof cache.
      printf '%s\n' '(fn value [] i32/T (compile (+ 40 2)))' > number.dx
      printf '%s\n' '(import std/cli)' '(import number)' \
        '(fn main [] unit/T (cli/println (number/value)))' > saved.dx
      for pass in cold warm; do
        expect 42 dx run saved.dx
        dx build --module number.dx -o "$pass.wasm"
        cmp literal.wasm "$pass.wasm"
      done
      printf '%s\n' '(fn value [] i32/T (compile (+ 40 3)))' >| number.dx
      dx build saved.dx -o saved.wasm
      expect 43 wasmtime saved.wasm
      expect 43 dx run --read-dir . saved.dx
      printf '%s\n' '(fn value [] i32/T (compile (i32/div 1 0)))' >| number.dx
      if dx build saved.dx -o saved.wasm 2> saved.err; then exit 1; fi
      grep -Fxq "$PWD/number.dx:1:21: compile-time expression trapped" saved.err
      expect 43 wasmtime saved.wasm
      printf '%s\n' '(import std/cli)' \
        '(fn main [] unit/T (cli/println (compile (match (cli/env "HOME") ((Some _) true) (_ false)))))' > denied.dx
      if dx run --env HOME denied.dx 2> denied.err; then exit 1; fi
      grep -Fq 'compile cannot depend on a host import' denied.err
      # A failed evaluation must leave stdout empty and the next source independent.
      if dx build --module - >failed.wasm 2>failed.err <<< '(fn value [] i32/T (compile (i32/div 1 0)))'; then
        echo 'Expected compile-time evaluation to trap' >&2
        exit 1
      fi
      [[ ! -s failed.wasm ]]
      grep -Fxq '<stdin>:1:21: compile-time expression trapped' failed.err
      dx build --workspace . --module - >nested.wasm <<< '(import answer) (fn value [] i32/T (compile (+ (answer/value) (compile 0))))'
      cmp literal.wasm nested.wasm
      dx build - >calculated.wasm <<< '(import std/cli) (fn main [] unit/T (cli/println (compile (+ 40 2))))'
      expect 42 wasmtime calculated.wasm
      printf '%s\n' '(fn f [] i32/T true)' >broken.dx
      if dx build --workspace . --module - >broken.wasm 2>broken.err <<< '(import broken) (fn value [] i32/T (compile (broken/f)))'; then
        echo 'Expected an error in the imported file' >&2
        exit 1
      fi
      [[ ! -s broken.wasm ]]
      grep -Fxq "$PWD/broken.dx:1:16: function result expects i32/T, got bool/T" broken.err
      if dx check --workspace . - 2> imported.err <<< '(import broken)'; then exit 1; fi
      cmp broken.err imported.err
      if printf '\377' | dx build --module - >invalid.wasm 2>invalid.err; then
        echo 'Expected the compiler to reject invalid UTF-8' >&2
        exit 1
      fi
      [[ ! -s invalid.wasm ]]
      grep -Fxq '<stdin>: invalid UTF-8 at byte 0' invalid.err
      expect '(fn f [] i32/T 42)' dx fmt - <<< '(fn f [] i32/T 42)'
      dx fmt --check answer.dx
      dx help std/array >array-help
      grep -Fqx '(import std/array)' array-help
      expect main.dx dx search -l 'answer/value' main.dx
      expect 'answer.dx:2:1: (fn value [] i32/T (+ 40 2))' dx select '(form fn value)' answer.dx
      expect $'; Computes the example result.\n(fn value [] i32/T (+ 40 3))' dx select --check --source '(replace (atom 2) 3)' answer.dx
      printf 'test\n' | expect '{"status":0,"stdout":"ok answer.test.dx · answer\n1 passed, 0 failed, 0 file errors\n","stderr":""}' dx test --stdio answer.test.dx
      expect "answer.test.dx:3:16 answer" dx test --list
      expect "answer.test.dx:3:16 answer" dx test --list --filter answer
      expect $'ok answer.test.dx · answer\n1 passed, 0 failed, 0 file errors' dx test --filter answer
      expect $'ok answer.test.dx · answer\n1 passed, 0 failed, 0 file errors' dx test
      printf 'build\r\nbuild\rbuild' | expect $'{"ok":true}\n{"ok":true}\n{"ok":true}' dx build --stdio main.dx -o resident.wasm
      cmp main.wasm resident.wasm
      printf 'build\n' | expect '{"ok":true}' dx build --module --stdio answer.dx -o resident.wasm
      cmp answer.wasm resident.wasm
      printf '%s\n' '(import answer)' '(test "constant" (= (compile (answer/value)) 42))' > constant.test.dx
      expect $'ok constant.test.dx · constant\n1 passed, 0 failed, 0 file errors' dx test constant.test.dx
      expect $'ok <stdin> · piped\n1 passed, 0 failed, 0 file errors' dx test - <<< '(test "piped" true)'
      expect $'ok answer.test.dx · draft\n1 passed, 0 failed, 0 file errors' dx test --stdin-file answer.test.dx \
        <<< '(import answer) (test "draft" (= (compile (answer/value)) 42))'
      expect $'ok answer.test.dx · answer\n1 passed, 0 failed, 0 file errors' dx test answer.test.dx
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
