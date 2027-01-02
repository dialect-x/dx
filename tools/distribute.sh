#!/usr/bin/env bash
# Packages a trusted standalone compiler, its support modules and the installed source tools.
set -euCo pipefail
unset CDPATH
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
source "$repo/tools/scratch.sh"
work=$(scratch_directory distribute)
trap 'wait; rm -rf -- "$work"' EXIT
out=$work/dx-tools
mkdir -p "$out"/{compiler,lib,std,tools/operation}
skill=plugins/dx-language/skills/dx
mkdir -p "$out/$skill"
cp -- "$repo/$skill/SKILL.md" "$out/$skill/"
cp -- "$1" "$out/lib/dx.wasm"
cp -- "$repo"/{dx,install.sh,LICENSE,unicode-license.txt,AUTHORS.md} "$out/"
cp -- "$repo"/compiler/{cache-record,command-host,test-import,test-input,test-output,test-record}.dx "$out/compiler/"
standard=()
for file in "$repo"/std/*.dx; do
  [[ $file == *.test.dx || ! -f $file || -L $file ]] || standard+=("$file")
done
cp -- "${standard[@]}" "$out/std/"
tools=(
  fetch.sh version.txt host-downloads.txt host-inventory.sh install-host.sh save-install.sh example.sh examples.txt service-run.sh skill.sh doctor.sh
  host-import.dx locate.dx size.dx provider.dx provider-report.dx wit.dx wit-binding.dx recover.dx recovery.dx repository.dx repository-path.dx
  preview.dx repair.dx revision.dx search.dx select.dx selector-cache.dx selector-command.dx source-batch.dx
  scalar-i32.wat scalar-i64.wat scalar-bool.wat scalar-text.wat scalar-host.h scalar-options.txt scalar-exchange.sh scalar-stream.sh eval-helpers.txt
  migrate-exports.dx test-files.dx test-capture.wat test-case.wat test-portable.sh test-host.c test-host.sh compiler-worker.h compile-host.sh
  build-host.c build-host.sh capability-host.c clock-host.h monotonic-clock.wat command-engine.h native-command.c script-host.h process-host.h pipeline-host.h stream-host.h child-host.h terminal-host.h job-host.h tcp-host.h
  command-help.sh portable-session.sh publish-module.sh rename-files.sh component-command.sh eval-command.sh stream.sh test-command.sh dx-completion.bash dx-completion.fish dx-completion.zsh
)
sources=()
for file in "${tools[@]}"; do sources+=("$repo/tools/$file"); done
cp -- "${sources[@]}" "$out/tools/"
mkdir -p "$out/tools/service"
cp -- "$repo/tools/service/cli.dx" "$repo/tools/service/jsonrpc.dx" \
  "$repo/tools/service/lib.dx" "$repo/tools/service/mcp.dx" "$repo/tools/service/rest.dx" \
  "$out/tools/service/"

# Stage the same files an installed launcher can copy.
source "$out/tools/example.sh"
example_inventory install '' "$out"

# Pass the source directory and standard library separately, as for a loose-file build.
run=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=134217728)
if [[ $OSTYPE == darwin* ]]; then run+=(-C native-unwind-info=n); fi
compile_entry() {
  local directory=$1 entry=$2
  shift 2
  if [[ -f $repo/$directory/lib.dx ]]; then set -- --library "$@"; fi
  "${run[@]}" --dir "$repo/$directory::." --dir "$repo/std::std" "$out/lib/dx.wasm" \
    --std-preopen --entry "$entry.dx" "$@" </dev/null
}
compile_entry tools unpack-builds build > "$work/unpack.wasm"

# Check the compiler pair alongside the independent helper batches.
(
  status=0
  {
    compile_entry compiler lookup build -- --batch resident-command.dx |
      "${run[@]}" --dir "$work" "$work/unpack.wasm" lookup.wasm resident-compiler.wasm
  } 2>"$work/lookup-error" || status=$?
  # The decoder writes the first frame before reporting a failure in the second.
  # Only a compiler reproduced from these sources needs a matching companion.
  cmp -s "$work/lookup.wasm" "$out/lib/dx.wasm" || exit 0
  if (( status )); then cat "$work/lookup-error" >&2; exit "$status"; fi
  mv -- "$work/resident-compiler.wasm" "$out/lib/"
  for image in dx resident-compiler; do
    if type -P sha256sum >/dev/null; then digest=$(sha256sum <"$out/lib/$image.wasm")
    else digest=$(shasum -a 256 <"$out/lib/$image.wasm")
    fi
    printf '%s\n' "${digest%% *}"
  done >"$out/lib/resident-compiler.sha256"
) &
companion=$!

compile_entry compiler target-entry build -- --batch dependency-report.dx fetch.dx test-wrapper.dx test-output.dx test-record.dx |
  "${run[@]}" --dir "$out/lib" "$work/unpack.wasm" \
    target-entry.wasm dependency-report.wasm fetch.wasm test-wrapper.wasm test-output.wasm test-record.wasm
compile_entry support check-flow build -- --batch help.dx operation.dx |
  "${run[@]}" --dir "$out/lib" "$work/unpack.wasm" check-flow.wasm help.wasm operation.wasm
"${run[@]}" --dir "$out/tools/operation" --dir "$repo/tools/builtin" "$out/lib/operation.wasm" || exit 1
rm -- "$out/lib/operation.wasm"
compile_entry support/vendor/analysis check build > "$out/lib/lint.wasm"

entries=(project.dx test-files.dx session-line.dx component-input.dx component-report.dx recover.dx select.dx lint-files.dx search.dx trace.dx mapped.dx)
outputs=(preview.wasm project.wasm test-files.wasm session-line.wasm component-input.wasm component-report.wasm recover.wasm select.wasm lint-files.wasm search.wasm trace.wasm mapped.wasm)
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

wait "$companion"

# Claim the destination exclusively after every build has succeeded.
mkdir -- "$destination"
if ! cp -R -- "$out/." "$destination/"; then
  rm -rf -- "$destination"
  exit 1
fi
