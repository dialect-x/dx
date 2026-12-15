#!/usr/bin/env bash
set -euC -o pipefail

sdk="$RUNNER_TEMP/wasmtime-c-api"
mkdir "$sdk"
curl -fsSL --retry 3 -o "$sdk/archive.tar.xz" \
  https://github.com/bytecodealliance/wasmtime/releases/download/v48.0.11/wasmtime-v48.0.11-x86_64-linux-c-api.tar.xz
echo "e19c436df3926a5e7010fd2540e21e6d6d6e4542278bb4e8a332c8020844b8b6  $sdk/archive.tar.xz" | sha256sum --check
tar -xJf "$sdk/archive.tar.xz" --strip-components=1 -C "$sdk"
test -f "$sdk/include/wasmtime.h"
test -f "$sdk/lib/libwasmtime.a"
echo "WASMTIME_C_API=$sdk" >> "$GITHUB_ENV"
