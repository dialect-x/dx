#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-csv-json.XXXXXXXX")
source "$repo/tests/stdio-session.sh"
cd "$work"

reject() {
  local source=$1 message=$2 prefix=$3 status=0
  shift 3
  printf '%s' "$source" | "$@" > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf '%s' "$prefix" | cmp - out
  printf '%s\n' "$message" | cmp - err
}

check_rows() {
  "$@" --help > help
  grep -Fxq 'Usage: csv-json [OPTIONS] [name...]' help
  "$@" id id --help | cmp - help
  "$@" id name </dev/null > out
  [[ ! -s out ]] || exit 1
  printf '0012,"Ada, Jr."\n3,\n' | "$@" id name > out
  printf '%s\n' '{"id":"0012","name":"Ada, Jr."}' '{"id":"3","name":""}' | cmp - out
  printf 'value\n' | "$@" -- --help > out
  printf '%s\n' '{"--help":"value"}' | cmp - out
  reject '1' 'record 1, field 2: expected 2 fields, got 1' '' "$@" id name
  local status=0
  printf '"unfinished' | "$@" id id > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  printf '%s\n' 'csv-json: name 2: duplicate column "id"' "Try 'csv-json --help' for usage." | cmp - err
  status=0
  "$@" '' </dev/null > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  grep -Fxq 'csv-json: name 1: empty column name' err
  printf 'b,a\r\n' | "$@" > out
  [[ ! -s out ]] || exit 1
  printf 'id,"a,b","two\nlines","a""b"\r\n0012,,"🙂\r\nz","x""y"\r\nnull,true,1e3,\\' |
    "$@" > out 2> err
  [[ ! -s err ]] || exit 1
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

script="$repo/examples/csv-json.dx"
check_rows "$repo/dx" run "$script"
"$repo/dx" build "$script" -o filter.wasm
check_rows wasmtime run filter.wasm

mkdir batches
printf 'id,name\r\n0012,"Lee, Jo"' > batches/first
printf 'name,id\n"Mi\nra",3\r' > batches/last
printf 'id,name\n4,valid\n5\n' > batches/broken
printf '01,"a,b"' > batches/one
printf '02,c' > batches/two
check_file_rows() {
  local status=0
  printf 'name,id\nJo,2' | "$@" -i first --input - -i last > out
  printf '%s\n' '{"id":"0012","name":"Lee, Jo"}' '{"name":"Jo","id":"2"}' '{"name":"Mi\nra","id":"3"}' | cmp - out
  "$@" --limit 0 -i missing </dev/null > out
  [[ ! -s out ]] || false
  "$@" --limit 2 -i first -i broken -i missing </dev/null > out
  printf '%s\n' '{"id":"0012","name":"Lee, Jo"}' '{"id":"4","name":"valid"}' | cmp - out
  "$@" --limit 1 -i one -i two id name </dev/null > out
  printf '%s\n' '{"id":"01","name":"a,b"}' | cmp - out
  "$@" --limit -1 -i first </dev/null > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || false
  grep -Fq "invalid --limit '-1'" err
  status=0
  "$@" -i one -i two id name </dev/null > out
  printf '%s\n' '{"id":"01","name":"a,b"}' '{"id":"02","name":"c"}' | cmp - out
  "$@" -i first -i broken -i missing </dev/null > out 2> err || status=$?
  [[ $status == 1 ]] || false
  printf '%s\n' '{"id":"0012","name":"Lee, Jo"}' '{"id":"4","name":"valid"}' | cmp - out
  printf 'broken: record 3, field 2: expected 2 fields, got 1\n' | cmp - err
  status=0
  "$@" -i first -i - -i - </dev/null > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || false
  grep -Fxq 'csv-json: only one input can be stdin' err
}
check_file_rows wasmtime run --dir batches::. filter.wasm

check_saved_rows() {
  local status=0
  "$@" --output rows -i first -i last </dev/null > out
  [[ ! -s out && ! -e batches/rows.dx-stage ]] || false
  printf '%s\n' '{"id":"0012","name":"Lee, Jo"}' '{"name":"Mi\nra","id":"3"}' | cmp - batches/rows
  "$@" -o rows -i first -i broken </dev/null > out 2> err || status=$?
  [[ $status == 1 && ! -s out && ! -e batches/rows.dx-stage ]] || false
  printf 'broken: record 3, field 2: expected 2 fields, got 1\n' | cmp - err
  printf '%s\n' '{"id":"0012","name":"Lee, Jo"}' '{"name":"Mi\nra","id":"3"}' | cmp - batches/rows
}
check_saved_rows wasmtime run --dir batches::. filter.wasm

# Publish the last requested row before stdin closes.
start_timed_session 15 wasmtime run --dir batches::. filter.wasm -o rows --limit 1
printf 'name,id\nAda,2\n' >&3
cat <&4 > preview-output
[[ ! -s preview-output && ! -e batches/rows.dx-stage ]] || false
printf '%s\n' '{"name":"Ada","id":"2"}' | cmp - batches/rows
stop_session

# All fields are strings so projecting them back in the same order is lossless.
"$repo/dx" build "$repo/examples/json-csv.dx" -o projection.wasm
printf '%s\n' '0012,"a,b","two' 'lines"' '3,"a""b",' > records
wasmtime run filter.wasm id name note < records |
  wasmtime run projection.wasm --no-header id name note | cmp - records

# Leave the input open until the first complete row has arrived.
start_session wasmtime run filter.wasm
printf 'x\n42\n' >&3
expect_line '{"x":"42"}'
stop_session

# A header consumes no allowance and the last data row can contain a quoted newline.
start_timed_session 15 wasmtime run filter.wasm --limit 1
printf 'id,value\n1,"a\nb"\n' >&3
expect_line '{"id":"1","value":"a\nb"}'
cat <&4 > end-of-preview
[[ ! -s end-of-preview ]] || false
stop_session

if [[ ${1-} == --native ]]; then
  "$repo/dx" build "$script" --format native -o filter
  check_rows env -i PATH=/nonexistent ./filter
  "$repo/dx" build --read-dir batches "$script" --format native -o read-batches
  check_file_rows env -i PATH=/nonexistent ./read-batches
  "$repo/dx" build --write-dir batches "$script" --format native -o save-batches
  check_saved_rows env -i PATH=/nonexistent ./save-batches
fi
