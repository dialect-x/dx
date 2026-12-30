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
  cp -R dist skills syntaxes package.json snippets.json language-configuration.json "$job/extension/"
fi
node_modules/.bin/esbuild tests/editor.ts --bundle --format=cjs --platform=browser --external:vscode --outfile="$job/extension/test.js"
args=()
host=node
if [[ ${1-} == web ]]; then
  shift
  args+=(--extensionDevelopmentKind=web)
  host=web
fi
if [[ ${1-} == desktop ]]; then shift; fi
"${CODE_BIN:-code}" --user-data-dir="$job/user" --extensions-dir="$job/extensions" \
  --extensionDevelopmentPath="$job/extension" --extensionTestsPath="$job/extension/test.js" \
  --disable-extensions --disable-workspace-trust --disable-telemetry --disable-gpu --skip-welcome --skip-release-notes \
  ${args[@]+"${args[@]}"} "$@" "$job/workspace" 2>&1 | tee "$job/output"
grep -Fq "dX editor test host $host" "$job/output"
grep -Fq 'dX editor navigation, calls, completion, outline, rename, formatting and overlays passed' "$job/output"
