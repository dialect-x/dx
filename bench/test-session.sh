#!/usr/bin/env bash
# Runs a resident test benchmark with a generated suite of the requested size.
set -euCo pipefail
if (( $# < 1 || $# > 2 )) || [[ ! $1 =~ ^[1-9][0-9]*$ || ( ${2-test} != test && ${2-test} != results ) ]]; then
  echo 'Usage: bench/test-session.sh COUNT [test | results]' >&2
  exit 2
fi
exec bash "$(dirname -- "$0")/session-driver.sh" test-session "$1" "${2-test}"
