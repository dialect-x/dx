#!/usr/bin/env bash
# Packages a trusted standalone compiler, its support modules and the installed source tools.
set -euCo pipefail
export LC_ALL=C
if (( $# != 2 )) || [[ -z ${1-} || -z ${2-} ]]; then
  echo "Usage: tools/distribute.sh COMPILER.wasm NEW_DIRECTORY" >&2
  exit 2
fi
repo=$(cd -P -- "${BASH_SOURCE[0]%/*}/.." && pwd)
destination=$2
if [[ -e $destination || -L $destination ]]; then
  echo "Output already exists: $destination" >&2
  exit 1
fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
out=$work/dx-tools
mkdir -p "$out"/{compiler,lib,std,tools/operation}
cp -- "$1" "$out/lib/dx.wasm"
cp -- "$repo"/{dx,install.sh,LICENSE,unicode-license.txt,AUTHORS.md} "$out/"
cp -- "$repo"/compiler/{test-import,test-output,test-record}.dx "$out/compiler/"
standard=()
for file in "$repo"/std/*.dx; do
  [[ $file == *.test.dx || ! -f $file || -L $file ]] || standard+=("$file")
done
cp -- "${standard[@]}" "$out/std/"
tools=(
  artifact.mjs build-session.mjs cache-dir.mjs check-session.mjs check-source.mjs compile-evaluator.mjs component.mjs
  documentation.mjs eval.mjs eval-runtime.mjs fetch.sh local-compiler.mjs
  standalone-cache.mjs
  standalone-session.mjs standalone.mjs test-compiler.mjs test-discovery.mjs test-runtime.mjs test.mjs
  transfer.mjs version.txt
  host-import.dx locate.dx size.dx provider.dx provider-report.dx wit.dx wit-binding.dx recover.dx recovery.dx repository.dx repository-path.dx
  preview.dx repair.dx revision.dx search.dx select.dx selector-cache.dx selector-command.dx source-batch.dx
  scalar-i32.wat scalar-i64.wat scalar-bool.wat scalar-text.wat scalar-host.h scalar-options.txt scalar-exchange.sh scalar-stream.sh eval-helpers.txt
  test-files.dx test-capture.wat test-case.wat test-portable.sh test-host.c test-host.sh compiler-worker.h compile-host.sh
  build-host.c build-host.sh capability-host.c clock-host.h command-engine.h native-command.c process-host.h child-host.h tcp-host.h
  command-help.sh portable-session.sh publish-module.sh component-command.sh eval-command.sh stream.sh test-command.sh dx-completion.bash dx-completion.fish dx-completion.zsh
)
sources=()
for file in "${tools[@]}"; do sources+=("$repo/tools/$file"); done
cp -- "${sources[@]}" "$out/tools/"

# Pass the source directory and standard library separately, as for a loose-file build.
run=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=134217728)
compile_entry() {
  local directory=$1 entry=$2
  shift 2
  if [[ -f $repo/$directory/lib.dx ]]; then set -- --library "$@"; fi
  "${run[@]}" --dir "$repo/$directory::." --dir "$repo/std::std" "$out/lib/dx.wasm" \
    --std-preopen --entry "$entry.dx" "$@" </dev/null
}
compile_entry tools unpack-builds build > "$work/unpack.wasm"
compile_entry compiler target-entry build -- --batch dependency-report.dx |
  "${run[@]}" --dir "$out/lib" "$work/unpack.wasm" target-entry.wasm dependency-report.wasm
compile_entry pkg documentation-reader module > "$out/lib/documentation-reader.wasm"
compile_entry tools test-discovery module > "$out/lib/test-discovery.wasm"
compile_entry pkg check-flow build > "$out/lib/check-flow.wasm"
compile_entry pkg/analysis check build > "$out/lib/lint.wasm"
compile_entry pkg help build > "$out/lib/help.wasm"

compile_entry compiler test-wrapper build > "$out/lib/test-wrapper.wasm"
compile_entry compiler test-output build > "$out/lib/test-output.wasm"

# A companion is valid only for a compiler reproduced from these exact sources.
if compile_entry compiler lookup build >"$work/lookup.wasm" 2>"$work/lookup-error" &&
    cmp -s "$work/lookup.wasm" "$out/lib/dx.wasm"; then
  compile_entry compiler resident-command build > "$out/lib/resident-compiler.wasm"
  for image in dx resident-compiler; do
    if type -P sha256sum >/dev/null; then digest=$(sha256sum <"$out/lib/$image.wasm")
    else digest=$(shasum -a 256 <"$out/lib/$image.wasm")
    fi
    printf '%s\n' "${digest%% *}"
  done >"$out/lib/resident-compiler.sha256"
fi

entries=(test-files.dx session-line.dx component-input.dx component-report.dx select.dx lint-files.dx search.dx trace.dx mapped.dx operation-example.dx)
outputs=(preview.wasm test-files.wasm session-line.wasm component-input.wasm component-report.wasm select.wasm lint-files.wasm search.wasm trace.wasm mapped.wasm operation-example.wasm)
previous=
while IFS= read -r name; do
  if [[ ! $name =~ ^[a-z][a-z0-9-]*$ || ! $previous < $name ]]; then
    echo "Invalid evaluation helper list" >&2
    exit 1
  fi
  previous=$name
  entries+=("eval-$name.dx")
  outputs+=("eval-$name.wasm")
done < "$out/tools/eval-helpers.txt"
if [[ -n $name || -z $previous ]]; then
  echo "Invalid evaluation helper list" >&2
  exit 1
fi
compile_entry tools preview build -- --batch "${entries[@]}" |
  "${run[@]}" --dir "$out/lib" "$work/unpack.wasm" "${outputs[@]}"
"${run[@]}" --dir "$out/tools/operation" --dir "$repo/tools/builtin" "$out/lib/operation-example.wasm"
rm -- "$out/lib/operation-example.wasm"

# Claim the destination exclusively after every build has succeeded.
mkdir -- "$destination"
if ! cp -R -- "$out/." "$destination/"; then
  rm -rf -- "$destination"
  exit 1
fi
