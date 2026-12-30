#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d)
source "$repo/tests/stdio-session.sh"
cd "$work"
"$repo/dx" run "$repo/support/app/quote-args.dx" '' 'a"b' $'one\ntwo' '🙂' > quoted
printf '%s\n' '""' '"a\"b"' '"one\ntwo"' '"🙂"' | cmp - quoted

printf '%s\n' ',"a,b","a""b","🙂' 'end",' > expected-csv
"$repo/dx" run "$repo/support/app/csv-row.dx" '' 'a,b' 'a"b' $'🙂\nend' '' > out
cmp expected-csv out
# Split a multibyte scalar inside a quoted field at the 4096-byte read boundary.
printf '%4092s,"🙂\r\n""ok"""\r\nx,\nmissing' '' > csv-input
printf '%s\n' '["🙂\r\n\"ok\""]' '[""]' '[null]' > expected-column
check_csv_columns() {
  local status=0
  "$@" -h > out
  "$@" --help | cmp - out
  grep -Fxq 'Usage: csv-columns [OPTIONS]' out
  grep -Fq 'Diagnostic record and field numbers start at one.' out
  grep -Fq -- '-c, --column <INDEX> (repeatable)' out
  grep -Fq -- '-n, --name <NAME> (repeatable)' out
  grep -Fq 'range: 0..2147483647' out
  "$@" > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  printf "%s\n" 'csv-columns: expected --column or --name' "Try 'csv-columns --help' for usage." | cmp - err
  status=0
  "$@" -c0 -nitem </dev/null > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  printf "%s\n" 'csv-columns: cannot combine --column and --name' "Try 'csv-columns --help' for usage." | cmp - err
  status=0
  "$@" -nitem </dev/null > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  printf 'csv-columns: expected a CSV header\n' | cmp - err
  printf 'id,"item,name",x,x\r\n42,"a,b"\r\n8\n9,\n' | "$@" -nitem,name --name=id -n 'item,name' > out
  printf '%s\n' '["a,b","42","a,b"]' '[null,"8",null]' '["","9",""]' | cmp - out
  printf 'id,"two\nlines"\n' | "$@" -n $'two\nlines' > out
  [[ ! -s out ]] || exit 1
  status=0
  printf 'id,item\n1,x\n' | "$@" -nItem > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  printf '%s\n' 'csv-columns: missing column "Item"' | cmp - err
  status=0
  printf 'id,"id"\n1,x\n' | "$@" -nid > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  printf '%s\n' 'csv-columns: ambiguous column "id"' | cmp - err
  status=0
  printf 'id\n42\n"x' | "$@" -nid > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf '["42"]\n' | cmp - out
  printf 'record 3, field 1: invalid CSV at UTF-16 offset 8\n' | cmp - err
  status=0
  "$@" -c0 --column=bad -c2 > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  grep -Fxq "csv-columns: invalid --column 'bad', expected an integer in 0..2147483647" err
  status=0
  "$@" -c1 </dev/null > out
  [[ ! -s out ]] || exit 1
  "$@" -c1 < csv-input > out
  cmp expected-column out
  printf 'a,"b,c",d\nx,,y\n' | "$@" -c2 --column=1 -c 2 -c5 > out
  printf '%s\n' '["d","b,c","d",null]' '["y","","y",null]' | cmp - out
  printf 'ok\n"x' | "$@" -c0 > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf '["ok"]\n' | cmp - out
  printf 'record 2, field 1: invalid CSV at UTF-16 offset 5\n' | cmp - err
  status=0
  printf 'head,score\r\n"🙂\r\nentry",12\r\nbad,"oops"x\r\nnext,5' | "$@" -c1 > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf '["score"]\n["12"]\n' | cmp - out
  printf 'record 3, field 2: invalid CSV at UTF-16 offset 38\n' | cmp - err
  status=0
  printf 'x,\xf0\x9f' | "$@" -c1 > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  printf 'record 1, field 2: invalid UTF-8 at byte 2\n' | cmp - err
  status=0
  printf 'ok\npartial\xff' | "$@" -c0 > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf '["ok"]\n' | cmp - out
  printf 'record 2, field 1: invalid UTF-8 at byte 10\n' | cmp - err
  # Split the header CRLF and the malformed scalar at consecutive 4096-byte boundaries.
  printf 'head,%4090s\r\n"🙂\r\n",,%4084s\xf0\x9fx\n' '' '' > damaged-csv
  status=0
  "$@" -c0 < damaged-csv > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf '["head"]\n' | cmp - out
  printf 'record 2, field 3: invalid UTF-8 at byte 8191\n' | cmp - err
}
csv_script="$repo/support/app/csv-columns.dx"
check_csv_columns "$repo/dx" run "$csv_script"
"$repo/dx" build "$csv_script" -o csv-columns.wasm
check_csv_columns wasmtime run -W gc=y,function-references=y,tail-call=y csv-columns.wasm

