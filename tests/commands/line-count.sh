#!/usr/bin/env bash
# Checks the WASI line counter and keeps its generated adapters current.
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx lines XXXXXX")
trap 'rm -rf -- "$work"' EXIT
work=$(cd "$work" && pwd -P)
cd "$repo/app/line-count"
generate() {
  "$repo/dx" deps --workspace "$repo" --wit --target command "${@:2}" >"$work/$1"
  cmp "$work/$1" "$1"
}
generate wit-type.dx --type-declarations
generate incoming.dx --import-declarations
generate adapter.dx --export-adapters main
guest=$work/line-count.wasm
"$repo/dx" build --workspace "$repo" --target command -o "$guest"

cd "$work"
mkdir -p data/sub
printf 'a\nb\nc' >data/short
: >data/empty
# This file spans several stream reads.
seq 100000 >data/sub/long
features=gc=y,tail-call=y,function-references=y
count() {
  local expected=$1 status=0
  shift
  wasmtime run -W "$features" "$@" >|output 2>|errors || status=$?
  [[ $status == "$expected" ]] || { cat errors >&2; exit 1; }
}
count 0 --dir data::. "$guest" short empty sub/long
cmp output <(printf '2 short\n0 empty\n100000 sub/long\n')
[[ ! -s errors ]]
count 0 --dir data::/data "$guest" /data/sub/long
cmp output <(printf '100000 /data/sub/long\n')
seq 70000 | count 0 "$guest"
cmp output <(printf '70000\n')

# A failure on one path does not hide the others, and a sibling prefix is not a grant.
count 1 --dir data::/data "$guest" /data/missing /data/short /data/sub /database/x
cmp output <(printf '2 /data/short\n')
cmp errors <(printf 'line-count: %s\n' '/data/missing: no such file' '/data/sub: is a directory' \
  '/database/x: outside the granted directories')

# The diagnostic is longer than the 4,096 bytes that WASI accepts in one flushed write.
long=$(printf 'sub/../%.0s' {1..600})short
count 1 --dir data::. "$guest" "$long"
[[ ! -s output ]]
cmp errors <(printf 'line-count: %s: name too long\n' "$long")
echo 'WASI line counter checks passed'
