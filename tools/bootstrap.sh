#!/usr/bin/env bash
# Builds one artifact, publishes a verified bootstrap or checks an extracted release.
set -euCo pipefail
mode=
package=
cached=
case ${1-} in
  --command|--module) mode=$1; shift ;;
  --cached-command) cached=1; mode=--command; shift ;;
  --check-package) package=1; shift ;;
esac
usage() {
  echo 'Usage: tools/bootstrap.sh [NEW_DIRECTORY [TRUSTED_COMMAND.wasm]]' >&2
  echo '       tools/bootstrap.sh --check-package DX_TOOLS_DIRECTORY [TRUSTED_COMMAND.wasm]' >&2
  echo '       tools/bootstrap.sh --cached-command OUTPUT.wasm TRUSTED_COMMAND.wasm' >&2
  echo '       tools/bootstrap.sh (--command | --module) OUTPUT.wasm [TRUSTED_COMMAND.wasm | --from-adapter ADAPTER.wasm DRIVER.wasm]' >&2
  exit 2
}
if [[ ${1-lib} == '' || ${1-} == --* || ( -n $mode$package && $# == 0 ) ]]; then usage; fi
if [[ -n $cached && $# != 2 ]]; then usage; fi
from_adapter=
if [[ ${2-} == --from-adapter ]]; then
  from_adapter=1
  [[ -n $mode && $# == 4 && -n ${3-} && -n ${4-} ]] || usage
elif (( $# > 2 )) || [[ ${2-seed} == '' || ${2-} == --* ]]; then usage
fi
repo=$(cd -P -- "${BASH_SOURCE[0]%/*}/.." && pwd)
out=${1-"$repo/lib"}
[[ $out == /* ]] || out=$PWD/$out
umask 077
if [[ -n $package ]]; then
  if [[ ! -f $out/lib/dx.wasm || ! -f $out/tools/eval-helpers.txt ]]; then
    echo "Expected an extracted dX toolchain in $out" >&2
    exit 1
  fi
  # A recursive diff can follow a link to identical bytes or block on a pipe.
  special=$(find "$out" ! -type f ! -type d -print)
  if [[ -n $special ]]; then
    echo "Expected only regular files and directories in $out" >&2
    exit 1
  fi
  if [[ ! -f $out/dx || ! -x $out/dx ]]; then
    echo "Expected an executable launcher at $out/dx" >&2
    exit 1
  fi
  source "$repo/tools/scratch.sh"
  work=$(scratch_directory package)
else
  if [[ -e $out || -L $out ]]; then echo "Output already exists: $out" >&2; exit 1; fi
  work=$(mktemp -d "${out%/*}/.bootstrap-XXXXXXXX")
fi
trap 'rm -rf -- "$work"' EXIT

# Hash the compiler while the other worker reads the seed and standard library.
# Wait for both workers before emitting the original seed, compiler and library order.
checkout_inputs() (
  local compiler line failed=
  export LC_ALL=C
  cd "$1" || exit 1
  "${sum[@]}" compiler/*.dx >| "$work/compiler.sums" & compiler=$!
  "${sum[@]}" - std/*.dx >| "$work/standard.sums" || failed=1
  wait "$compiler" || failed=1
  [[ -z $failed ]] || exit 1
  # The seed arrives on stdin but its cache key has always used the name ../seed.wasm.
  {
    IFS= read -r line && [[ $line == *' -' ]] &&
      printf '%s ../seed.wasm\n' "${line% -}" &&
      cat "$work/compiler.sums" -
  } < "$work/standard.sums"
)
# Check the output before using it as a file name or a record.
stream_digest() {
  local digest
  digest=$("${stream_sum[@]}") && [[ ${digest%% *} =~ ^[0-9a-f]{64}$ ]] &&
    printf '%s\n' "${digest%% *}"
}
# Keep the same relative names for the live checkout and the private source snapshot.
checkout_slot() {
  local key
  [[ $cache == /* && ! -L $cache ]] && type -P "${sum[0]}" >/dev/null &&
    key=$(checkout_inputs "$1" | stream_digest) || return 1
  record=$cache/$key.sha256
  image=$cache/$key.wasm
}
restore_command() {
  [[ -f $record && ! -L $record && -f $image && ! -L $image ]] || return 1
  cp -- "$image" "$work/cached.wasm" || return 1
  stream_digest < "$work/cached.wasm" | cmp -s - "$record"
}
save_command() (
  local stage
  mkdir -p -- "$cache" && stage=$(mktemp -d "$cache/.build-XXXXXXXX") || exit 1
  trap 'rm -rf -- "$stage"' EXIT
  cp -- ../artifact.wasm "$stage/command" || exit 1
  stream_digest < "$stage/command" > "$stage/record" || exit 1
  mv -f -- "$stage/command" "$image" && mv -f -- "$stage/record" "$record"
)
if type -P sha256sum >/dev/null; then sum=(sha256sum)
else sum=(shasum -a 256)
fi
if [[ -n $cached ]]; then
  cache=${DX_CACHE_DIR:-$repo/_build}/dx-checkout-v1
  stream_sum=("${sum[@]}")
  if [[ $OSTYPE == darwin* && ${sum[0]} == shasum ]] && type -P openssl >/dev/null; then
    stream_sum=(openssl dgst -sha256 -r)
  fi
  if [[ -d $cache && -f $2 && -r $2 ]] &&
      checkout_slot "$repo" < "$2" && restore_command; then
    link "$work/cached.wasm" "$out"
    exit 0
  fi
fi
if [[ -n $from_adapter ]]; then
  cp -- "$3" "$work/adapter.wasm"
  cp -- "$4" "$work/driver.wasm"
elif (( $# == 2 )); then
  cp -- "$2" "$work/seed.wasm"
else
  bash "$repo/tools/seed.sh" "$work/seed.wasm" >/dev/null
fi
# Only a build needs private copies of the sources.
mkdir "$work"/{source,source/compiler,source/std}
cd "$work/source"
cp -- "$repo"/compiler/*.dx compiler/
cp -- "$repo"/std/*.dx std/
features=gc=y,function-references=y,tail-call=y,exceptions=y
run=(wasmtime run -W "$features" -O gc-heap-initial-size=536870912 --dir .)
if [[ $OSTYPE == darwin* ]]; then run+=(-C native-unwind-info=n); fi
command_build() {
  "${run[@]}" "$1" --std --entry "$2" "$3" </dev/null > "$4"
}
# The v0.25.0 pin predates source exports.
# Build the new reader once from the preceding spelling of the compiler and standard library.
# Only the temporary copy uses that spelling and the normal builds still read the original files.
command=../seed.wasm
# A trusted command that already reads source exports also works on a minimal PATH.
if [[ -z $from_adapter ]] && type -P "${sum[0]}" >/dev/null; then
  digest=$("${sum[@]}" < ../seed.wasm)
  if [[ ${digest%% *} == e9bdf0e695ebb5eed272dea82893846dc4c801002e11db0c9a3b3939f5f48f60 ]]; then
    mkdir ../legacy ../legacy/compiler ../legacy/std
    for file in compiler/*.dx std/*.dx; do
      sed -E '
        /^\(fn main /b
        s@^\((fn|struct|enum|type/alias|trait|global|array/type|fn/type|cont/type|passive-elements) @(\1/private @
        s@^\(export/type @(type/alias @
        s@^\(export/([a-z/-]+) @(\1 @
      ' "$file" > "../legacy/$file"
    done
    command=../reader-seed.wasm
    (cd ../legacy && command_build ../seed.wasm compiler/lookup.dx build "$command")
  fi
fi
# Pass the same source list to the dX driver for single builds and self-hosting checks.
adapter_build() {
  "${run[@]}" --preload "adapter=$1" "$2" "$3" compiler/*.dx std/*.dx </dev/null > "$4"
}
# The driver needs build-files even when the adapter also serves JavaScript hosts.
driver_interface() {
  ! grep -q '^  (import ' "$1" && grep -q '^  (export "build-files" (func ' "$1"
}
if [[ -n $mode ]]; then
  if [[ $mode == --command ]]; then entry=compiler/lookup.dx; query=build
  else entry=compiler/adapter.dx; query=module
  fi
  if [[ -n $from_adapter ]]; then
    type -P wasm-tools >/dev/null || { echo 'Adapter seeds require wasm-tools' >&2; exit 1; }
    wasm-tools print --skeleton ../adapter.wasm > ../seed-interface
    if ! driver_interface ../seed-interface; then
      echo 'Expected an import-free adapter with a build-files export' >&2
      exit 1
    fi
    adapter_build ../adapter.wasm ../driver.wasm "$entry" ../artifact.wasm
  else
    command_build "$command" "$entry" "$query" ../artifact.wasm
  fi
  # Validate and inspect the interface without executing the new compiler.
  kind=other
  if type -P wasm-tools >/dev/null; then
    wasm-tools validate ../artifact.wasm
    wasm-tools print --skeleton ../artifact.wasm > ../interface
    if grep -q '^  (export "_start" (func ' ../interface; then kind=command
    elif driver_interface ../interface &&
        grep -q '^  (export "build-command" (func ' ../interface &&
        grep -q '^  (export "compile-module" (func ' ../interface; then kind=module
    fi
  else
    # The trusted seed builds the reader, which receives only the new module's bytes.
    mkdir tools
    cp -- "$repo/tools/bootstrap-interface.dx" tools/
    command_build "$command" tools/bootstrap-interface.dx build ../reader.wasm
    kind=$(wasmtime run -W "$features" ../reader.wasm < ../artifact.wasm)
    wasmtime compile -O opt-level=0 -W "$features" -o ../checked.cwasm ../artifact.wasm </dev/null
  fi
  if [[ $kind != "${mode#--}" ]]; then
    if [[ $mode == --command ]]; then echo 'Expected a WASI compiler command' >&2
    else echo 'Expected an import-free compiler module' >&2
    fi
    exit 1
  fi
  # Edits during the lookup must never publish a build under the earlier key.
  if [[ -n $cached ]] && checkout_slot . < ../seed.wasm &&
      [[ ! -d $record && ! -d $image ]]; then
    save_command 2>/dev/null || :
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
cp -- "$repo/tools/unpack-builds.dx" "$repo/tools/bootstrap.dx" "$repo/tools/array-preview.dx" "$repo/tools/constructor-preview.dx" \
  "$repo/tools/value-call.dx" "${helpers[@]}" "$work/source/tools/"
# An older emitter may need one generation before the command reaches a fixed point.
command_build "$command" compiler/lookup.dx build ../first.wasm
command_build ../first.wasm compiler/lookup.dx build ../output/dx.wasm
command_build ../output/dx.wasm compiler/lookup.dx build ../next.wasm
cmp ../output/dx.wasm ../next.wasm
command_build ../output/dx.wasm compiler/adapter.dx module ../output/adapter.wasm
command_build ../output/dx.wasm tools/unpack-builds.dx build ../unpack.wasm
# The driver supplies the first entry even when the manifest has just one helper.
"${run[@]}" ../output/dx.wasm --std --entry tools/bootstrap.dx build -- --batch "${entries[@]}" </dev/null |
  (cd ../output && "${run[@]}" ../unpack.wasm bootstrap.wasm "${outputs[@]}")
# The import-free adapter receives all sources from the dX driver through WasmGC arrays.
for entry in adapter lookup; do
  adapter_build ../output/adapter.wasm ../output/bootstrap.wasm "compiler/$entry.dx" "../$entry.wasm"
done
cmp ../output/adapter.wasm ../adapter.wasm
cmp ../output/dx.wasm ../lookup.wasm
cd "$repo"
if [[ -n $package ]]; then
  # Check the compiler and each helper from the independent bootstrap before rebuilding the entire archive.
  cmp "$work/output/dx.wasm" "$out/lib/dx.wasm"
  cmp "$repo/tools/eval-helpers.txt" "$out/tools/eval-helpers.txt"
  for file in "${outputs[@]}"; do cmp "$work/output/$file" "$out/lib/$file"; done
  bash "$repo/tools/distribute.sh" "$work/output/dx.wasm" "$work/dx-tools"
  diff -rq "$work/dx-tools" "$out"
  echo "Reproduced both compilers, ${#outputs[@]} evaluation helpers and the extracted toolchain"
  exit 0
fi
if [[ $OSTYPE == darwin* ]]; then
  # Reserve the new directory before renaming so a concurrent build cannot claim it.
  # BSD mv would nest the staged files inside an existing directory.
  perl -e '
    my ($source, $out) = @ARGV;
    mkdir $out, 0700 or die "Cannot create $out: $!\n";
    unless (rename $source, $out) {
      my $reason = $!;
      rmdir $out;
      die "Cannot publish $out: $reason\n";
    }
  ' -- "$work/output" "$out"
else
  mv -Tn -- "$work/output" "$out"
fi
if [[ -d $work/output ]]; then echo "Output already exists: $out" >&2; exit 1; fi
echo "Reproduced dx.wasm and adapter.wasm in $out"