mkdir csv-files
printf 'id,name\n1,Ada' > csv-files/day1
printf 'name,id\n"B,C",02' > csv-files/day2
printf 'id,name,id\n2,Jean,3' > csv-files/duplicate
printf 'id,name\n3,"unfinished' > csv-files/bad
check_named_files() {
  local status=0
  "$@" -i day1 -i day2 -nid -nname </dev/null > out
  printf '%s\n' '["1","Ada"]' '["02","B,C"]' | cmp - out
  "$@" --limit 1 -i day1 -i duplicate -nid </dev/null > out
  printf '["1"]\n' | cmp - out
  "$@" --limit 1 -i day1 -c0 </dev/null > out
  printf '["id"]\n' | cmp - out
  "$@" -i day1 -i day2 -c0 </dev/null > out
  printf '%s\n' '["id"]' '["1"]' '["name"]' '["B,C"]' | cmp - out
  "$@" -i day1 -i duplicate -i day2 -nid </dev/null > out 2> err || status=$?
  [[ $status == 1 ]]
  printf '["1"]\n' | cmp - out
  printf 'duplicate: csv-columns: ambiguous column "id"\n' | cmp - err
  status=0
  "$@" -i day1 -i bad -i day2 -nid </dev/null > out 2> err || status=$?
  [[ $status == 1 ]]
  printf '["1"]\n' | cmp - out
  printf 'bad: record 2, field 2: invalid CSV at UTF-16 offset 21\n' | cmp - err
}
check_saved_columns() {
  local status=0
  "$@" -o rows -i day1 -i day2 -nid -nname </dev/null > out
  [[ ! -s out && ! -e csv-files/rows.dx-stage ]]
  printf '%s\n' '["1","Ada"]' '["02","B,C"]' | cmp - csv-files/rows
  "$@" -o rows -i day1 -i duplicate -nid </dev/null > out 2> err || status=$?
  [[ $status == 1 && ! -s out && ! -e csv-files/rows.dx-stage ]]
  printf 'duplicate: csv-columns: ambiguous column "id"\n' | cmp - err
  printf '%s\n' '["1","Ada"]' '["02","B,C"]' | cmp - csv-files/rows
}
check_named_files wasmtime run --dir csv-files::. csv-columns.wasm
check_saved_columns wasmtime run --dir csv-files::. csv-columns.wasm
if [[ ${1-} == --native ]]; then
  check_named_files "$repo/dx" run --read-dir csv-files "$csv_script"
  check_saved_columns "$repo/dx" run --write-dir csv-files "$csv_script"
fi

check_format_modes() {
  local status=0
  "$@" --help > help
  "$@" --write --check --help | cmp - help
  "$@" --check --write --progress missing > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  printf "%s\n" 'format-json: --check and --write cannot be combined' "Try 'format-json --help' for usage." | cmp - err
}
format_script="$repo/support/app/format-json.dx"
check_format_modes "$repo/dx" run "$format_script"
"$repo/dx" build "$format_script" -o format-json.wasm
check_format_modes wasmtime run format-json.wasm

