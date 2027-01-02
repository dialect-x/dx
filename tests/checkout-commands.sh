#!/usr/bin/env bash
# Checks private compiler rebuilds when the ordinary cache cannot be created.
set -euCo pipefail
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-checkout-commands.XXXXXXXX")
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
# A fresh checkout must display project values before the first complete bootstrap.
while IFS= read -r name; do [[ -s $work/lib/eval-$name.wasm ]]; done < "$work/tools/eval-helpers.txt"
mkdir "$work/offers"
printf '%s\n' '(export/struct Quote [(price i32/T)])' \
  '(export/fn today [] Quote (new Quote 42))' > "$work/offers/offer.dx"
check_previews() {
  printf '%s\n' '"Hi"' '(offer/today)' '42' |
    dx eval --compiler "$work/lib/dx.wasm" --workspace "$work/offers" --import offer --stdio |
    cmp - "$work/previews"
}
cat > "$work/previews" <<'JSON'
{"ok":true,"type":"text/T","value":"\"Hi\""}
{"ok":true,"type":"offer/Quote","truncated":false,"value":"{:price 42}"}
{"ok":true,"type":"i32/T","value":"42"}
JSON
check_previews
# A stale host must select the portable readers before consuming the first request.
mv "$work/lib/test-host.inputs" "$work/previous"
mv "$work/lib/eval-text.wasm" "$work/display"
check_previews
mv "$work/display" "$work/lib/eval-text.wasm"
mv "$work/previous" "$work/lib/test-host.inputs"
# A failed batch cannot replace an earlier helper or leave staging files behind.
sha256sum "$work/lib"/eval-*.wasm "$work/lib/test-host" > "$work/before"
mv "$work/tools/eval-text.dx" "$work/original-text"
printf '(\n' > "$work/tools/eval-text.dx"
if CC=false bash "$work/tools/test-host.sh" --refresh 2>"$work/bad-display"; then exit 1; fi
grep -Fq 'eval-text.dx' "$work/bad-display"
mv "$work/original-text" "$work/tools/eval-text.dx"
sha256sum --check --status "$work/before"
[[ -z $(find "$work/lib" -name '.dx-test-host-*' -print -quit) ]] || false
check_previews
# Removing one path cannot silently narrow the recorded dependency set.
cp "$work/lib/test-host.inputs" "$work/stamp"
sed -i 's| ./std/command.dx | |' "$work/lib/test-host.inputs"
if bash "$work/tools/test-host.sh" --check; then exit 1; fi
# An unusable walker must never consume a marked example or a directory listing.
mv "$work/lib/test-files.wasm" "$work/walker"
printf 'stale' >"$work/lib/test-files.wasm"
(
  cd "$work/app"
  cat >price.source <<'DX'
; Returns the test price.
; @example
; ```dx
; (test "price" (= (price) 42))
; ```
(export/fn price [] i32/T 42)
(test "ordinary" true)
DX
  CC=false dx test --compiler "$work/lib/dx.wasm" --stdin-file price.dx <price.source >examples
  grep -Fxq 'ok price.dx · price' examples
  grep -Fxq '2 passed, 0 failed, 0 file errors' examples
  [[ ! -e price.dx ]] || exit 1

  # Check saved files and discovery with the same stale helpers and both compiler choices.
  mkdir marked
  cp price.source marked/price.test.dx
  echo '(test "literal @example" true)' >marked/label.test.dx
  printf '%s\n' 'ok marked/price.test.dx · price' 'ok marked/price.test.dx · ordinary' \
    '2 passed, 0 failed, 0 file errors' >expected
  printf '%s\n' '# Prices' '' '```dx' '(test "guide" true)' '```' >guide.md
  for choice in default explicit; do
    args=()
    if [[ $choice == explicit ]]; then args=(--compiler "$work/lib/dx.wasm"); fi
    CC=false dx test "${args[@]}" --list marked >"$choice.list"
    printf '%s\n' 'marked/label.test.dx:1:26 literal @example' 'marked/price.test.dx:4:17 price' \
      'marked/price.test.dx:7:18 ordinary' | cmp - "$choice.list"
    saved_cache=$work/$choice-cache
    CC=false DX_CACHE_DIR=$saved_cache dx test "${args[@]}" marked/price.test.dx >"$choice.saved"
    cmp expected "$choice.saved"
    # A focused fallback must never publish a portable suite to the native cache.
    [[ -n $(find "$saved_cache/portable/dx-test-v1" -name '*.wasm' -print -quit) ]] || false
    [[ -z $(find "$saved_cache/dx-test-v1" -name '*.wasm' -print -quit) ]] || false
    CC=false dx test "${args[@]}" marked >"$choice.batch"
    printf '%s\n' 'ok marked/label.test.dx · literal @example' 'ok marked/price.test.dx · price' \
      'ok marked/price.test.dx · ordinary' '3 passed, 0 failed, 0 file errors' | cmp - "$choice.batch"
    CC=false dx test "${args[@]}" --list guide.md >"$choice.guide-list"
    printf '%s\n' 'guide.md:4:15 guide' | cmp - "$choice.guide-list"
    CC=false dx test "${args[@]}" guide.md >"$choice.guide"
    printf '%s\n' 'ok guide.md · guide' '1 passed, 0 failed, 0 file errors' | cmp - "$choice.guide"
  done
)
printf 'stale' | cmp - "$work/lib/test-files.wasm"
mv "$work/walker" "$work/lib/test-files.wasm"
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
[[ $(dx run answer.dx) == 42 ]] || false

