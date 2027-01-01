#!/usr/bin/env bash
# Builds script runners on ARM64 and the resident compiler with its runners on Linux amd64.
set -euC
unset CDPATH
if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then
  host=build-host
elif [[ ( $OSTYPE == darwin* || $OSTYPE == linux* ) && ( $HOSTTYPE == arm64 || $HOSTTYPE == aarch64 ) ]]; then
  host=script-host
else
  echo 'Script runners require Apple Silicon, Linux ARM64 or Linux amd64.' >&2
  exit 2
fi
source "$(dirname -- "$0")/compile-host.sh"
