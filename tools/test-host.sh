#!/usr/bin/env bash
# Builds the native test engine, test reporters and checkout display helpers.
set -euCo pipefail
unset CDPATH
[[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]] || { echo 'The test host requires Linux amd64.' >&2; exit 2; }
# Follow the launcher's choice when Wasmtime cannot use its cache directory.
wasmtime_cache=()
if [[ ${DX_WASMTIME_CACHE-} == 0 ]]; then wasmtime_cache=(-C cache=n); fi
host_inputs() {
  sha256sum tools/{test-host.sh,compile-host.sh,test-host.c,compiler-worker.h,command-engine.h,scalar-host.h,scalar-options.txt}
}
# Identify the large local executable by inode and change time as well as size.
host_identity() {
  stat -Lc '%d:%i:%s:%z' lib/test-host
}
# Include the paths in the digest so a missing dependency invalidates the stamp.
helper_inputs() (
  cd -- "$root" || exit 1
  export LC_ALL=C
  host_inputs || exit 1
  printf 'inputs %s\n' "$*"
  sha256sum -- "$@" | sha256sum
)
# Compile with the seed and verify its exact import closure before publishing any helper.
build_helper() (
  cd -- "$root"
  export LC_ALL=C
  local dir=$1 name=$2 file actual
  local -a proof paths args=(wasmtime run ${wasmtime_cache[@]+"${wasmtime_cache[@]}"} -W gc=y,function-references=y,tail-call=y,exceptions=y
    --dir "$root/$1::." --dir "$root/std::std" "$lib/dx.wasm" --std-preopen --entry "$2.dx")
  if [[ -z $before ]]; then
    "${args[@]}" build </dev/null >"$work/$name.wasm"
    return
  fi
  if ! "${args[@]}" build-inputs -- --proof "$dir" . "$seed" \
      </dev/null >"$work/$name.wasm" 2>"$work/$name.inputs"; then
    cat "$work/$name.inputs" >&2
    return 1
  fi
  mapfile -t proof <"$work/$name.inputs"
  [[ ${proof[0]-} == 'dx-run-v1 '* && ${proof[1]-} =~ ^[0-9a-f]{64}$ ]] || {
    echo "Missing input proof for $name" >&2
    return 1
  }
  paths=(lib/dx.wasm "$dir/$name.dx")
  for file in "${proof[@]:2}"; do
    [[ $file =~ ^(std/)?[a-z0-9_-]+\.dx$ ]] || return 1
    if [[ $file == std/* ]]; then paths+=("./$file"); else paths+=("$dir/$file"); fi
  done
  sha256sum - "${paths[@]}" <"$work/$name.wasm" >"$work/$name.sums"
  actual=$(sha256sum <"$work/$name.sums")
  [[ ${actual%% *} == "${proof[1]}" ]] || { echo "Changed inputs for $name" >&2; return 1; }
  # Drop only the output and seed lines from the verified source list.
  tail -n +3 "$work/$name.sums" >>"$work/sources"
)
# A checkout supplies the display sources, while a distribution already ships their matched binaries.
build_displays() (
  cd -- "$root"
  export LC_ALL=C
  local name previous=
  local -a entries=() modules=()
  while IFS= read -r name; do
    [[ $name =~ ^[a-z][a-z0-9-]*$ && $previous < $name ]] || { echo 'Invalid evaluation helper list' >&2; exit 1; }
    previous=$name
    entries+=("eval-$name.dx")
    modules+=("eval-$name.wasm")
  done <tools/eval-helpers.txt
  [[ -z $name && -n $previous ]] || { echo 'Invalid evaluation helper list' >&2; exit 1; }
  local -a engine=(wasmtime run ${wasmtime_cache[@]+"${wasmtime_cache[@]}"} -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=33554432)
  local -a build=("${engine[@]}" --dir "$root/tools::." --dir "$root/std::std" lib/dx.wasm --std-preopen)
  mkdir "$work/displays"
  "${build[@]}" --entry unpack-builds.dx build </dev/null >"$work/unpack.wasm"
  "${build[@]}" --entry "${entries[0]}" build -- --batch "${entries[@]:1}" </dev/null |
    "${engine[@]}" --dir "$work/displays" "$work/unpack.wasm" "${modules[@]}"
)
outputs() (
  cd -- "$root" || exit 1
  export LC_ALL=C
  sha256sum lib/test-{files,record,output}.wasm || exit 1
  host_identity
)
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
stamp=$root/lib/test-host.inputs
protocol=$root/lib/test-host.eval
# Match the selected compiler by contents and the Wasmtime executable by file identity.
eval_identity() {
  local engine
  engine=$(type -P wasmtime) && [[ $(type -t wasmtime) == file ]] &&
    stat -Lc '%d:%i:%s:%z' -- "$engine" && sha256sum <"$1"
}
# Use a private blank line without imports or grants before consuming any caller input.
eval_probe() {
  local reply
  # Use the evaluation worker's initial heap so Wasmtime can reuse the compiled command.
  reply=$(wasmtime run ${wasmtime_cache[@]+"${wasmtime_cache[@]}"} -W gc=y,function-references=y,tail-call=y,exceptions=y \
    -O gc-heap-initial-size=33554432 "$1" eval-once -- --lines <<<'' 2>/dev/null) &&
    [[ $reply == skip ]]
}
if [[ ${1-} == --check-eval ]]; then
  # Evaluation uses the native executable without the test reporters.
  [[ -f $stamp && ! -L $stamp ]]
  (
    cd -- "$root"
    export LC_ALL=C
    sources=$(host_inputs)
    identity=$(host_identity)
    [[ $(<"$stamp") == "$sources"$'\n'*$'\n'"$identity" ]]
  )
  if [[ -n ${2-} ]]; then
    if [[ ! -f $protocol || -L $protocol ]] || ! key=$(eval_identity "$2") || [[ $(<"$protocol") != "$key" ]]; then
      # Distinguish an incompatible compiler from an outdated executable so the caller probes only once.
      eval_probe "$2" || exit 3
    fi
  fi
  exit
fi
if [[ ${1-} == --check ]]; then
  [[ -f $stamp && ! -L $stamp ]]
  saved=$(<"$stamp")
  read -r -a files <<< "${saved#*$'\ninputs '}"
  [[ ${files[*]} =~ ^((\./std|tools|compiler)/[a-z0-9_-]+\.dx( |$))+$ ]] || exit 1
  current=$(helper_inputs "${files[@]}" && outputs)
  [[ $current == "$saved" ]]
  exit
fi
host=test-host before=
if [[ -f $root/tools/bootstrap.sh ]]; then
  before=$(cd -- "$root" && LC_ALL=C host_inputs)
  seed=$(cd -- "$root" && sha256sum lib/dx.wasm)
fi
if [[ ${1-} == --install && -z $before ]]; then
  # The release archive already contains the helpers built with its compiler.
  for helper in test-files test-output test-record; do
    file=$root/lib/$helper.wasm
    if [[ ! -f $file || ! -s $file || -L $file ]]; then
      echo "Missing packaged test helper: lib/$helper.wasm" >&2
      exit 1
    fi
  done
  source "$root/tools/compile-host.sh" --bundled
elif [[ ${1-} == --refresh && -n $before ]] && "$root/tools/test-host.sh" --check-eval; then
  # Only the Wasm helpers changed, so keep the executable and verify it again before recording it.
  identity=$(cd "$root" && LC_ALL=C host_identity)
  source "$root/tools/compile-host.sh" --helpers
  [[ $identity == "$(cd "$root" && LC_ALL=C host_identity)" ]]
  "$root/tools/test-host.sh" --check-eval
else
  source "$root/tools/compile-host.sh" --full
fi
if [[ -n $before ]]; then
  # Compare the combined stamp with the exact sources used for all three builds.
  LC_ALL=C sort -k2,2 "$work/sources" | uniq >"$work/unique"
  mapfile -t files < <(cut -c67- "$work/unique")
  helper_inputs "${files[@]}" >"$work/inputs"
  expected=$(sha256sum <"$work/unique")
  [[ $(<"$work/inputs") == "$before"$'\ninputs '"${files[*]}"$'\n'"$expected" ]]
  outputs >>"$work/inputs"
  # Only record a positive result for a stable seed and engine.
  if key=$(eval_identity "$lib/dx.wasm") && eval_probe "$lib/dx.wasm" &&
     after=$(eval_identity "$lib/dx.wasm") && [[ $key == "$after" ]]; then
    printf '%s\n' "$key" >"$work/eval"
  else
    : >"$work/eval"
  fi
  for module in "$work"/displays/eval-*.wasm; do
    mv -T -- "$module" "$lib/${module##*/}"
  done
  mv -T -- "$work/eval" "$protocol"
  mv -T -- "$work/inputs" "$stamp"
fi
