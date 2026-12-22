#!/usr/bin/env bash
# Builds the resident Wasm publisher and clock-only script runner beside the compiler.
set -euC
[[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]] || { echo 'The build host requires Linux amd64.' >&2; exit 2; }
host=build-host
source "$(dirname -- "$0")/compile-host.sh"