cat > rpc-input <<'RPC'
{"jsonrpc":"2.0","method":"echo"}
[{"jsonrpc":"2.0","method":"echo","id":9007199254740993,"params":{"word":"🙂"}},{"jsonrpc":"2.0","method":"missing"}]
{"jsonrpc":"2.0","method":"missing","id":null}
{
{"jsonrpc":"2.0","method":"echo","id":"ok","params":[]}
RPC
cat > rpc-expected <<'RPC'
[{"jsonrpc":"2.0","id":9007199254740993,"result":{"word":"🙂"}}]
{"jsonrpc":"2.0","id":null,"error":{"code":-32601,"message":"Method not found"}}
{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}
{"jsonrpc":"2.0","id":"ok","result":[]}
RPC
"$repo/dx" run "$repo/support/app/jsonrpc.dx" < rpc-input > out
cmp rpc-expected out
"$repo/dx" build "$repo/support/app/jsonrpc.dx" -o rpc.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y rpc.wasm < rpc-input > out
cmp rpc-expected out

check_json_field() {
  local status=0
  "$@" -h > out
  "$@" --help | cmp - out
  grep -Fq 'Object key to select.' out
  grep -Fq -- '--default <JSON>' out
  "$@" --default '[' --pointer '~' --help | cmp - out
  printf '{"-h":42}\n' | "$@" -- -h > out
  printf '42\n' | cmp - out
  "$@" </dev/null > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  grep -Fq 'key' err
  "$@" k </dev/null > out
  [[ ! -s out ]] || exit 1
  # Split the first four-byte scalar between reads and leave the final record unterminated.
  printf '%4088s{"k":"🙂"}\r\n{"k":42}' '' > json-input
  "$@" k < json-input > out
  printf '"🙂"\n42\n' | cmp - out
  status=0
  printf '%s\r\n%s\n%s\n%s' '{"k":null}' '{}' '{"k":1,"\u006b":2}' '{"k": [true, 9007199254740993]}' |
    "$@" k > out
  printf 'null\n1\n[true,9007199254740993]\n' | cmp - out
  printf '{"k":false}\n{"🙂🍋":}\n{"k":true}' | "$@" k > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf 'false\n' | cmp - out
  printf 'line 2, column 7: invalid JSON\n' | cmp - err
  printf '%s\n' '{"/a":1,"a":2}' | "$@" /a > out
  printf '1\n' | cmp - out
  printf '%s\n' '{"a/b":[{"~":null}]}' '{"a/b":[]}' '{"a/b":0}' '{}' '{"a/b":[{"~":9007199254740993}]}' |
    "$@" --pointer /a~1b/0/~0 > out
  printf 'null\n9007199254740993\n' | cmp - out
  printf '[]\r\nfalse\nnull' | "$@" --pointer '' > out
  printf '[]\nfalse\nnull\n' | cmp - out
  status=0
  "$@" --pointer '/🍋/~2' </dev/null > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  printf "%s\n" 'json-field: invalid JSON Pointer at UTF-16 offset 4' "Try 'json-field --help' for usage." | cmp - err
  status=0
  printf 'not JSON\n' | "$@" --default '["🙂",]' k > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  printf "%s\n" 'json-field: invalid --default JSON at UTF-16 offset 6' "Try 'json-field --help' for usage." | cmp - err
  printf '%s\n' '{}' '{"k":null}' '{"k":false}' '{"k":0}' '{"k":""}' |
    "$@" --default $'{\n "id": 9007199254740993\n}' k > out
  printf '%s\n' '{"id":9007199254740993}' null false 0 '""' | cmp - out
  printf '%s\n' '{"a":[null]}' '{"a":[]}' '{"a":true}' '{}' |
    "$@" --pointer /a/0 --default='"missing"' > out
  printf '%s\n' null '"missing"' '"missing"' '"missing"' | cmp - out
  status=0
  printf '{}\n{\n' | "$@" --default null k > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf 'null\n' | cmp - out
  printf 'line 2, column 2: invalid JSON\n' | cmp - err
  local fallback
  for fallback in '' --default=null; do
    status=0
    printf '%s\n' '{"a":{"k":1}}' '{"a":{"k":2,"\u006b":3}}' '{"a":{"k":4}}' |
      "$@" --pointer /a/k ${fallback:+"$fallback"} > out 2> err || status=$?
    [[ $status == 1 ]] || exit 1
    printf '1\n' | cmp - out
    printf 'line 2: duplicate field at token 2\n' | cmp - err
    status=0
    printf '%s\n' '{"00":"ok"}' '[false]' | "$@" --pointer /00 ${fallback:+"$fallback"} > out 2> err || status=$?
    [[ $status == 1 ]] || exit 1
    printf '"ok"\n' | cmp - out
    printf 'line 2: invalid array index at token 1\n' | cmp - err
  done
}
json_script="$repo/support/app/json-field.dx"
check_json_field "$repo/dx" run "$json_script"
"$repo/dx" build "$json_script" -o json-field.wasm
check_json_field wasmtime run -W gc=y,function-references=y,tail-call=y json-field.wasm

check_csv_pointers() {
  local status=0
  "$@" --help > out
  "$@" --pointer 'bad' --help | cmp - out
  printf '%s\n' '{"k":[{"a/b":"x,y"}],"~,":null}' '{"k":[]}' '{"k":false}' |
    "$@" --pointer --missing NA /k/0/a~1b '/~0,' /k/0/a~1b > out
  printf '%s\n' '/k/0/a~1b,"/~0,",/k/0/a~1b' '"x,y",,"x,y"' NA,NA,NA NA,NA,NA | cmp - out
  printf '%s\n' 'false' 'null' '9007199254740993' | "$@" --pointer --missing NA '' > out
  printf '%s\n' '""' false '""' 9007199254740993 | cmp - out
  printf '%s\n' '{"/a":1,"a":2}' | "$@" /a > out
  printf '/a\n1\n' | cmp - out
  printf 'bad input\n' | "$@" --pointer /ok '/🍋/~2' > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  printf "%s\n" 'json-csv: invalid JSON Pointer in column 2 at UTF-16 offset 4' "Try 'json-csv --help' for usage." | cmp - err
  status=0
  printf '%s\n' '{"a":[2]}' '{"a":[]}' | "$@" --pointer /a/0 > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf '/a/0\n2\n' | cmp - out
  printf '%s\n' 'line 2, $: validation failed: "column 1 (/a/0): missing array element at token 2"' | cmp - err
  status=0
  printf '%s\n' '{"a":[2]}' '{"a":1,"\u0061":2}' | "$@" --pointer --missing NA /z /a/0 > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf '/z,/a/0\nNA,2\n' | cmp - out
  printf '%s\n' 'line 2, $: validation failed: "column 2 (/a/0): duplicate field at token 1"' | cmp - err
  status=0
  printf '%s\n' '{"01":true}' '[]' | "$@" --pointer --missing NA /01 > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf '/01\ntrue\n' | cmp - out
  printf '%s\n' 'line 2, $: validation failed: "column 1 (/01): invalid array index at token 1"' | cmp - err
  status=0
  printf '%s\n' '{"x":{}}' | "$@" --pointer --missing NA /x > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf '/x\n' | cmp - out
  printf '%s\n' 'line 1, $: validation failed: "column 1 (/x): expected a scalar or null"' | cmp - err
}

check_csv_array() {
  local status=0
  printf '%s\n' '[' '{"x":{"k":"a,b"},"id":9007199254740993},' '{"id":-0.00e2}' ']' |
    "$@" --array --pointer --missing NA /x/k /id > out
  printf '%s\n' '/x/k,/id' '"a,b",9007199254740993' 'NA,-0.00e2' | cmp - out
  printf '[]\n' | "$@" --array --no-header x | cmp - /dev/null
  printf '[{"x":1},{}]' | "$@" --array x > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf 'x\n1\n' | cmp - out
  printf '%s\n' 'array index 1, $["x"]: missing field' | cmp - err
  status=0
  printf '[{"x":1},]' | "$@" --array x > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf 'x\n1\n' | cmp - out
  printf 'invalid JSON at UTF-16 offset 9\n' | cmp - err
  status=0
  printf '{"x":1}\n' | "$@" --array --no-header x > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  printf 'expected a JSON array at UTF-16 offset 0\n' | cmp - err
}

check_json_csv() {
  check_csv_pointers "$@"
  check_csv_array "$@"
  local status=0
  "$@" --help > out
  grep -Fq 'Scalar field, in output order.' out
  grep -Fq -- '--pointer' out
  grep -Fq -- '--missing <TEXT>' out
  "$@" --no-header x </dev/null > out
  [[ ! -s out ]] || exit 1
  printf '%s\n' '{}' '{"a":[null]}' | "$@" --pointer --no-header --missing NA /a/0 > out
  printf '%s\n' NA '""' | cmp - out
  "$@" </dev/null > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  grep -Fxq 'json-csv: missing argument <key>' err
  "$@" x </dev/null > out
  printf 'x\n' | cmp - out
  # Split an emoji after its first byte in a 4096-byte read.
  printf '%4089s%s\r\n%s' '' '{"x":"🙂,\"","y":9007199254740993}' '{"x":null,"y":1e+08}' |
    "$@" y x y > out
  printf '%s\n' 'y,x,y' '9007199254740993,"🙂,""",9007199254740993' '1e+08,,1e+08' | cmp - out
  printf '%s\n' '{"a,b":"start\nend"}' | "$@" 'a,b' > out
  printf '%s\n' '"a,b"' '"start' 'end"' | cmp - out
  status=0
  printf '%s\n' '{"x":null}' '{}' '{"x":true}' | "$@" x > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf '%s\n' x '""' | cmp - out
  printf '%s\n' 'line 2, $["x"]: missing field' | cmp - err
  printf '%s\n' '{"y":null}' '{"x":"","y":false}' | "$@" --missing $'a,"b"\nc' x y x > out
  printf '%s\n' 'x,y,x' '"a,""b""' 'c",,"a,""b""' 'c"' ',false,' | cmp - out
  printf '{}\n' | "$@" --missing= x > out
  printf 'x\n""\n' | cmp - out
  status=0
  printf '%s\n' '{}' '{"x":{}}' | "$@" x --missing absent > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf 'x\nabsent\n' | cmp - out
  printf '%s\n' 'line 2, $["x"]: validation failed: "expected a scalar or null"' | cmp - err
  status=0
  printf '%s\n' '{"x":[]}' | "$@" x > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf 'x\n' | cmp - out
  printf '%s\n' 'line 1, $["x"]: validation failed: "expected a scalar or null"' | cmp - err
  status=0
  printf '%s\n' '{"🙂":}' | "$@" x > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf 'line 1, column 6: invalid JSON\n' | cmp - err
  status=0
  printf '{"x":false}\n\377' | "$@" x > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf 'x\nfalse\n' | cmp - out
  printf 'line 2: invalid UTF-8 at byte 12\n' | cmp - err
}
projection="$repo/support/app/json-csv.dx"
check_json_csv "$repo/dx" run "$projection"
"$repo/dx" build "$projection" -o json-csv.wasm
check_json_csv wasmtime run -W gc=y,function-references=y,tail-call=y json-csv.wasm

# Require output before EOF so buffering the entire input fails this test.
start_session wasmtime run -W gc=y,function-references=y,tail-call=y json-csv.wasm x
expect_line x
printf '%s\n' '{"x":42}' >&3
expect_line 42
stop_session

# Send the next element only after receiving the row terminated by the comma.
start_session wasmtime run -W gc=y,function-references=y,tail-call=y json-csv.wasm --array --no-header x
printf '%s' '[{"x":17},' >&3
expect_line 17
printf '%s' '{"x":23}]' >&3
expect_line 23
stop_session

# A preview must finish while the writer still holds the rest of the array open.
start_timed_session 15 wasmtime run json-csv.wasm --array --limit 1 --no-header x
printf '%s' '[{"x":17},' >&3
expect_line 17
cat <&4 > end-of-preview
[[ ! -s end-of-preview ]]
stop_session

check_json_patch() {
  local status=0
  "$@" --help > out
  grep -Fq 'Usage: json-patch [OPTIONS] <patch>' out
  printf '{"id":9007199254740993,"tags":["a","b"]}' |
    "$@" '[{"op":"test","path":"/id","value":9007199254740993.0},{"op":"move","from":"/tags/0","path":"/tags/1"}]' > out
  printf '%s\n' '{"id":9007199254740993,"tags":["b","a"]}' | cmp - out
  printf '[{"v":true},{"v":false}]' |
    "$@" --array '[{"op":"copy","from":"/v","path":"/done"},{"op":"remove","path":"/v"}]' > out
  printf '%s\n' '{"done":true}' '{"done":false}' | cmp - out
  printf 'null' | "$@" '[{"op":"remove","path":""}]' | cmp - /dev/null
  printf '{"id":9007199254740993}' |
    "$@" '[{"op":"add","path":"/x","value":1},{"op":"test","path":"/id","value":9007199254740992}]' > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  grep -Fq 'operation 1: test failed' err
  status=0
  printf '%s\n' '{"a":1}' '{"b":2}' '{"a":3}' |
    "$@" --lines '[{"op":"remove","path":"/a"}]' > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf '{}\n' | cmp - out
  grep -Fq 'line 2, $: validation failed: "operation 0: path: missing field at token 1"' err
  status=0
  printf 'false' | "$@" --max-depth 0 '[{"op":"replace","path":"","value":[]}]' > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  grep -Fq 'operation 0: JSON nesting limit exceeded' err
  status=0
  "$@" '[{"op":"remove","path":"bad"}]' < /dev/null > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  grep -Fq 'invalid patch: $[0]["path"]' err
  status=0
  "$@" --array --lines '[]' < /dev/null > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  grep -Fq 'choose either --array or --lines' err
}
patch_script="$repo/support/app/json-patch.dx"
check_json_patch "$repo/dx" run "$patch_script"
"$repo/dx" build "$patch_script" -o json-patch.wasm
check_json_patch wasmtime run -W gc=y,function-references=y,tail-call=y json-patch.wasm

# Each file has its own decoder, record numbers and end of input.
mkdir json-inputs
printf '%s' '{"x":9007199254740993}' > json-inputs/first
printf '%s\r' '{"x":"red,🙂"}' > 'json-inputs/other file'
printf '{"x":4}\n\377' > json-inputs/broken
printf '%s' '[{"x":7}]' > json-inputs/array
printf '%s' '[{"x":8},{}]' > json-inputs/bad-array
check_file_projection() {
  local status=0
  printf '%s' '{"x":1.000}' | "$@" -i first --input - --input 'other file' x > out
  printf '%s\n' x 9007199254740993 1.000 '"red,🙂"' | cmp - out
  "$@" --limit 0 -i missing x </dev/null > out
  printf 'x\n' | cmp - out
  "$@" --limit 2 -i first -i broken -i missing x </dev/null > out
  printf 'x\n9007199254740993\n4\n' | cmp - out
  "$@" --array --limit 2 -i array -i bad-array -i missing x </dev/null > out
  printf 'x\n7\n8\n' | cmp - out
  "$@" --array -i array -i array x </dev/null > out
  printf 'x\n7\n7\n' | cmp - out
  "$@" --array -i array -i bad-array -i missing x </dev/null > out 2> err || status=$?
  [[ $status == 1 ]]
  printf 'x\n7\n8\n' | cmp - out
  printf '%s\n' 'bad-array: array index 1, $["x"]: missing field' | cmp - err
  status=0
  "$@" -i first -i broken -i missing x </dev/null > out 2> err || status=$?
  [[ $status == 1 ]]
  printf 'x\n9007199254740993\n4\n' | cmp - out
  printf 'broken: line 2: invalid UTF-8 at byte 8\n' | cmp - err
  status=0
  "$@" -i first -i - -i - x </dev/null > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]]
  grep -Fxq 'json-csv: only one input can be stdin' err
}
check_file_patch() {
  local status=0
  printf '%s' '{"x":5}' | "$@" -i first -i - '[{"op":"move","from":"/x","path":"/y"}]' > out
  printf '%s\n' '{"y":9007199254740993}' '{"y":5}' | cmp - out
  "$@" --limit 1 -i first -i missing '[]' </dev/null > out
  printf '%s\n' '{"x":9007199254740993}' | cmp - out
  printf '1\nmalformed\n' | "$@" --limit 1 --lines '[{"op":"remove","path":""}]' > out
  [[ ! -s out ]]
  "$@" --lines -i first -i broken '[]' </dev/null > out 2> err || status=$?
  [[ $status == 1 ]]
  printf '%s\n' '{"x":9007199254740993}' '{"x":4}' | cmp - out
  printf 'broken: line 2: invalid UTF-8 at byte 8\n' | cmp - err
}
# Only the final rename may make new rows visible to readers of the report.
check_saved_projection() {
  local status=0 source report='json-inputs/δ report.csv'
  printf 'previous\n' > "$report"
  ln "$report" old-report
  "$@" -o 'δ report.csv' -i first -i broken x </dev/null > out 2> err || status=$?
  [[ $status == 1 && ! -s out && ! -e $report.dx-stage && $report -ef old-report ]]
  printf 'broken: line 2: invalid UTF-8 at byte 8\n' | cmp - err
  printf 'previous\n' | cmp - "$report"
  printf '%s' '{"x":1.000}' | "$@" --output 'δ report.csv' -i first -i - -i 'other file' x > out 2> err
  [[ ! -s out && ! -s err && ! -e $report.dx-stage && ! $report -ef old-report ]]
  printf '%s\n' x 9007199254740993 1.000 '"red,🙂"' | cmp - "$report"
  printf 'previous\n' | cmp - old-report
  unlink old-report
  cp "$report" good-report

  printf 'occupied' > "$report.dx-stage"
  status=0
  "$@" -o 'δ report.csv' -i missing x </dev/null > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]]
  grep -Fq 'δ report.csv: cannot create stage' err
  printf 'occupied' | cmp - "$report.dx-stage"
  cmp good-report "$report"
  unlink "$report.dx-stage"

  # A path through a symlink must never start reading back the current stage.
  ln -s 'δ report.csv.dx-stage' json-inputs/alias
  for source in './δ report.csv.dx-stage' alias; do
    status=0
    "$@" -o 'δ report.csv' -i first -i "$source" x </dev/null > out 2> err || status=$?
    [[ $status == 1 && ! -s out && ! -e $report.dx-stage ]]
    printf '%s: input is the output staging file\n' "$source" | cmp - err
    cmp good-report "$report"
  done
  "$@" -o 'δ report.csv' --limit 1 -i first -i alias x </dev/null > out
  printf 'x\n9007199254740993\n' | cmp - "$report"
  unlink json-inputs/alias
  "$@" -o 'δ report.csv' --limit 0 -i missing x </dev/null > out
  printf 'x\n' | cmp - "$report"
  "$@" -o - --limit 0 -i missing x </dev/null | cmp - "$report"
  status=0
  "$@" --output= x </dev/null > out 2> err || status=$?
  [[ $status == 2 && ! -s out && ! -e json-inputs/.dx-stage ]]
  grep -Fxq 'json-csv: expected a path for --output' err

  status=0
  "$@" -o folder -i first x </dev/null > out 2> err || status=$?
  [[ $status == 1 && ! -s out && -d json-inputs/folder && ! -e json-inputs/folder.dx-stage ]]
  grep -Fq 'folder: cannot rename stage' err
}

