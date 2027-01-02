#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-subcommands.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"

# Only the selected command checks required fields and decodes values.
cat > routes.dx <<'DX'
(import std/cli)
(import std/command)

(fn fail [(left bool/T) (right bool/T)] unit/T (trap))

(fn ready [(shared unit/T) (local unit/T)] unit/T
  (cli/println "ready"))

(fn count [(shared unit/T) (items (array/T text/T))] unit/T
  (cli/println (array/length items)))

(fn main [] unit/T
  (cli/run-with "demo" "Select a command." (command/empty)
    (array/literal _
      (command/subcommand "skip" "Unselected."
        (command/combine (command/flag "left") (command/flag "right") fail) ready)
      (command/subcommand "words" "Count words."
        (command/combine3 (command/empty) (command/rest "word" :required true) (command/empty)
          (lambda [before words after] words))
        count)
      (command/subcommand "colors" "Count colors."
        (command/rest-choices "color" (array/literal _ "red" "blue") (lambda [x] x) :required true)
        count)
      (command/subcommand "go" "Selected."
        (command/combine (command/empty) (command/empty) (lambda [left right] ())) ready))))
DX
[[ $("$repo/dx" run routes.dx go) == ready ]] || false
"$repo/dx" run routes.dx skip -h > out
grep -Fq -- '--left' out
"$repo/dx" build routes.dx -o routes.wasm
routes() { wasmtime run routes.wasm "$@"; }
[[ $(routes words one two) == 2 ]] || false
[[ $(routes colors red blue red) == 3 ]] || false
routes colors -h > out
grep -Fxq 'Usage: demo colors [OPTIONS] <color...>' out
routes --dx-complete colors red b > out
printf 'blue\0' | cmp - out
for command in words colors; do
  status=0
  routes "$command" > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || false
  grep -Fq "missing argument <${command%s}>" err
done

"$repo/dx" build "$repo/tools/test-report.dx" -o report.wasm
report() {
  wasmtime run report.wasm "$@"
}
report --format names list protocols > out
printf 'jsonrpc\nwebsocket\n' | cmp - out
report list protocols -fnames | cmp - out
[[ $(report show csv) == 'CSV records, fields and streams' ]] || false
[[ $(report -fcsv show csv --format=names) == csv ]] || false
[[ $(report show -V) == 'test-report 0.1.0' ]] || false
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
[[ $status == 2 && ! -s out ]] || false
grep -Fq "invalid group 'absent'" err
