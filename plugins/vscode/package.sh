#!/usr/bin/env bash
# Normalize the VSIX inputs without changing checkout permissions.
set -euo pipefail
unset CDPATH
cd "$(dirname "$0")"
umask 022
export LC_ALL=C TZ=UTC SOURCE_DATE_EPOCH=315532800
root=$PWD
job=$(mktemp -d "${TMPDIR:-/tmp}/dx-vsix.XXXXXXXX")
trap 'rm -rf "$job"' EXIT
mkdir -p "$job/dist" "$job/media" "$job/skills/dx" "$job/syntaxes"
for file in package.json README.md LICENSE THIRD-PARTY.txt language-configuration.json snippets.json \
  media/icon-{dark-256,dark-64,light-64}.png skills/dx/SKILL.md syntaxes/dx.json \
  dist/{desktop.js,web.js,web-worker.js,server.js,desktop-test.js,web-test.js,editor.wasm,protocol.wasm,kit.wasm,project.wasm,std.tar}; do
  install -m 0644 "$file" "$job/$file"
done
stage=$(mktemp -d "$root/.dx-vsix.XXXXXXXX")
trap 'rm -rf "$job" "$stage"' EXIT
(
  cd "$job"
  "$root/node_modules/.bin/vsce" package --no-dependencies --out "$stage/dx.vsix"
)
mv "$stage/dx.vsix" dx.vsix