check_saved_patch() {
  local status=0
  cp json-inputs/first json-inputs/edit
  "$@" --output edit -i edit -i missing '[]' </dev/null > out 2> err || status=$?
  [[ $status == 1 && ! -s out && ! -e json-inputs/edit.dx-stage ]]
  grep -Eq '^missing: input error [0-9]+$' err
  cmp json-inputs/first json-inputs/edit
  "$@" -o edit -i edit '[{"op":"move","from":"/x","path":"/y"}]' </dev/null > out
  [[ ! -s out && ! -e json-inputs/edit.dx-stage ]]
  printf '%s\n' '{"y":9007199254740993}' | cmp - json-inputs/edit
  ln -s edit json-inputs/link
  "$@" -o link --lines -i first '[{"op":"remove","path":""}]' </dev/null > out
  [[ ! -s out && ! -L json-inputs/link && -f json-inputs/link && ! -s json-inputs/link ]]
  printf '%s\n' '{"y":9007199254740993}' | cmp - json-inputs/edit
  unlink json-inputs/link
}
mkdir json-inputs/folder
grant=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y --dir json-inputs::.)
check_saved_projection "${grant[@]}" json-csv.wasm
check_saved_patch "${grant[@]}" json-patch.wasm
check_file_projection "${grant[@]}" json-csv.wasm
check_file_patch "${grant[@]}" json-patch.wasm
status=0
wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y json-csv.wasm -i first --no-header x </dev/null > out 2> err || status=$?
[[ $status == 1 && ! -s out ]]
grep -Eq '^first: input error [0-9]+$' err
if [[ ${1-} == --native ]]; then
  "$repo/dx" build --read-dir json-inputs "$projection" --format native -o files-to-csv
  check_file_projection env -i PATH=/nonexistent ./files-to-csv
  check_file_patch "$repo/dx" run --read-dir json-inputs "$patch_script"
  status=0
  env -i PATH=/nonexistent ./files-to-csv -i first -o first x </dev/null > out 2> err || status=$?
  [[ $status == 1 && ! -s out && ! -e json-inputs/first.dx-stage ]]
  grep -Fq 'first: cannot create stage' err
  printf '%s' '{"x":9007199254740993}' | cmp - json-inputs/first
  "$repo/dx" build --write-dir json-inputs "$projection" --format native -o publish-csv
  check_saved_projection env -i PATH=/nonexistent ./publish-csv
  check_saved_patch "$repo/dx" run --write-dir json-inputs "$patch_script"
