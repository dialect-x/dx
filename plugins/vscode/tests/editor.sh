#!/usr/bin/env bash
# Runs VS Code in an isolated profile with a disposable multi-file project.
set -euo pipefail
unset CDPATH
cd "$(dirname "$0")/.."
job=$(mktemp -d "${TMPDIR:-/tmp}/dx-editor-XXXXXX")
trap 'rm -rf -- "$job"' EXIT
mkdir "$job"/{workspace,extensions,user}
printf '%s\n' '; Counts cents.' '(export/fn cost [] i32/T 10)' '(fn hidden [] i32/T 2)' >"$job/workspace/price.dx"
printf '%s\n' '(export/fn cost [] i32/T 5)' >"$job/workspace/tax.dx"
printf '%s\n' '(import price :as p)' '(fn amount [] i32/T (+ (p/cost) (p/cost)))' \
  '(fn double [(x i32/T)] i32/T' '(+ x x))' >"$job/workspace/main.dx"
printf '%s\n' '(import price)' '(fn show [] i32/T (let g price/cost (g)))' >"$job/workspace/order.dx"
printf '%s\n' '(import tax)' '(fn show [] i32/T (tax/cost))' >"$job/workspace/other.dx"
printf '%s\n' '(import std/text)' '(import std/array)' '(import std/option)' '(import std/iter)' \
  '(fn quantities [] (iter/T i32/T) (iter/range 1 4))' \
  '(fn clean [(s text/T)] text/T (text/trim s))' \
  '(fn first [(items (array/T i32/T))] (option/T i32/T) (|> items (array/maybe-get :index 0)))' >"$job/workspace/label.dx"
if [[ -n ${DX_VSIX-} ]]; then
  unzip -q "$DX_VSIX" 'extension/*' -d "$job"
else
  mkdir "$job/extension"
  cp -R dist media skills syntaxes package.json snippets.json language-configuration.json "$job/extension/"
fi
# Keep settings outside the watched JSON inputs so the configuration event stands alone.
project="$job/editor.code-workspace"
printf '%s\n' '{"folders":[{"path":"workspace"}]}' > "$project"
entry=tests/editor.ts
marker='dX editor navigation, calls, completion, outline, rename, formatting and overlays passed'
args=()
host=node
if [[ ${1-} == web ]]; then
  shift
  args+=(--extensionDevelopmentKind=web)
  host=web
