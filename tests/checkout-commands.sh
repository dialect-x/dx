#!/usr/bin/env bash
# Checks private compiler rebuilds when the ordinary cache cannot be created.
set -euCo pipefail
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir "$work"/{bin,app,scratch,lib}
cp -- "$1" "$work/lib/dx.wasm"
cp -R -- dx compiler std tools "$work/"
bash "$work/tools/build-host.sh"
printf '%s\n' '#!/bin/sh' 'echo unexpected-node >&2' 'exit 91' > "$work/bin/node"
chmod +x "$work/bin/node"
export TMPDIR="$work/scratch" PATH="$work/bin:$work:$PATH"
unset DX_COMPILER
export DX_CACHE_DIR="$work/cache"
bash "$work/tools/test-host.sh" --install
bash "$work/tools/test-host.sh" --check
# Removing one path cannot silently narrow the recorded dependency set.
cp "$work/lib/test-host.inputs" "$work/stamp"
sed -i 's| ./std/command.dx | |' "$work/lib/test-host.inputs"
if bash "$work/tools/test-host.sh" --check; then exit 1; fi
# A draft with a marked example must still run before the native helpers are refreshed.
(
  cd "$work/app"
  CC=false dx test --compiler "$work/lib/dx.wasm" --stdin-file price.dx >examples <<'DX'
; Returns the test price.
; @example
; ```dx
; (test "price" (= (price) 42))
; ```
(fn price [] i32/T 42)
(test "ordinary" true)
DX
  grep -Fxq 'ok price.dx · price' examples
  grep -Fxq '2 passed, 0 failed, 0 file errors' examples
  [[ ! -e price.dx ]] || exit 1
)
if bash "$work/tools/test-host.sh" --check; then exit 1; fi
mv "$work/stamp" "$work/lib/test-host.inputs"
# An unused library edit leaves the helpers current until a helper imports it.
cp "$work/std/xml.dx" "$work/original.dx"
printf '\n' >>"$work/std/xml.dx"
bash "$work/tools/test-host.sh" --check
cp "$work/compiler/test-record.dx" "$work/record.dx"
printf '(import std/xml)\n' >>"$work/compiler/test-record.dx"
if bash "$work/tools/test-host.sh" --check; then exit 1; fi
# A helper edit should not need a C toolchain or replace the native executable.
CC=false bash "$work/tools/test-host.sh" --refresh
bash "$work/tools/test-host.sh" --check
mv "$work/original.dx" "$work/std/xml.dx"
touch -t 200001010000 "$work/std/xml.dx"
if bash "$work/tools/test-host.sh" --check; then exit 1; fi
mv "$work/record.dx" "$work/compiler/test-record.dx"
CC=false bash "$work/tools/test-host.sh" --refresh
bash "$work/tools/test-host.sh" --check
# An indirect input still matters when its timestamp predates the entire checkout.
cp "$work/std/command.dx" "$work/command.dx"
printf '\n' >>"$work/std/command.dx"
touch -t 200001010000 "$work/std/command.dx"
if bash "$work/tools/test-host.sh" --check; then exit 1; fi
mv "$work/command.dx" "$work/std/command.dx"
bash "$work/tools/test-host.sh" --check
bash tests/commands/changed.sh "$work"
cd "$work/app"
echo '(test "checkout" (= 42 42))' > answer.test.dx
dx test answer.test.dx > report
grep -Fq '1 passed, 0 failed' report
printf '%s\n' '(import std/cli)' '(fn main [] unit/T (cli/println (compile (+ 40 2))))' > answer.dx
export DX_CACHE_DIR="$PWD/answer.dx/cache"
dx check answer.dx
dx build answer.dx -o answer.wasm
cp answer.wasm original.wasm
[[ $(dx run answer.dx) == 42 ]]

# The seed and the edited compiler report different messages for the same missing input.
source_file=../compiler/library-input.dx
sed 's/"not found"/"checkout missing"/' "$source_file" > revised
cp revised "$source_file"
for command in check build run; do
  if dx "$command" missing.dx >| result 2>| diagnostic; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s result && $(<diagnostic) == 'missing.dx: checkout missing' ]]
done
printf '%s\n' '(fn broken [] unit/T 42)' >> "$source_file"
if dx build answer.dx -o answer.wasm >| result 2>| diagnostic; then exit 1; else [[ $? == 1 ]]; fi
grep -Fq 'Could not rebuild the dX compiler' diagnostic
grep -Fq 'library-input.dx:' diagnostic
cmp original.wasm answer.wasm
if DX_CACHE_DIR="$work/cache" dx test answer.test.dx >| result 2>| diagnostic; then exit 1; else [[ $? == 1 ]]; fi
grep -Fq 'Could not rebuild the dX compiler' diagnostic
[[ $(dx run --compiler ../lib/dx.wasm --workspace . answer.dx) == 42 ]]
cp revised "$source_file"
dx build --source-map answer.dx -o mapped.wasm
[[ -s mapped.wasm.map && $(dx run --source-map answer.dx) == 42 ]]
printf '%s\n' '(library "example" (target app (command "answer.dx")))' > lib.dx
dx check --target app
dx build --target app -o target.wasm
[[ $(dx run --target app) == 42 ]]

# Exercise the Bash 3.2 path on modern Linux with inherited descriptors.
# The publisher runs in a subshell whose $$ still refers to the parent.
printf '%s\n' 'unset BASHPID BASH_ENV' > "$work/legacy-shell"
BASH_ENV="$work/legacy-shell" dx run answer.dx 10<answer.test.dx > legacy-result 2> legacy-error
[[ $(<legacy-result) == 42 && ! -s legacy-error ]]
printf 'check\n' | BASH_ENV="$work/legacy-shell" dx check --stdio answer.dx > legacy-check
[[ $(<legacy-check) == '{"ok":true}' ]]
# The verified checkout and its seed disagree on the missing import.
printf '%s\n' '(import absent)' '(fn main [] unit/T ())' > broken.dx
if BASH_ENV="$work/legacy-shell" dx build broken.dx -o answer.wasm \
    7<answer.dx 9<answer.dx 10<answer.dx 11<answer.dx >| result 2>| diagnostic; then
  exit 1
else [[ $? == 1 ]]
fi
[[ ! -s result && $(<diagnostic) == *'absent.dx: checkout missing' ]]
cmp original.wasm answer.wasm
[[ -z $(find "$TMPDIR" -mindepth 1 -print -quit) ]]