fi

check_json_total() {
  local status=0
  "$@" --help > out
  grep -Fxq 'Usage: json-total [OPTIONS]' out
  printf '%s\r\n%s' '{"payments":[]}' '{"payments":[{"paid":true,"cents":2147483647},{"paid":false,"cents":2},{"paid":true,"cents":1}]}' |
    "$@" > out 2> err
  [[ ! -s err ]] || exit 1
  printf '0\n2147483648\n' | cmp - out
  printf '%s\n' '{"payments":[]}' '{"payments":[{"paid":true,"cents":1},{"paid":true,"cents":1.00}]}' '{"payments":[]}' |
    "$@" > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf '0\n' | cmp - out
  printf '%s\n' 'line 2, column 59: $["payments"][1]["cents"]: expected a signed 32-bit integer, got "1.00"' | cmp - err
  status=0
  printf '%s\n' '{"🙂":}' | "$@" > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  printf 'line 1, column 6: invalid JSON\n' | cmp - err
  status=0
  printf '%s\n' '{"payments":[{"paid":false}]}' | "$@" > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  printf '%s\n' 'line 1, column 27: $["payments"][0]["cents"]: missing field' | cmp - err
  status=0
  printf '%s\n' '{"🍋":0,"pay\u006dents":[{"paid":true,"c\u0065nts":"5"}]}' | "$@" > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  printf '%s\n' 'line 1, column 51: $["payments"][0]["cents"]: expected number, got string' | cmp - err
}
total_script="$repo/support/app/json-total.dx"
check_json_total "$repo/dx" run "$total_script"
"$repo/dx" build "$total_script" -o json-total.wasm
check_json_total wasmtime run -W gc=y,function-references=y,tail-call=y json-total.wasm
if [[ ${1-} == --native ]]; then
  "$repo/dx" build "$total_script" --format native -o json-total
  check_json_total env -i PATH=/nonexistent ./json-total
