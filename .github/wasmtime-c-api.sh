#!/usr/bin/env bash
set -euC -o pipefail

case $(uname -sm) in
  'Linux x86_64')
    target=x86_64-linux
    digest=e19c436df3926a5e7010fd2540e21e6d6d6e4542278bb4e8a332c8020844b8b6
    checksum=(sha256sum)
    shared=so ;;
  'Linux aarch64')
    target=aarch64-linux
    digest=38131da38244a637381e984a5423272f0049a89c0153cfd5e13ceee057d017b4
    checksum=(sha256sum)
    shared=so ;;
  'Darwin arm64')
    target=aarch64-macos
    digest=b9136e7a23ba1755546630808ebee3a23492f27acfdf9eb0630a582738bcede4
    checksum=(shasum -a 256)
    shared=dylib ;;
  *) echo 'No pinned Wasmtime C API for this runner.' >&2; exit 1 ;;
esac
sdk="$RUNNER_TEMP/wasmtime-c-api"
mkdir "$sdk"
# Retry connection resets and interrupted transfers into the same file before checking its digest.
curl -fsSL --retry 3 --retry-all-errors --connect-timeout 20 --max-time 120 -o "$sdk/archive.tar.xz" \
  "https://github.com/bytecodealliance/wasmtime/releases/download/v48.0.11/wasmtime-v48.0.11-$target-c-api.tar.xz"
printf '%s  %s\n' "$digest" "$sdk/archive.tar.xz" | "${checksum[@]}" --check
tar -xJf "$sdk/archive.tar.xz" --strip-components=1 -C "$sdk"
test -f "$sdk/include/wasmtime.h"
test -f "$sdk/lib/libwasmtime.a"
test -f "$sdk/lib/libwasmtime.$shared"
echo "WASMTIME_C_API=$sdk" >> "$GITHUB_ENV"
