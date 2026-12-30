#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
{ printf 'a%.0s' {1..4095}; printf '\r\n🙂\r\n\nlast'; } > line-input
{ printf '1\t'; printf 'a%.0s' {1..4095}; printf '\n2\t🙂\n3\t\n4\tlast\n'; } > expected-lines
check_lines() {
  "$@" < line-input > out
  cmp expected-lines out
}
reindent="$repo/support/app/reindent.dx"
printf '\r\n\t  λ\r\t \t🙂\n \t\n\t end' | "$repo/dx" run "$reindent" --prefix '> ' > out
printf '\r\n>  λ\r> \t🙂\n \t\n> end' | cmp - out
printf '  a\n    b\n' | "$repo/dx" run "$reindent" > out
printf 'a\n  b\n' | cmp - out
status=0
printf 'valid\n\377' | "$repo/dx" run "$reindent" > out 2> err || status=$?
[[ $status == 1 && ! -s out ]]
grep -Fxq 'reindent: invalid UTF-8 at byte 6' err
integer_script="$repo/support/app/read-integers.dx"
printf ' 0012\t-7\r\n9007199254740993' | "$repo/dx" run "$integer_script" > out
printf '12\n-7\n9007199254740993\n' > expected-integers
cmp expected-integers out
check_integer_error() {
  local input=$1 line=$2 column=$3 token=$4 status=0
  printf '%s' "$input" | "$repo/dx" run "$integer_script" > out 2> err || status=$?
  [[ $status == 1 ]]
  printf '8\n' | cmp - out
  printf 'line %s, column %s: invalid integer: %s\n' "$line" "$column" "$token" | cmp - err
}
check_integer_error '8 nope 9' 1 3 nope
check_integer_error $'\r\n8\r\n\n9223372036854775808' 4 1 9223372036854775808
check_integer_error $'8\n \t  🙂x 9' 2 5 🙂x
# A consumer error on a complete line wins over a later invalid byte in the same read.
check_integer_error $'8 nope\n\377' 1 3 nope
status=0
printf '8\n\377' | "$repo/dx" run "$integer_script" > out 2> err || status=$?
[[ $status == 1 ]]
printf '8\n' | cmp - out
printf 'invalid UTF-8 at byte 2\n' | cmp - err
check_lines "$repo/dx" run "$repo/support/app/number-lines.dx"
"$repo/dx" build "$repo/support/app/number-lines.dx" -o lines.wasm
lines=(wasmtime run -W gc=y,function-references=y,tail-call=y lines.wasm)
check_lines "${lines[@]}"
"${lines[@]}" -h > short
"${lines[@]}" --help > long
cmp short long
grep -Fxq 'Usage: number-lines [OPTIONS] [file] [start]' long
grep -Fq 'First line number. (range: 0..2147483647, default: 1)' long
printf 'a\nb\n' | "${lines[@]}" - 0 > out
printf '0\ta\n1\tb\n' | cmp - out
status=0
"${lines[@]}" - bad <<< 'unread' > out 2> err || status=$?
[[ $status == 2 && ! -s out ]]
grep -Fq "invalid start 'bad'" err
if [[ ${1-} == --native ]]; then
  "$repo/dx" build "$repo/support/app/number-lines.dx" --format native -o lines-command
  check_lines env -i PATH=/nonexistent ./lines-command
  "$repo/dx" run --read-dir . "$repo/support/app/number-lines.dx" line-input > out
  cmp expected-lines out
  "$repo/dx" build --read-dir . "$repo/support/app/number-lines.dx" --format native -o lines-from-file
  env -i PATH=/nonexistent ./lines-from-file line-input > out
  cmp expected-lines out
fi
cat > source-text.dx <<'DX'
(import std/cli)
(fn main [] unit/T
  (match (cli/read-file-text "line-input")
    ((Ok source) (cli/print source))
    ((Err _) (cli/exit 1))))
DX
if [[ ${1-} == --native ]]; then
  "$repo/dx" run --read-dir . source-text.dx > out
  cmp line-input out
  "$repo/dx" build --read-dir . source-text.dx --format native -o source-text
  env -i PATH=/nonexistent ./source-text > out
  cmp line-input out
fi
