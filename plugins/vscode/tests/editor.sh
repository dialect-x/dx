#!/usr/bin/env bash
# Runs VS Code in an isolated profile with a disposable multi-file project.
set -euo pipefail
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
printf '%s\n' '(import std/text)' '(fn clean [(s text/T)] text/T (text/trim s))' >"$job/workspace/label.dx"
if [[ -n ${DX_VSIX-} ]]; then
  unzip -q "$DX_VSIX" 'extension/*' -d "$job"
else
  mkdir "$job/extension"
  cp -R dist media skills syntaxes package.json snippets.json language-configuration.json "$job/extension/"
fi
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
if [[ ${1-} == --testing ]]; then
  shift
  entry=tests/test-explorer.ts
  mkdir "$job/workspace/greet"
  cp ../../examples/greet/*.dx "$job/workspace/greet/"
  marker='dX Test Explorer reported a failure, an unsaved fix and a changed dependency'
  printf '%s\n' '(import price)' '(test "price" (= (price/cost) 99))' '(test "valid" [seed] (>= seed 0))' >"$job/workspace/price.test.dx"
  if [[ -n ${DX_VSCODE_ARCHIVE-} ]]; then
    cp "$DX_VSCODE_ARCHIVE" "$job/extension/test.tar.gz"
    tar -xOzf "$DX_VSCODE_ARCHIVE" dx-tools/tools/version.txt > "$job/extension/test.version"
  else
    mkdir -p "$job"/dx-tools/{lib,std,tools}
    cp ../../lib/dx.wasm "$job/dx-tools/lib/"
    tar -xf "$job/extension/dist/std.tar" -C "$job/dx-tools"
    echo 'v1.2.3' > "$job/dx-tools/tools/version.txt"
    cp "$job/dx-tools/tools/version.txt" "$job/extension/test.version"
    COPYFILE_DISABLE=1 tar --format=ustar -czf "$job/extension/test.tar.gz" -C "$job" dx-tools
  fi
  client=desktop
  if [[ $host == web ]]; then client=web; fi
  cat tests/installed.cjs >> "$job/extension/dist/$client.js"
fi
node_modules/.bin/esbuild "$entry" --bundle --format=cjs --platform=browser --external:vscode --outfile="$job/extension/test.js"
"${CODE_BIN:-code}" --user-data-dir="$job/user" --extensions-dir="$job/extensions" \
  --extensionDevelopmentPath="$job/extension" --extensionTestsPath="$job/extension/test.js" \
  --disable-extensions --disable-workspace-trust --disable-telemetry --disable-gpu --skip-welcome --skip-release-notes \
  ${args[@]+"${args[@]}"} "$@" "$job/workspace" 2>&1 | tee "$job/output"
grep -Fq "dX editor test host $host" "$job/output"
grep -Fq "$marker" "$job/output"
