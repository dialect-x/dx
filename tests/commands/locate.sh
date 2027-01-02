#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-locate.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
dx="$repo/dx"
echo '{"version":3,"sources":["x.dx"],"mappings":"AAAA,A,AACA,C"}' > input
"$dx" locate --segments < input > out
printf '0\tx.dx:1:1\n0\tunmapped\n0\tx.dx:2:1\n1\tunmapped\n' | cmp - out
"$dx" locate 0x1 0 < input > out
printf 'unmapped\nx.dx:2:1\n' | cmp - out
"$dx" locate --json --segments < input | "$dx" run "$repo/examples/json-csv.dx" --no-header offset source line column > out
printf '0,x.dx,1,1\n0,,,\n0,x.dx,2,1\n1,,,\n' | cmp - out
"$dx" locate --json 0x2 0 2 < input > out
cat > expected-json <<'JSON'
{"offset":2,"source":null,"line":null,"column":null}
{"offset":0,"source":"x.dx","line":2,"column":1}
{"offset":2,"source":null,"line":null,"column":null}
JSON
cmp expected-json out
"$dx" locate --help > help
grep -Fq -- '--segments' help

reject() {
  local expected=$1 message=$2 status=0
  shift 2
  "$dx" locate "$@" > out 2> err || status=$?
  [[ $status == "$expected" && ! -s out ]] || exit 1
  printf 'locate: %s\n' "$message" | cmp - err
}
reject 2 'cannot combine --segments with offsets' --segments 0 < /dev/null
reject 2 'expected an offset, --segments or --source URL LINE' < /dev/null
reject 1 'unknown source index 1' --segments <<< '{"version":3,"sources":["x"],"mappings":"AAAA,CCAA"}'
reject 1 'unknown source index 1' --segments --json <<< '{"version":3,"sources":["x"],"mappings":"AAAA,CCAA"}'
reject 1 'invalid mappings at UTF-16 offset 5' --segments <<< '{"version":3,"sources":["x"],"mappings":"AAAA,?"}'

reject 2 'cannot combine --segments with --source' --source x --segments 1 < /dev/null
reject 2 'expected --source URL LINE' --source x < /dev/null
reject 2 'expected --source URL LINE' --source x 1 2 < /dev/null
for line in 0 0x1 2147483649; do
  reject 2 "invalid source line $line" --source x "$line" < /dev/null
done
reject 1 'unknown source index 1' --source x 1 <<< '{"version":3,"sources":["x"],"mappings":"AAAA,CCAA,A"}'
"$dx" locate --source x.dx 1 < input > out
[[ ! -s out ]] || exit 1
"$dx" locate --json --source x.dx 2 < input > out
sed -n '2p' expected-json | cmp - out
"$dx" locate --source x 2147483648 <<< '{"version":3,"sources":["x"],"mappings":"AA+/////DA"}' > out
printf '0\tx:2147483648:1\n' | cmp - out

cat > sample.dx <<'DX'
(export/fn divide [(x i32/T)] i32/T (i32// 42 x))
(fn main [] unit/T
  (do
    (divide 1)
    (divide 2)
    ()))
DX
"$dx" build sample.dx --source-map -o sample.wasm
"$dx" locate --segments < sample.wasm.map > segments
# A lookup sees only the final segment at each byte.
awk -F '\t' 'NR > 1 && $1 != last {print previous} {last=$1; previous=$0} END {print previous}' segments > final
cut -f2- final > expected
grep -Fxq 'sample.dx:4:5' expected
grep -Fxq 'sample.dx:5:5' expected
offsets=()
while IFS=$'\t' read -r offset location; do offsets+=("$offset"); done < final
"$dx" locate "${offsets[@]}" < sample.wasm.map > out
cmp expected out
"$dx" locate --source sample.dx 4 < sample.wasm.map > out
grep -F $'\tsample.dx:4:' final | cmp - out
