#!/bin/sh
# Builds a fixed-width provider for the viewport example.
set -eu
stage=$DX_PROVIDER_STAGE
dx build --module metrics.dx -o "$stage/metrics-core.wasm"
wasm-tools component embed --world provider ../../wit "$stage/metrics-core.wasm" -o "$stage/embedded.wasm"
wasm-tools component new "$stage/embedded.wasm" -o "$stage/metrics-component.wasm"
printf '{"format":"dx-artifacts-v1","provider":{"target":"%s","triple":"%s","profile":"%s","id":"%s"},"files":[{"role":"core","path":"metrics-core.wasm"},{"role":"component","path":"metrics-component.wasm"}]}\n' \
  "$DX_PROVIDER_TARGET" "$DX_PROVIDER_TRIPLE" "$DX_PROVIDER_PROFILE" "$DX_PROVIDER_ID" >"$stage/artifacts.json"