fi

# Every 4096-byte stdin read ends at a different point in a Base64 group.
python3 - <<'PY'
import base64

data = bytes(range(256)) * 64 + bytes(1)
with open("raw", "xb") as raw, open("encoded", "xb") as encoded:
    raw.write(data)
    encoded.write(base64.b64encode(data))
PY
check_base64() {
  local status=0
  "$@" -h > out
  grep -Fxq 'Usage: base64 [OPTIONS]' out
  grep -Fq -- '-d, --decode' out
  "$@" < raw > out
  cmp encoded out
  "$@" --decode < encoded > out
  cmp raw out
  "$@" -d --stream < encoded > out
  cmp raw out
  "$@" --stream < raw > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  grep -Fxq 'base64: --stream requires --decode' err
  status=0
  printf 'Zm9vZh==' | "$@" -d > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  printf 'nonzero Base64 padding bits at 5\n' | cmp - err
  status=0
  printf 'Zm9vZh==' | "$@" -d --stream > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf 'foo' | cmp - out
  printf 'nonzero Base64 padding bits at 5\n' | cmp - err
  status=0
  printf 'Zm9vZg=' | "$@" -d --stream > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf 'foo' | cmp - out
  printf 'incomplete Base64 at 7\n' | cmp - err
  status=0
  printf 'AA==\n' | "$@" -d > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  printf 'invalid Base64 padding at 4\n' | cmp - err
}
base64_script="$repo/support/app/base64.dx"
check_base64 "$repo/dx" run "$base64_script"
"$repo/dx" build "$base64_script" -o base64.wasm
check_base64 wasmtime run -W gc=y,function-references=y,tail-call=y base64.wasm

