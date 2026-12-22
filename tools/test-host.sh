#!/usr/bin/env bash
# Builds the native test engine and its dX reporter for the current installation.
set -euC
[[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]] || { echo 'The test host requires Linux amd64.' >&2; exit 2; }
host=test-host
source "$(dirname -- "$0")/compile-host.sh"
