#!/usr/bin/env bash
# Assembles the desktop and browser entry points from the same checked sources.
set -euo pipefail
unset CDPATH
cd "$(dirname "$0")"
root=$(cd ../.. && pwd)
mkdir -p dist skills/dx
cp "$root/plugins/dx-language/skills/dx/SKILL.md" skills/dx/
cp "$root/LICENSE" LICENSE
(
  cd "$root"
  ./dx build --module compiler/editor.dx -o plugins/vscode/dist/editor.wasm
  ./dx build tools/project.dx -o plugins/vscode/dist/project.wasm
  for name in kit protocol; do
    ./dx build --module "support/editor-$name.dx" -o "plugins/vscode/dist/$name.wasm"
  done
)
bundle=(node_modules/.bin/esbuild --bundle --target=es2022 --minify --legal-comments=inline)
"${bundle[@]}" src/desktop.ts --external:vscode --platform=node --format=cjs --outfile=dist/desktop.js
"${bundle[@]}" src/web.ts --external:vscode --platform=browser --format=cjs --outfile=dist/web.js
"${bundle[@]}" src/desktop-worker.ts --platform=node --format=cjs --outfile=dist/server.js
"${bundle[@]}" src/web-worker.ts --platform=browser --format=iife --outfile=dist/web-worker.js
"${bundle[@]}" src/desktop-test.ts --platform=node --format=cjs --outfile=dist/desktop-test.js
"${bundle[@]}" src/web-test.ts --platform=browser --format=iife --outfile=dist/web-test.js
{
  cat "$root/unicode-license.txt"
  for package in vscode-{languageclient,languageserver,languageserver-protocol,languageserver-types,languageserver-textdocument,jsonrpc}; do
    printf '\n%s\n' "$package"
    cat "node_modules/$package/License.txt"
    if [[ -f node_modules/$package/thirdpartynotices.txt ]]; then cat "node_modules/$package/thirdpartynotices.txt"; fi
  done
  for file in @bjorn3/browser_wasi_shim/LICENSE-MIT semver/LICENSE vscode-uri/LICENSE.md; do
    printf '\n%s\n' "${file%/*}"
    cat "node_modules/$file"
  done
} > THIRD-PARTY.txt
(
  cd "$root"
  export LC_ALL=C
  job=$(mktemp -d "${TMPDIR:-/tmp}/dx-bundle.XXXXXXXX")
  trap 'rm -rf "$job"' EXIT
  ./dx build support/editor-bundle.dx -o "$job/bundle.wasm"
  standard=()
  for file in std/*.dx; do
    if [[ $file != *.test.dx && -f $file && ! -L $file ]]; then standard+=("${file#std/}"); fi
  done
  stage=$(mktemp -d plugins/vscode/.dx-bundle.XXXXXXXX)
  trap 'rm -rf "$job" "$stage"' EXIT
  run=(wasmtime run -W gc=y,function-references=y,tail-call=y)
  "${run[@]}" --dir std::. "$job/bundle.wasm" "${standard[@]}" > "$stage/std.tar"
  mv "$stage/std.tar" plugins/vscode/dist/std.tar
  "${run[@]}" --dir plugins/vscode::. --dir std::std "$job/bundle.wasm" --server "${standard[@]}" > "$stage/dx-lsp.tar.gz"
  mv "$stage/dx-lsp.tar.gz" plugins/vscode/
)