# The seed and the edited compiler report different messages for the same missing input.
source_file=../compiler/library-input.dx
sed 's/"not found"/"checkout missing"/' "$source_file" > revised
cp revised "$source_file"
for command in check build run; do
  if dx "$command" missing.dx >| result 2>| diagnostic; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s result && $(<diagnostic) == 'missing.dx: checkout missing' ]] || false
done
printf '%s\n' '(fn broken [] unit/T 42)' >> "$source_file"
if dx build answer.dx -o answer.wasm >| result 2>| diagnostic; then exit 1; else [[ $? == 1 ]]; fi
grep -Fq 'Could not rebuild the dX compiler' diagnostic
grep -Fq 'library-input.dx:' diagnostic
cmp original.wasm answer.wasm
if DX_CACHE_DIR="$work/cache" dx test answer.test.dx >| result 2>| diagnostic; then exit 1; else [[ $? == 1 ]]; fi
grep -Fq 'Could not rebuild the dX compiler' diagnostic
[[ $(dx run --compiler ../lib/dx.wasm --workspace . answer.dx) == 42 ]] || false
cp revised "$source_file"
dx build --source-map answer.dx -o mapped.wasm
[[ -s mapped.wasm.map && $(dx run --source-map answer.dx) == 42 ]] || false
printf '%s\n' '(library "example" (target app (command "answer.dx")))' > lib.dx
dx check --target app
dx build --target app -o target.wasm
[[ $(dx run --target app) == 42 ]] || false

# Exercise the Bash 3.2 path on modern Linux with inherited descriptors.
# The publisher runs in a subshell whose $$ still refers to the parent.
printf '%s\n' 'unset BASHPID BASH_ENV' > "$work/legacy-shell"
BASH_ENV="$work/legacy-shell" dx run answer.dx 10<answer.test.dx > legacy-result 2> legacy-error
[[ $(<legacy-result) == 42 && ! -s legacy-error ]] || false
printf 'check\n' | BASH_ENV="$work/legacy-shell" dx check --stdio answer.dx > legacy-check
[[ $(<legacy-check) == '{"ok":true}' ]] || false
# The verified checkout and its seed disagree on the missing import.
printf '%s\n' '(import absent)' '(fn main [] unit/T ())' > broken.dx
if BASH_ENV="$work/legacy-shell" dx build broken.dx -o answer.wasm \
    7<answer.dx 9<answer.dx 10<answer.dx 11<answer.dx >| result 2>| diagnostic; then
  exit 1
else [[ $? == 1 ]]
fi
[[ ! -s result && $(<diagnostic) == *'absent.dx: checkout missing' ]] || false
cmp original.wasm answer.wasm
[[ -z $(find "$TMPDIR" -mindepth 1 -print -quit) ]] || false
