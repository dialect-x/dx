#!/usr/bin/env bash
# Builds one compiler artifact or verifies both compilers before publishing a directory.
set -euCo pipefail
mode=
case ${1-} in
  --command|--module) mode=$1; shift ;;
esac
if (( $# > 2 )) || [[ ${1-lib} == '' || ${1-} == --* || ${2-seed} == '' || ( -n $mode && $# == 0 ) ]]; then
  echo 'Usage: tools/bootstrap.sh [NEW_DIRECTORY [TRUSTED_COMMAND.wasm]]' >&2
  echo '       tools/bootstrap.sh (--command | --module) OUTPUT.wasm [TRUSTED_COMMAND.wasm]' >&2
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
  bash "$repo/tools/seed.sh" "$work/seed.wasm" >/dev/null
fi

# Grant only a snapshot of the sources to the seed and each successive command.
mkdir "$work"/{source,source/compiler,source/std}
cp -- "$repo"/compiler/*.dx "$work/source/compiler/"
cp -- "$repo"/std/*.dx "$work/source/std/"
cd "$work/source"
run=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=536870912 --dir .)
command_build() {
  "${run[@]}" "$1" --std --entry "$2" "$3" </dev/null > "$4"
}
if [[ -n $mode ]]; then
  if [[ $mode == --command ]]; then
    command_build ../seed.wasm compiler/lookup.dx build ../artifact.wasm
  else
    command_build ../seed.wasm compiler/adapter.dx module ../artifact.wasm
  fi
  # Validate and inspect the interface without executing the new compiler.
  wasm-tools validate ../artifact.wasm
  wasm-tools print --skeleton ../artifact.wasm > ../interface
  if [[ $mode == --command ]]; then
    grep -q '^  (export "_start" (func ' ../interface ||
      { echo 'Expected a WASI compiler command' >&2; exit 1; }
  elif grep -q '^  (import ' ../interface ||
       ! grep -q '^  (export "build-command" (func ' ../interface ||
       ! grep -q '^  (export "compile-module" (func ' ../interface; then
    echo 'Expected an import-free compiler module' >&2
    exit 1
  fi
  link ../artifact.wasm "$out"
  exit 0
fi

mkdir ../output tools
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