fi
if [[ ${1-} == desktop ]]; then shift; fi
if [[ ${1-} != --testing ]]; then
  # Compare the editor's successive quick fixes with a single CLI preview of the same draft.
  checkout=$(cd ../.. && pwd)
  cli=$checkout/dx
  if [[ -n ${DX_VSCODE_ARCHIVE-} ]]; then
    tar -xzf "$DX_VSCODE_ARCHIVE" -C "$job" dx-tools
    cli="$job/dx-tools/dx"
  fi
  (
    cd "$job/workspace"
    export DX_CACHE_DIR="$job/cli-cache"
    unset DX_COMPILER
    printf '%s\n' '(let/* [(hold (lambda [] i32/T x)) (x (p/cost)) (τ 1)] (hold)))' > unread.txt
    { sed '$d' main.dx; cat unread.txt; } | "$cli" lint --preview-fix --stdin-file main.dx > preview.txt
    grep -Fxq '(let/* [(hold (lambda [] i32/T x)) (_ (p/cost)) (_ 1)] (hold)))' preview.txt
    grep -Fxq '(+ x x))' main.dx
    printf '%s\n' '; Returns a price. 🐾' '(fn amount [] i32/T (tax/cost))' > need-tax.txt
    "$cli" fix --import tax --stdin-file main.dx < need-tax.txt > with-tax.txt
    { cat with-tax.txt; printf '\n%s\n' '(fn main [] unit/T (cli/println "hello"))'; } > need-cli.txt
    "$cli" fix --import std/cli --stdin-file main.dx < need-cli.txt > with-cli.txt
    cat > flow.txt <<'DX'
; @returns-unit ms
; @encode value url
(fn stamp [(value i32/T)] i32/T value)
; @param-unit delay s
; @encode delay url
(fn wait [(id i32/T) (delay i32/T)] i32/T (+ id delay))
(fn run [] i32/T
  (let/* [(spare "🐾") (n (stamp 4))]
    (wait :delay n :id 0)))
DX
    "$cli" lint --rule all --stdin-file main.dx < flow.txt > flow-warnings.txt
    "$cli" lint --rule all --explain --stdin-file main.dx < flow.txt > flow-explained.txt
    # Exercise the guide and its structural fix using the tools shipped with this extension.
    (
      work=$job
      export PATH="${cli%/*}:$PATH"
      source "$checkout/tests/release-loop.sh"
      mkdir "$job/lint"
      cd "$job/lint"
      lint_example_sources 'Check a JSON timestamp' stamp corrected
      lint_example_sources 'Encode a URL component once' segment once
      for name in stamp corrected segment once; do
        cp "$name.dx" "$job/workspace/$name.txt"
      done
    )
    mkdir -p shop/sub
    printf '%s\n' '(import sub/total)' > shop/run.dx
    printf '%s\n' '(export/fn one [] i32/T 1)' > shop/sub/units.dx
    printf '%s\n' '(import sub/units)' '(export/fn total [] i32/T (units/one))' > shop/sub/total.dx
    printf '%s\n' '(import sub/units)' '(export/fn total [] i32/T (let spare (units/one) 2))' > loose.txt
    "$cli" lint --workspace . --preview-fix --stdin-file shop/sub/total.dx < loose.txt > loose-preview.txt
    grep -Fxq '(export/fn total [] i32/T (let _ (units/one) 2))' loose-preview.txt
  )
  mkdir -p "$job/workspace/stable/tax plans" "$job/workspace/orders"
  printf '%s\n' '(fn pending [] i32/T 1)' >"$job/workspace/orders/lib.dx"
  printf '%s\n' '; @module' '; @subject billing' '' '(library "rates" (expose amount))' >"$job/workspace/stable/tax plans/lib.dx"
  printf '%s\n' '; Returns the fixed amount.' '(export/fn cents [] i32/T 10)' >"$job/workspace/stable/tax plans/amount.dx"
  cp ../../tests/fixtures/tcp-interim.dx "$job/workspace/reply.dx"
  printf '%s\r\n' '; @example' '; ```dx' '; (import price :as shop)' '; (test "📦" (= (shop/cost) 12))' \
    '; ```' '(fn idle [] unit/T ())' >"$job/workspace/receipt.dx"
  # Put price.dx in the second batch behind same-spelling calls that resolve to tax.dx.
  for number in {1..8}; do
    printf '%s\n' '(import tax :as p)' '(fn other [] i32/T (p/cost))' >"$job/workspace/prelude-$number.dx"
  done
fi
if [[ ${1-} == --testing ]]; then
  shift
  entry=tests/test-explorer.ts
  marker='dX Test Explorer reported a failure, an unsaved fix and a changed dependency'
  printf '%s\r\n' '(import price)' '(test "price" (= (price/cost) 99))' '; @example' '; ```dx' \
    '; (test "valid" [seed] (>= seed 0))' '; ```' '(fn ready [] bool/T true)' >"$job/workspace/price.test.dx"
  printf '%s\n' '{"cost":10}' >"$job/workspace/base.json"
  printf '%s\n' code local >"$job/workspace/rates.csv"
  mkdir "$job/workspace/impact"
  printf '%s\n' '(export/fn enabled [] bool/T false)' >"$job/workspace/impact/flag.dx"
  printf '%s\r\n' '(import flag)' '; @example' '; ```dx' '; (test "in docs" (! (checked)))' '; ```' \
    '(export/fn checked [] bool/T (flag/enabled))' '(test "in source" (checked))' >"$job/workspace/impact/bridge.dx"
  printf '%s\n' '(import bridge)' '(test "same" (bridge/checked))' '(test "open 🐾" (bridge/checked))' >"$job/workspace/impact/a.test.dx"
  printf '%s\r\n' '; @module' '; @example' '; ```dx' '; (import flag)' \
    '; (test "same" (if (flag/enabled) false true))' '; ```' >"$job/workspace/impact/b.test.dx"
  printf '%s\n' '(test "unrelated" false)' >"$job/workspace/impact/other.test.dx"
  if [[ -n ${DX_VSCODE_ARCHIVE-} ]]; then
    cp "$DX_VSCODE_ARCHIVE" "$job/extension/test.tar.gz"
    tar -xzf "$job/extension/test.tar.gz" -C "$job" dx-tools
    if [[ $(< "$job/dx-tools/tools/version.txt") == unreleased ]]; then
      echo 'Test Explorer needs a versioned archive. Unset DX_VSCODE_ARCHIVE to test the development seed.' >&2
      exit 1
    fi
    cli="$job/dx-tools/dx"
  else
    cli=$(cd ../.. && pwd)/dx
    mkdir -p "$job"/dx-tools/{lib,std,tools}
    cp ../../lib/dx.wasm "$job/dx-tools/lib/"
    tar -xf "$job/extension/dist/std.tar" -C "$job/dx-tools"
    echo 'v1.2.3' > "$job/dx-tools/tools/version.txt"
    COPYFILE_DISABLE=1 tar --format=ustar -czf "$job/extension/test.tar.gz" -C "$job" dx-tools
  fi
  cp "$job/dx-tools/tools/version.txt" "$job/extension/test.version"
  (
    export DX_CACHE_DIR="$job/cli-cache" DX_COMPILER="$job/dx-tools/lib/dx.wasm"
    "$cli" example greet "$job/workspace/greet"
    cd "$job/workspace/greet"
    "$cli" build . -o "$job/cli.wasm"
    test ! -e main.wasm
    # A development run can use a seed that predates project renames for the build.
    unset DX_COMPILER
    "$cli" references --all main.dx --select '(atom greeting/arguments)' > ../references.json
    "$cli" rename --all main.dx --select '(atom greeting/arguments)' parser > ../rename.json
    "$cli" example greet "$job/terminal"
    cd "$job/terminal"
    "$cli" test > "$job/before-tests"
    "$cli" rename --apply "$job/workspace/rename.json"
    "$cli" test > "$job/after-tests"
    grep -Fq '4 passed, 0 failed, 0 file errors' "$job/before-tests"
    cmp "$job/before-tests" "$job/after-tests"

    # Give the picker the terminal's exact suite order, including a closed example and a duplicate name.
    cd "$job/workspace"
    printf '%s\n' '(export/fn enabled [] bool/T true)' > "$job/draft"
    "$cli" test --list --affected impact/flag.dx impact > impact.txt
    "$cli" test --list --stdin-import impact/flag.dx impact < "$job/draft" > "$job/proposed"
    cmp impact.txt "$job/proposed"
    # A published toolchain may predate --inline but accepts the same suites by name.
    "$cli" test --list --affected impact/flag.dx impact impact/bridge.dx > inline.txt
    if "$cli" test --help | grep -F -- '--inline' >/dev/null; then
      "$cli" test --list --inline --stdin-import impact/flag.dx impact < "$job/draft" | cmp - inline.txt
    fi
    printf '%s\n' 'impact/a.test.dx:2:14 same' 'impact/a.test.dx:3:16 open 🐾' 'impact/b.test.dx:5:16 same' | cmp - impact.txt
    check_failures() {
      local expected=$1 status=0
      shift
      "$cli" test "$@" impact >| "$job/report" 2>| "$job/errors" || status=$?
      [[ $status == 1 ]] && grep -Fxq "$expected, 0 file errors" "$job/report" || {
        cat "$job/report" "$job/errors" >&2
        exit 1
      }
    }
    check_failures '2 passed, 1 failed' --stdin-import impact/flag.dx < "$job/draft"
    grep -Fq 'impact/b.test.dx:5:16: FAIL same' "$job/errors"
    check_failures '1 passed, 2 failed' --affected impact/flag.dx
    check_failures '1 passed, 3 failed'
    grep -Fq 'impact/other.test.dx:1:19: FAIL unrelated' "$job/errors"
  )
  client=desktop
  if [[ $host == web ]]; then client=web; fi
  # Only the test copy drives the project prompts and selects a file without a native save dialog.
  bundle="$job/extension/dist/$client.js"
  sed "/Insert the client bundle here/r $bundle" tests/installed.cjs > "$job/client.js"
  mv "$job/client.js" "$bundle"
fi
node_modules/.bin/esbuild "$entry" --bundle --format=cjs --platform=browser --external:vscode --outfile="$job/extension/test.js"
"${CODE_BIN:-code}" --user-data-dir="$job/user" --extensions-dir="$job/extensions" \
  --extensionDevelopmentPath="$job/extension" --extensionTestsPath="$job/extension/test.js" \
  --disable-extensions --disable-workspace-trust --disable-telemetry --disable-gpu --skip-welcome --skip-release-notes \
  ${args[@]+"${args[@]}"} "$@" "$project" 2>&1 | tee "$job/output"
grep -Fq "dX editor test host $host" "$job/output"
grep -Fq "$marker" "$job/output"
if [[ $entry == tests/test-explorer.ts ]]; then
  grep -Fq 'dX selected an offline archive in a fresh profile' "$job/output"
  grep -Fq 'dX ran with the workspace copy after deleting the default and cleared both pins' "$job/output"
  grep -Fq 'dX selected closed tests, cancelled discovery and stopped a stale preview' "$job/output"
  grep -Fq 'dX continuous testing followed a saved dependency and kept exclusions after a repair' "$job/output"
  grep -Fxq '(export/fn enabled [] bool/T false)' "$job/workspace/impact/flag.dx"
  for file in greeting.dx greeting.test.dx main.dx; do
    cmp "$job/terminal/$file" "$job/workspace/greet/$file"
  done
  echo "dX $host saved the same three sources as dx rename --apply"
  cmp "$job/cli.wasm" "$job/workspace/greet/before.wasm"
  cmp "$job/cli.wasm" "$job/workspace/greet/main.wasm"
  (
    cd "$job/workspace/greet"
    export DX_CACHE_DIR="$job/cli-cache" DX_COMPILER="$job/dx-tools/lib/dx.wasm"
    "$cli" build . -o "$job/renamed.wasm"
    cmp "$job/cli.wasm" "$job/renamed.wasm"
  )
  wasmtime run "$job/workspace/greet/main.wasm" -l Ada | cmp - <(printf 'HELLO, Ada!\n')
  echo "dX $host builds matched the CLI before and after the project rename"
  grep -Fq 'dX created and tested a command and a library and preserved an intervening folder' "$job/output"
  grep -Fq 'dX ran literal and JSON arguments, kept a failure status and followed two unsaved edits' "$job/output"
  ../../dx new "$job/postcard"
  ../../dx new --lib "$job/labels"
  for name in postcard labels; do
    diff -r "$job/$name" "$job/workspace/$name"
  done
  echo "dX $host starters matched dx new byte for byte"
fi
