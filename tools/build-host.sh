#!/usr/bin/env bash
# Builds the optional resident Wasm publisher next to the installed compiler.
set -euC
[[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]] || { echo 'The build host requires Linux amd64.' >&2; exit 2; }
host=build-host
source "$(dirname -- "$0")/compile-host.sh"
