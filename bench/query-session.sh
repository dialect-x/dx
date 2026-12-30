#!/usr/bin/env bash
set -euCo pipefail
mode=saved
entry=tests/fixtures/cli/json-total.dx
if (( $# > 1 )) || [[ ${1-} == -* && $1 != --unsaved ]]; then
  echo 'Usage: bench/query-session.sh [--unsaved | FILE]' >&2
  exit 2
elif [[ ${1-} == --unsaved ]]; then
  mode=unsaved
elif (( $# )); then
  mode=file
  entry=$1
fi
exec bash "$(dirname -- "$0")/session-driver.sh" query-session "$mode" "$entry"
