#!/usr/bin/env bash
# Use the same upstream archives and checksums as the installed toolchain.
set -euCo pipefail
unset CDPATH DX_PREVIOUS_HOST
repo=$(cd -P -- "$(dirname -- "$0")/.." && pwd)
host=$RUNNER_TEMP/dx-host
bash "$repo/tools/install-host.sh" "${1:-sdk}" "$host" "$RUNNER_TEMP/dx-archives"
echo "WASMTIME_C_API=$host/sdk" >> "$GITHUB_ENV"
