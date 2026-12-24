#!/usr/bin/env bash
# Keeps each resident compiler connected for both dependency workloads.
set -euCo pipefail
if (( $# > 1 )) || [[ ! ${1-7} =~ ^[1-9][0-9]*$ || ! ${1-7} =~ [13579]$ ]]; then
  echo 'Usage: bench/build-session.sh [ODD_ROUNDS]' >&2
  exit 2
fi
operation=build
source "$(dirname -- "$0")/compare-session.sh"
for mode in command module; do
  dir="$work/$mode"
  mkdir "$dir"
  mkfifo "$dir"/{replies,input,output,old-input,old-output}
  flags=()
  if [[ $mode == module ]]; then flags+=(--module); fi
  ./dx run --allow-clock --write-dir "$dir" --allow-run "$PWD/dx" \
    --env PATH --env TMPDIR --env DX_COMPILER --env DX_CACHE_DIR \
    bench/build-session.dx "$PWD/dx" "$dir" "$DX_COMPILER" "$label" "$mode" "${1-7}" "${DX_BASELINE:+compare}" \
    <"$dir/replies" | relay >"$dir/replies"
done
cat "$work"/{command,module}/report
