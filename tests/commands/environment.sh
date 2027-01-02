#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-environment.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
cat > environment.dx <<'DX'
(import std/cli)
(fn show [(key text/T)] unit/T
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

# Reading one granted variable must leave command line imports out of the module.
cat > env-only.dx <<'DX'
(import std/cli)
(fn main [] unit/T :effects [cli/env-sizes cli/get-env]
  (match (cli/env "DX_SAMPLE") ((None) ()) (_ (trap))))
DX
"$repo/dx" build env-only.dx -o env-only.wasm
wasm-tools print env-only.wasm > env-only.wat
grep -Fq '"wasi_snapshot_preview1" "environ_get"' env-only.wat
grep -Fq '"wasi_snapshot_preview1" "environ_sizes_get"' env-only.wat
if grep -Fq '"wasi_snapshot_preview1" "args_' env-only.wat; then
  echo 'Environment lookup retained argument access' >&2
  exit 1
fi

# With zero entries the WASI pointer table and string buffer can have the same base.
# The fixture traps if a reader requests data after observing zero entries.
cat > empty.dx <<'DX'
(import std/cli)
(fn no-arguments [] bool/T :effects [cli/args-sizes cli/get-args]
  (= (array/length (cli/args)) 0))

(fn no-sample [] bool/T :effects [cli/env-sizes cli/get-env]
  (match (cli/env "DX_SAMPLE") ((None) true) (_ false)))

(fn main [] unit/T
  (if (and (no-sample) (no-arguments)) () (trap)))
DX
# The indirect reader is still required by the effect bound even when the input can be empty.
for reader in args env; do
  sed "s/ cli\/get-$reader\]/]/" empty.dx > missing.dx
  if "$repo/dx" check missing.dx > out 2> err; then exit 1; fi
  grep -Fq "cannot verify :effects [cli/$reader-sizes]" err
  grep -Fq "cli/get-$reader -> wasi_snapshot_preview1." err
done

"$repo/dx" build empty.dx -o empty.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y empty.wasm
source "$repo/tests/commands/binary.sh"
{
  cat "$repo/tests/fixtures/environment/wasi.wast"
  binary_module empty
  cat "$repo/tests/fixtures/environment/empty.wast"
} >empty.wast
wasmtime wast -W gc=y,function-references=y,tail-call=y empty.wast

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
