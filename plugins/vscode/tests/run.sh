#!/usr/bin/env bash
# Run the stdio checks against the archive an editor user downloads.
set -euo pipefail
cd "$(dirname "$0")/.."
job=$(mktemp -d "${TMPDIR:-/tmp}/dx-server.XXXXXXXX")
trap 'rm -rf "$job"' EXIT
tar -xzf dx-lsp.tar.gz -C "$job"
DX_LSP="$job/dx-lsp/dist/server.js" node --test tests/*.test.mjs
