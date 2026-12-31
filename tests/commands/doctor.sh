#!/usr/bin/env bash
# Checks installation diagnostics with private search paths and an isolated home.
set -euCo pipefail
unset CDPATH
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
[[ $# == 2 ]] || exit 2
case $1 in
  --compiler)
    root=$repo
    compiler=$2
    if [[ $2 != /* ]]; then compiler=$PWD/$2; fi ;;
  --package)
    root=$(cd -P -- "$2" && pwd)
    compiler=$root/lib/dx.wasm ;;
  *) exit 2 ;;
esac
source "$repo/tools/scratch.sh"
work=$(scratch_directory doctor)
trap 'rm -rf -- "$work"' EXIT
work=$(cd -P -- "$work" && pwd)
export HOME=$work/home DX_CACHE_DIR=$work/unused
unset DX_COMPILER
mkdir "$HOME" "$work/other tools" "$work/limited" "$work/project"
cd "$work/project"
printf '(library "unfinished"\n' > lib.dx
run_doctor() {
  local expected=$1 status=0
  shift
  "$@" >|out 2>|err || status=$?
  if [[ $status != "$expected" ]]; then
    printf 'Expected status %s, got %s from %s\n' "$expected" "$status" "$*" >&2
    cat out err >&2
    exit 1
  fi
}
dx=$root/dx
identity=$("$dx" --version --compiler "$compiler")
printf 'kept\n' > input
exec 3<input
PATH="$root:$PATH" DX_COMPILER="$compiler" run_doctor 0 "$dx" doctor <&3
IFS= read -r kept <&3
exec 3<&-
[[ $kept == kept && ! -s err ]] || exit 1
grep -Fxq "PATH        $dx" out
grep -Fxq "Compiler    $compiler (DX_COMPILER)" out
grep -Fxq "Version     $identity" out
grep -Fxq 'Check       Wasmtime and the selected compiler passed.' out
if [[ $1 == --package ]]; then
  PATH="$root:$PATH" run_doctor 0 "$dx" doctor
  grep -Fxq "Launcher    $dx (unpacked)" out
  grep -Fxq "Compiler    $compiler (default)" out
fi

# A different executable can shadow the real command without running during the check.
printf '%s\n' '#!/bin/sh' 'echo ran > "$HOME/called"; exit 91' > "$work/other tools/dx"
chmod +x "$work/other tools/dx"
cp "$compiler" 'custom compiler.wasm'
PATH="$work/other tools:$PATH" DX_COMPILER=missing run_doctor 0 "$dx" doctor --compiler 'custom compiler.wasm'
grep -Fxq "PATH        $work/other tools/dx" out
grep -Fxq 'Compiler    custom compiler.wasm (--compiler)' out
grep -Fxq "Version     $identity" out
grep -Fq 'type -a dx' err
[[ ! -e $HOME/called ]] || exit 1
DX_COMPILER='custom compiler.wasm' run_doctor 1 "$dx" doctor
grep -Fq 'DX_COMPILER must be an absolute path' err
DX_COMPILER=$work/missing run_doctor 1 "$dx" doctor
grep -Fq 'Unset DX_COMPILER' err
printf 'invalid compiler\n' > bad.wasm
run_doctor 1 "$dx" doctor --compiler bad.wasm
grep -Fq 'could not check a dX function' err
run_doctor 2 "$dx" doctor --compiler
grep -Fxq 'Usage: dx doctor [--compiler FILE.wasm]' err
[[ ! -s out ]] || exit 1

# Diagnose both missing prerequisites in one call without starting the compiler.
for tool in bash sha256sum shasum; do
  if path=$(type -P "$tool"); then ln -s "$path" "$work/limited/$tool"; fi
done
mkdir -p "$work/unseeded/tools"
cp "$dx" "$work/unseeded/"
cp "$root/tools/doctor.sh" "$work/unseeded/tools/"
touch "$work/unseeded/tools/seed.txt"
PATH="$work/limited" run_doctor 1 "$work/unseeded/dx" doctor
grep -Fq 'tools/seed.sh' err
grep -Fxq 'PATH        dx was not found' out
grep -Fxq 'Wasmtime    not found on PATH' out
if [[ $OSTYPE == darwin* ]]; then grep -Fq 'brew install wasmtime' err; fi
# A version string alone cannot establish that the runtime supports this compiler.
printf '%s\n' '#!/bin/sh' 'echo wasmtime-test' > "$work/limited/wasmtime"
chmod +x "$work/limited/wasmtime"
printf '%s\n' '#!/bin/sh' 'exit 0' > "$work/other tools/wasmtime"
chmod +x "$work/other tools/wasmtime"
PATH="$work/other tools:$work/limited" run_doctor 1 "$dx" doctor --compiler "$compiler"
grep -Fq 'Could not read the Wasmtime version.' err
PATH="$work/limited" run_doctor 1 "$dx" doctor --compiler "$compiler"
grep -Fxq 'Runtime     wasmtime-test' out
grep -Fq 'could not check a dX function' err
[[ ! -e _build && ! -e $DX_CACHE_DIR && ! -e $HOME/called ]] || exit 1
