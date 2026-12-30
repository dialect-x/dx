#!/usr/bin/env bash
# Assembles the desktop and browser entry points from the same checked sources.
set -euo pipefail
cd "$(dirname "$0")"
root=$(cd ../.. && pwd)
mkdir -p dist skills/dx
cp "$root/plugins/dx-language/skills/dx/SKILL.md" skills/dx/
cp "$root/LICENSE" LICENSE
(
  cd "$root"
  ./dx build --module compiler/editor.dx -o plugins/vscode/dist/editor.wasm
  for name in kit protocol; do
    ./dx build --module "support/editor-$name.dx" -o "plugins/vscode/dist/$name.wasm"
  done
  standard=()
  for file in std/*.dx; do
    if [[ $file != *.test.dx && -f $file && ! -L $file ]]; then standard+=("$file"); fi
  done
  COPYFILE_DISABLE=1 tar --format=ustar -cf plugins/vscode/dist/std.tar "${standard[@]}"
)
bundle=(node_modules/.bin/esbuild --bundle --target=es2022 --minify --legal-comments=inline)
"${bundle[@]}" src/desktop.ts --external:vscode --platform=node --format=cjs --outfile=dist/desktop.js
"${bundle[@]}" src/web.ts --external:vscode --platform=browser --format=cjs --outfile=dist/web.js
"${bundle[@]}" src/desktop-worker.ts --platform=node --format=cjs --outfile=dist/server.js
"${bundle[@]}" src/web-worker.ts --platform=browser --format=iife --outfile=dist/web-worker.js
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