check_wasm_features() {
  local status=0
  printf '\0asm\1\0\0\0' | "$@" > out
  printf '(target-features)\n' | cmp - out
  # The two entries include an unfamiliar feature whose name contains a newline.
  printf '\0asm\1\0\0\0\0\x24\x0ftarget_features\2+\7simd128-\x08new\nname' | "$@" > out
  printf '%s\n' '(target-features (used "simd128") (disallowed "new\nname"))' | cmp - out
  printf '\0asm\1\0\0\0\0\x13\x0ftarget_features\1=\0' | "$@" > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  grep -Fxq 'Unsupported target feature prefix 61 at byte 27' err
  # Invalid UTF-8 in the second custom section must suppress the first section's output.
  status=0
  printf '\0asm\1\0\0\0\0\x14\x0ftarget_features\1+\1x\0\x14\x0ftarget_features\1-\1\xff' | "$@" > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  grep -Fxq 'Cannot read Wasm target features at byte 51' err
}
feature_script="$repo/tools/wasm-features.dx"
check_wasm_features "$repo/dx" run "$feature_script"
"$repo/dx" build "$feature_script" -o features.wasm
check_wasm_features wasmtime run -W gc=y,function-references=y,tail-call=y features.wasm

check_latest() {
  local status=0
  "$@" --help > out
  grep -Fxq 'Usage: latest [OPTIONS]' out
  printf '1.0.0\r\n1.2.0+first\n1.2.0+second\n1.2.0-rc.2' | "$@" > out
  printf '1.2.0+first\n' | cmp - out
  printf '1.0.0+%05000d\n1.0.1-dev' 0 | "$@" > out
  printf '1.0.1-dev\n' | cmp - out
  printf '1.0.0\n1.0.1-rc.01\n3.0.0\n' | "$@" > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  printf 'line 2: leading zero at offset 9\n' | cmp - err
  status=0
  "$@" </dev/null > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  printf 'latest: expected at least one version\n' | cmp - err
  status=0
  printf '1.0.0\n\377' | "$@" > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  printf 'invalid UTF-8 at byte 6\n' | cmp - err
}
latest_script="$repo/support/app/latest.dx"
check_latest "$repo/dx" run "$latest_script"
"$repo/dx" build "$latest_script" -o latest.wasm
check_latest wasmtime run -W gc=y,function-references=y,tail-call=y latest.wasm
