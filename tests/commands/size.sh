#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-size.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
dx="$repo/dx"
# This module traps if instantiated and has both a long payload and a custom name.
printf '(module (func unreachable) (start 0) (@custom "xx" "%0200d"))' 0 |
  wasm-tools parse - -o 'test file.wasm'
"$dx" size 'test file.wasm' > table
"$dx" size - < 'test file.wasm' | cmp - table
"$dx" size < 'test file.wasm' | cmp - table
cp 'test file.wasm' ./-leading
"$dx" size -- -leading | cmp - table
grep -Fq $'\tcustom\t' table
grep -Fq $'\t203\t"xx"' table
# objdump starts custom data after the length-prefixed name, here three bytes.
wasm-tools objdump 'test file.wasm' | awk -F'|' 'NF > 2 {print ($1 ~ /custom/ ? 3 : 0), $2, $3}' |
  while read -r extra start dash end bytes unit; do
    printf '%d,%d,%d\n' "$((start-extra))" "$end" "$((bytes+extra))"
  done > reference
awk -F '\t' 'NR > 1 { print $4 "," $4+$5 "," $5 }' table | cmp - reference
awk -F '\t' 'NR == 1 {at=8; next} $3 != at {exit 1} {at=$4+$5} END {print at}' table > total
[[ $(cat total) == "$(wc -c < 'test file.wasm' | tr -d ' ')" ]] || false
"$dx" size --json 'test file.wasm' |
  "$dx" run "$repo/examples/json-csv.dx" --no-header header payload bytes > csv
awk -F '\t' 'NR > 1 {print $3 "," $4 "," $5}' table | cmp - csv
printf '\0asm\1\0\0\0' | "$dx" size --json > empty
[[ ! -s empty ]] || false
reject() {
  local status=0
  "$dx" size > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || false
  grep -Fq "$1" err
}
printf '\0asm\1\0\0\0\1\1\0\0\2\1\377' | reject 'invalid custom section name at byte 13'
printf '\0asm\1\0\0\0\1\1\0\1\1\0' | reject 'section out of order at byte 11'
printf '\0asm\1\0\0\0\1\2\0' | reject 'payload out of bounds at byte 10'
# Only the function import shifts the first definition's index.
wasm-tools parse - -o functions.wasm <<'WAT'
(module
  (import "host" "f" (func $f))
  (import "host" "g" (global i32))
  (func $first call $f)
  (func (param i32) (local i32) local.get 0 local.set 1))
WAT
"$dx" size --functions functions.wasm > bodies
printf 'index\ttype\toffset\tbytes\tname\n1\t0\t49\t4\t"first"\n2\t1\t54\t8\tnull\n' | cmp - bodies
"$dx" size --functions --json < functions.wasm > json
"$dx" size --json --functions functions.wasm | cmp - json
"$dx" run "$repo/examples/json-csv.dx" --no-header index type offset bytes name < json > rows
printf '1,0,49,4,first\n2,1,54,8,\n' | cmp - rows
"$dx" size --help > help
grep -Fq -- '--functions' help
grep -Fq -- '--json' help
