#!/usr/bin/env bash
# Rebuilds both compilers and publishes a new directory only after byte comparisons pass.
set -euCo pipefail
if (( $# > 2 )) || [[ ${1-lib} == '' || ${1-} == --help || ${2-seed} == '' ]]; then
  echo 'Usage: tools/bootstrap.sh [NEW_DIRECTORY [TRUSTED_COMMAND.wasm]]' >&2
  exit 2
fi
repo=$(cd -P -- "${BASH_SOURCE[0]%/*}/.." && pwd)
out=${1-"$repo/lib"}
[[ $out == /* ]] || out=$PWD/$out
if [[ -e $out || -L $out ]]; then echo "Output already exists: $out" >&2; exit 1; fi
umask 077
work=$(mktemp -d "${out%/*}/.bootstrap-XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
if (( $# == 2 )); then
  cp -- "$2" "$work/seed.wasm"
else
  read -r version digest < "$repo/tools/seed.txt"
  [[ $version =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ && $digest =~ ^[0-9a-f]{64}$ ]]
  curl -fsSL --max-time 30 "https://github.com/dialect-x/dx/releases/download/$version/dx.wasm" > "$work/seed.wasm"
  actual=$(sha256sum < "$work/seed.wasm")
  if [[ ${actual%% *} != "$digest" ]]; then echo "Compiler seed checksum mismatch for $version" >&2; exit 1; fi
fi

# Grant only a snapshot of the sources to the seed and each successive command.
mkdir "$work"/{output,source,source/compiler,source/std,source/tools}
cp -- "$repo"/compiler/*.dx "$work/source/compiler/"
cp -- "$repo"/std/*.dx "$work/source/std/"
helpers=()
entries=()
outputs=()
while IFS= read -r name; do
  [[ $name =~ ^[a-z][a-z0-9-]*$ ]] || exit 1
  helpers+=("$repo/tools/eval-$name.dx")
  entries+=("tools/eval-$name.dx")
  outputs+=("eval-$name.wasm")
done < "$repo/tools/eval-helpers.txt"
(( ${#helpers[@]} ))
cp -- "$repo/tools/unpack-builds.dx" "$repo/tools/bootstrap.dx" "$repo/tools/array-preview.dx" "$repo/tools/constructor-preview.dx" "${helpers[@]}" "$work/source/tools/"
cd "$work/source"
run=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=536870912 --dir .)
command_build() {
  "${run[@]}" "$1" --std --entry "$2" "$3" </dev/null > "$4"
}
# An older emitter may need one generation before the command reaches a fixed point.
command_build ../seed.wasm compiler/lookup.dx build ../first.wasm
command_build ../first.wasm compiler/lookup.dx build ../output/dx.wasm
command_build ../output/dx.wasm compiler/lookup.dx build ../next.wasm
cmp ../output/dx.wasm ../next.wasm
command_build ../output/dx.wasm compiler/adapter.dx module ../output/adapter.wasm
command_build ../output/dx.wasm tools/unpack-builds.dx build ../unpack.wasm
# The driver supplies the first entry even when the manifest has just one helper.
"${run[@]}" ../output/dx.wasm --std --entry tools/bootstrap.dx build -- --batch "${entries[@]}" </dev/null |
  (cd ../output && "${run[@]}" ../unpack.wasm driver.wasm "${outputs[@]}")
mv ../output/driver.wasm ../driver.wasm
# The import-free adapter receives all sources from the dX driver through WasmGC arrays.
for entry in adapter lookup; do
  "${run[@]}" --preload adapter=../output/adapter.wasm ../driver.wasm \
    "compiler/$entry.dx" compiler/*.dx std/*.dx </dev/null > "../$entry.wasm"
done
cmp ../output/adapter.wasm ../adapter.wasm
cmp ../output/dx.wasm ../lookup.wasm
cd "$repo"
mv -Tn -- "$work/output" "$out"
if [[ -d $work/output ]]; then echo "Output already exists: $out" >&2; exit 1; fi
echo "Reproduced dx.wasm and adapter.wasm in $out"
