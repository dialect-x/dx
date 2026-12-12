#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
cat > environment.dx <<'DX'
(import std/cli)
(fn/private show [(key text/T)] unit/T
  (match (cli/env key)
    ((None) (cli/println "missing"))
    ((Some value) (do (cli/print "value:") (cli/println value)))))
(fn main [] unit/T
  (do (show "DX_SAMPLE") (show "DX_SAMPLE_LONG") (show "DX_ABSENT")
    (show "DX_EMPTY") (show "DX_SAMPLE=runtime") (cli/println (array/get (cli/args) 0))))
DX
grants=(--env DX_SAMPLE --env DX_ABSENT --env DX_EMPTY --env DX_EMPTY)
check_env() {
  env -u DX_ABSENT DX_SAMPLE='runtime=🙂' DX_SAMPLE_LONG='hidden' DX_EMPTY='' "$@" --env > out
  cmp expected-env out
}
printf 'missing\nmissing\nmissing\nmissing\nmissing\n--env\n' > expected-env
check_env "$repo/dx" run environment.dx
if [[ ${1-} == --native ]]; then
  "$repo/dx" build environment.dx --format native -o isolated
  check_env ./isolated
fi
printf 'value:runtime=🙂\nmissing\nmissing\nvalue:\nmissing\n--env\n' > expected-env
check_env "$repo/dx" run "${grants[@]}" environment.dx
"$repo/dx" build environment.dx -o env.wasm
check_env wasmtime run -W gc=y,function-references=y,tail-call=y --env DX_SAMPLE --env DX_ABSENT --env DX_EMPTY env.wasm
if [[ ${1-} == --native ]]; then
  DX_SAMPLE=build-time "$repo/dx" build "${grants[@]}" environment.dx --format native -o granted
  check_env ./granted
fi
