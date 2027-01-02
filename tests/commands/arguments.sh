#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-arguments.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"

hello="$repo/examples/hello.dx"
[[ $("$repo/dx" run "$hello") == 'Hello from dX!' ]] || false
[[ $("$repo/dx" run "$hello" 'first 🙂' second third) == 'first 🙂' ]] || false

cat > destination.dx <<'DX'
(import std/argument)
(import std/cli)

(fn main [] unit/T
  (let opts (cli/parse "destination" "Print the destination."
    (array/literal _ (argument/option "output" "o" "FILE" :required true)))
    (cli/println (argument/expect-value opts "output"))))
DX
destination() {
  "$repo/dx" run destination.dx "$@"
}
destination -h > out
destination --help | cmp - out
grep -Fxq 'Usage: destination [OPTIONS] --output <FILE>' out
destination -o report.txt > out
printf 'report.txt\n' | cmp - out
status=0
destination > out 2> err || status=$?
[[ $status == 2 && ! -s out ]] || false
grep -Fxq 'destination: missing required option --output' err

cat > no-fields.dx <<'DX'
(import std/cli)

(fn main [] unit/T
  (do (cli/parse "ping" "Check readiness.") (cli/println "ready")))
DX
[[ $("$repo/dx" run no-fields.dx) == ready ]] || false
"$repo/dx" run no-fields.dx -h > out
grep -Fq 'Check readiness.' out
status=0
"$repo/dx" run no-fields.dx extra > out 2> err || status=$?
[[ $status == 2 && ! -s out ]] || false
grep -Fq "unexpected argument 'extra'" err
