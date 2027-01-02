#!/usr/bin/env bash
# Checks wall time resolution without installed zone data.
set -euCo pipefail
unset CDPATH
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-calendar.XXXXXXXX")
work=$(cd "$work" && pwd)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR=$work/cache
mkdir "$work/bin"
printf '%s\n' '#!/bin/sh' 'echo node >> "${0%/*}/calls"' 'exit 45' > "$work/bin/node"
chmod +x "$work/bin/node"
export PATH="$work/bin:$PATH"
./dx build tests/fixtures/cli/zone.dx -o "$work/zone.wasm"
./dx run tests/calendar-zone.dx > "$work/central"
cd "$work"

run() {
  local command=$1 expected=$2 error=$3 status=0
  shift 3
  wasmtime run -W timeout=15s "$command.wasm" "$@" >| out 2>| err || status=$?
  if (( status != expected )); then
    echo "$command $* returned $status, expected $expected" >&2
    cat err >&2
    exit 1
  fi
  if [[ -n $error ]]; then printf '%s\n' "$error" | cmp - err
  else [[ ! -s err ]]; fi
}

instants=(2026-03-29T00:59:59Z 2026-03-29T01:00:00Z 2026-10-25T00:30:00Z 2026-10-25T01:30:00Z)
run zone 0 '' "${instants[@]}" < central
printf '%s\n' 2026-03-29T01:59:59+01:00 2026-03-29T03:00:00+02:00 \
  2026-10-25T02:30:00+02:00 2026-10-25T02:30:00+01:00 | cmp - out

# Each row gives the local time and the earlier, later and compatible UTC choices for Europe/Zurich in 2026.
walls=()
while read -r wall earlier later compatible; do
  walls+=("$wall")
  printf '%s\n' "$earlier" >> earlier
  printf '%s\n' "$later" >> later
  printf '%s\n' "$compatible" >> compatible
done <<'WALL'
2026-03-28T12:00:00 2026-03-28T11:00:00Z 2026-03-28T11:00:00Z 2026-03-28T11:00:00Z
2026-03-29T02:00:00 2026-03-29T00:00:00Z 2026-03-29T01:00:00Z 2026-03-29T01:00:00Z
2026-03-29T02:30:00.000000001 2026-03-29T00:30:00.000000001Z 2026-03-29T01:30:00.000000001Z 2026-03-29T01:30:00.000000001Z
2026-03-29T02:59:59.999999999 2026-03-29T00:59:59.999999999Z 2026-03-29T01:59:59.999999999Z 2026-03-29T01:59:59.999999999Z
2026-03-29T03:00:00 2026-03-29T01:00:00Z 2026-03-29T01:00:00Z 2026-03-29T01:00:00Z
2026-10-25T02:00:00 2026-10-25T00:00:00Z 2026-10-25T01:00:00Z 2026-10-25T00:00:00Z
2026-10-25T02:30:00.5 2026-10-25T00:30:00.5Z 2026-10-25T01:30:00.5Z 2026-10-25T00:30:00.5Z
2026-10-25T02:59:59.999999999 2026-10-25T00:59:59.999999999Z 2026-10-25T01:59:59.999999999Z 2026-10-25T00:59:59.999999999Z
2026-10-25T03:00:00 2026-10-25T02:00:00Z 2026-10-25T02:00:00Z 2026-10-25T02:00:00Z
WALL
for policy in earlier later compatible; do
  run zone 0 '' --resolve "$policy" "${walls[@]}" < central
  cmp "$policy" out
done
for index in 1 2 3 5 6 7; do
  if (( index < 4 )); then kind=skipped; else kind=repeated; fi
  run zone 1 "${walls[index]}: $kind local time" --resolve reject "${walls[0]}" "${walls[index]}" < central
  [[ ! -s out ]] || false
done
printf TZif | run zone 1 'invalid or unsupported TZif file' "${instants[@]}"
[[ ! -s out ]] || false
head -c 1048577 /dev/zero | run zone 1 'zone file exceeds 1 MiB' "${instants[@]}"
[[ ! -s out && ! -e bin/calls ]] || false
