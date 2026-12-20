#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"

# Only the selected command checks required fields and decodes values.
cat > routes.dx <<'DX'
(import std/cli)

(fn/private fail [(left bool/T) (right bool/T)] unit/T (trap))

(fn/private ready [(shared unit/T) (local unit/T)] unit/T
  (cli/println "ready"))

(fn/private count [(shared unit/T) (items (array/T text/T))] unit/T
  (cli/println (array/length items)))

(fn main [] unit/T
  (cli/run-with "demo" "Select a command." (cli/empty)
    (array/literal _
      (cli/command "skip" "Unselected."
        (cli/combine (cli/flag "left") (cli/flag "right") fail) ready)
      (cli/command "words" "Count words."
        (cli/combine3 (cli/empty) (cli/rest "word" :required true) (cli/empty)
          (lambda [before words after] words))
        count)
      (cli/command "colors" "Count colors."
        (cli/rest-choices "color" (array/literal _ "red" "blue") (lambda [x] x) :required true)
        count)
      (cli/command "go" "Selected."
        (cli/combine (cli/empty) (cli/empty) (lambda [left right] ())) ready))))
DX
[[ $("$repo/dx" run routes.dx go) == ready ]]
"$repo/dx" run routes.dx skip -h > out
grep -Fq -- '--left' out
"$repo/dx" build routes.dx -o routes.wasm
routes() { wasmtime run routes.wasm "$@"; }
[[ $(routes words one two) == 2 ]]
[[ $(routes colors red blue red) == 3 ]]
routes colors -h > out
grep -Fxq 'Usage: demo colors [OPTIONS] <color...>' out
routes --dx-complete colors red b > out
printf 'blue\0' | cmp - out
for command in words colors; do
  status=0
  routes "$command" > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]]
  grep -Fq "missing argument <${command%s}>" err
done

"$repo/dx" build "$repo/tools/test-report.dx" -o report.wasm
report() {
  wasmtime run report.wasm "$@"
}
report --format names list protocols > out
printf 'jsonrpc\nwebsocket\n' | cmp - out
report list protocols -fnames | cmp - out
[[ $(report show csv) == 'CSV records, fields and streams' ]]
[[ $(report -fcsv show csv --format=names) == csv ]]
[[ $(report show -V) == 'test-report 0.1.0' ]]
report --help > out
grep -Fq 'List test groups. Defaults to --format=csv.' out
grep -Fq 'Describe one test group. Defaults to --format=description.' out
grep -Fq '(choices: csv, names, description)' out
report show --help > out
grep -Fxq 'Describe one test group. Defaults to --format=description.' out
report list -h > out
report list --help | cmp - out
grep -Fxq 'List test groups. Defaults to --format=csv.' out
grep -Fq -- '-f, --format <FORMAT>' out
report --dx-complete --format= > out
printf '%s\0' --format=csv --format=names --format=description | cmp - out
report --dx-complete list --format= | cmp - out
report --dx-complete show --format= | cmp - out
report --dx-complete show jsonr > out
printf 'jsonrpc\0' | cmp - out
status=0
report show absent > out 2> err || status=$?
[[ $status == 2 && ! -s out ]]
grep -Fq "invalid group 'absent'" err
