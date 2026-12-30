#!/usr/bin/env bash
# Checks both WASI line counters and keeps their generated adapters current.
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx lines XXXXXX")
trap 'rm -rf -- "$work"' EXIT
work=$(cd "$work" && pwd -P)

cd "$work"
mkdir -p data/sub other
printf '\000\377\n\r\nx' >other/binary
printf 'a\nb\nc' >data/short
: >data/empty
# This file spans several stream reads.
seq 100000 >data/sub/long
features=gc=y,tail-call=y,function-references=y
runner=(wasmtime run)
if command -v timeout >/dev/null; then runner=(timeout 30 wasmtime run); fi

count() {
  local expected=$1 status=0
  shift
  "${command[@]}" "$@" >|output 2>|errors || status=$?
  [[ $status == "$expected" ]] || { cat errors >&2; exit 1; }
  if [[ $status == 0 && -s errors ]]; then cat errors >&2; exit 1; fi
}

check_counter() {
  local app=$1 guest="$work/$1.wasm" long
  shift
  local -a command=("${runner[@]}" -W "$features" "$@")
  cd "$repo/support/app/$app"
  "$repo/dx" deps --workspace "$repo" --wit --target command --check-adapters main
  "$repo/dx" build --workspace "$repo" --target command -o "$guest"
  cd "$work"

  count 0 --dir data::. "$guest" short empty sub/long
  cmp output <(printf '2 short\n0 empty\n100000 sub/long\n')
  count 0 --dir data::/data "$guest" /data/sub/long
  cmp output <(printf '100000 /data/sub/long\n')
  count 0 --dir data::/data --dir other::/other "$guest" /other/binary /data/short /other/binary
  cmp output <(printf '2 /other/binary\n2 /data/short\n2 /other/binary\n')
  count 0 "$guest" <data/empty
  cmp output <(printf '0\n')
  count 0 "$guest" <other/binary
  cmp output <(printf '2\n')
  seq 70000 | count 0 "$guest"
  cmp output <(printf '70000\n')

  # A failure on one path does not hide the others, and a sibling prefix is not a grant.
  count 1 --dir data::/data "$guest" /data/missing /data/short /data/sub /database/x
  cmp output <(printf '2 /data/short\n')
  cmp errors <(printf 'line-count: %s\n' '/data/missing: no such file' '/data/sub: is a directory' \
    '/database/x: outside the granted directories')

  # The diagnostic exceeds the WASI 0.2 limit of 4,096 bytes in one flushed write.
  # Use a single oversized name because some hosts resolve repeated sub/../ segments.
  printf -v long '%04200d' 1
  count 1 --dir data::. "$guest" "$long"
  [[ ! -s output ]] || exit 1
  cmp errors <(printf 'line-count: %s: name too long\n' "$long")
  echo "$app checks passed"
}

check_counter line-count
check_counter line-count-p3 -S p3
