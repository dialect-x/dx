#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"

reject() {
  local source=$1 message=$2 prefix=$3 status=0
  shift 3
  printf '%s' "$source" | "$@" > out 2> err || status=$?
  [[ $status == 1 ]]
  printf '%s' "$prefix" | cmp - out
  printf '%s\n' "$message" | cmp - err
}

check_rows() {
  "$@" --help > help
  grep -Fxq 'Usage: csv-json [OPTIONS]' help
  printf 'b,a\r\n' | "$@" > out
  [[ ! -s out ]]
  printf 'id,"a,b","two\nlines","a""b"\r\n0012,,"🙂\r\nz","x""y"\r\nnull,true,1e3,\\' |
    "$@" > out 2> err
  [[ ! -s err ]]
  printf '%s\n' '{"id":"0012","a,b":"","two\nlines":"🙂\r\nz","a\"b":"x\"y"}' \
    '{"id":"null","a,b":"true","two\nlines":"1e3","a\"b":"\\"}' | cmp - out

  reject '' 'record 1, field 1: expected a CSV header' '' "$@"
  reject $'\n' 'record 1, field 1: empty CSV header' '' "$@"
  reject 'id,' 'record 1, field 2: empty column name' '' "$@"
  reject 'a,"a"' 'record 1, field 2: duplicate column "a"' '' "$@"
  reject $'a,b\n"x\ny",z\n1\n2,3' 'record 3, field 2: expected 2 fields, got 1' \
    $'{"a":"x\\ny","b":"z"}\n' "$@"
  reject $'a\n1,2' 'record 2, field 2: expected 1 field, got 2' '' "$@"
  reject $'a\n\n' 'record 2, field 1: expected 1 field, got 0' '' "$@"
  reject $'a,b\n"x' 'record 2, field 1: invalid CSV at UTF-16 offset 6' '' "$@"
  reject $'a\nabc\xff' 'record 2, field 1: invalid UTF-8 at byte 5' '' "$@"
}

script="$repo/app/csv-json.dx"
check_rows "$repo/dx" run "$script"
"$repo/dx" build "$script" -o filter.wasm
check_rows wasmtime run filter.wasm

# Leave the input open until the first complete row has arrived.
(
  coproc FILTER { exec wasmtime run filter.wasm; }
  pid=$FILTER_PID
  trap 'kill "$pid" 2>/dev/null || true' EXIT
  printf 'x\n42\n' >&"${FILTER[1]}"
  read -r -t 10 row <&"${FILTER[0]}"
  [[ $row == '{"x":"42"}' ]]
  input=${FILTER[1]}
  exec {input}>&-
  wait "$pid"
  trap - EXIT
)

if [[ ${1-} == --native ]]; then
  "$repo/dx" build "$script" --format native -o filter
  check_rows env -i PATH=/nonexistent ./filter
fi
