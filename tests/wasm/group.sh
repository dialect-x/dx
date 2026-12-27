#!/usr/bin/env bash
# Runs a focused group with the same generated sources for either compiler interface.
set -euCo pipefail
group=$1
case $group in
  cli-diagnostics-traits|cli-diagnostics-calls|cli-diagnostics-patterns)
    family=${group#cli-diagnostics-}
    group=cli-diagnostics ;;
  cli-diagnostics) family=names ;;
esac
# Sourced fixtures must not change which compiler interface the helpers use.
readonly kind=$2
selected=$3
helper_root=${4-}
work=$(mktemp -d)
work=$(cd "$work" && pwd -P)
trap 'rm -rf -- "$work"' EXIT
engine=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=134217728)
driver=$selected
if [[ $kind == --adapter ]]; then driver=lib/dx.wasm; fi

# Keep the names in driver order, including a final name without a newline.
read_fixture_names() {
  local line
  fixture_names=()
  while IFS= read -r line || [[ -n $line ]]; do fixture_names+=("$line"); done <"$1"
}

# A scheduler supplies a fresh directory for one compiler selection and removes it after all workers exit.
# Each fixture gets a private copy and standalone invocations need no lock.
build_helper() {
  local name=$1
  shift
  if [[ -z $helper_root ]]; then
    "$@" >"$work/$name.wasm"
    return
  fi
  local file=$helper_root/$kind-$name.wasm
  if [[ ! -f $file ]]; then
    # Propagate a failed build before trying to read the unpublished file on Bash 3.2.
    (
      # Without flock, concurrent builders can each publish a complete module by rename.
      if command -v flock >/dev/null; then flock 8 || exit $?; fi
      if [[ ! -f $file ]]; then
        stage=$(mktemp "$file.XXXXXX") || exit $?
        "$@" >|"$stage" || exit $?
        mv "$stage" "$file"
      fi
    ) 8>>"$file.lock" || return $?
  fi
  cat "$file" >"$work/$name.wasm"
}

driver_bytes() {
  "${engine[@]}" --dir tests/wasm::. --dir std::std "$driver" --std-preopen --entry "$1.dx" "${2-build}"
}
build_driver() {
  driver_bytes "$@" >"$work/${1##*/}.wasm"
}
compile_fixture() {
  if [[ $kind == --adapter ]]; then
    "${engine[@]}" --dir "$work::." --dir std::std --preload "adapter=$selected" "$work/adapter.wasm" "$@"
  else
    "${engine[@]}" --dir "$work::." --dir std::std "$selected" --std-preopen --entry "$1" module
  fi
}

# Keep implicit module exports and declare the same entry points for a command.
export_provider() {
  if [[ $group == "$suite" ]]; then return 0; fi
  local entry=$1 name
  shift
  {
    for name in "$@"; do printf '(export "%s" %s)\n' "$name" "$name"; done
    echo '(fn main [] unit/T ())'
  } >>"$work/$entry.dx"
}

# Compare fresh and resident commands when running the export companion of a module fixture.
compile_provider() {
  local entry=$1
  shift
  if [[ $group != "$suite" ]]; then
    "${engine[@]}" --dir "$work::." --dir std::std "$selected" --std-preopen --entry "$entry.dx" build >"$work/$entry.wasm"
    printf 'build\n' | ./dx build --compiler "$selected" --stdio "$work/$entry.dx" -o "$work/$entry-resident.wasm" |
      grep -Fx '{"ok":true}' >/dev/null
    cmp "$work/$entry.wasm" "$work/$entry-resident.wasm"
  else
    compile_fixture "$entry.dx" "$@" >"$work/$entry.wasm"
  fi
}

# Compile sibling sources with the same compiler and validate every frame before comparison.
compile_batch() {
  local mode=module
  local -a inputs=("${@/%/.dx}") outputs=("${@/%/.wasm}")
  if [[ $group != "$suite" ]]; then mode=build; fi
  if [[ ! -f $work/unpack.wasm ]]; then
    build_helper unpack "${engine[@]}" --dir tools::. --dir std::std "$selected" --std-preopen --entry unpack-builds.dx build
  fi
  "${engine[@]}" --dir "$work::." --dir std::std "$selected" --std-preopen --entry "${inputs[0]}" "$mode" -- --batch "${inputs[@]:1}" |
    "${engine[@]}" --dir "$work::." "$work/unpack.wasm" "${outputs[@]}"
}

reject_fixture() {
  local pattern=$1 status=0
  shift
  compile_fixture "$@" >"$work/$1.out" 2>"$work/$1.err" || status=$?
  if [[ $status != 1 || -s $work/$1.out ]] || ! grep -Eq "$pattern" "$work/$1.err"; then
    cat "$work/$1.err" >&2
    echo "Expected diagnostic matching $pattern for $1" >&2
    exit 1
  fi
  rm "$work/$1.out" "$work/$1.err"
}

build_checker() {
  local source
  for source in "$@"; do cp "tests/wasm/$group/$source" "$work/"; done
  # Some checkers use import syntax newer than the seed that builds the adapter client.
  if [[ $kind == --adapter ]]; then
    cp "tests/wasm/$group/check.dx" "$work/"
    compile_fixture --command check.dx "$@" std/*.dx >"$work/check.wasm"
  else
    build_driver "$group/check"
  fi
}
# Preserve the exact emitted bytes for trap assertions.
binary_module() {
  echo "(module ${2-} binary"
  od -An -v -tx1 "$work/$1.wasm" | sed 's/[[:space:]]//g;/^$/d;s/../\\&/g;s/^/"/;s/$/"/'
  echo ')'
}

run_provider() {
  build_checker "$@"
  cp "tests/wasm/$group/provider.dx" "$work/"
  compile_fixture provider.dx "$@" std/*.dx >"$work/$group.wasm"
  "${engine[@]}" --dir "$work::." --preload "$group=$work/$group.wasm" "$work/check.wasm"
}

build_trace() {
  "${engine[@]}" --dir "$work::." --dir std::std "$driver" --std-preopen --entry trace.dx module >"$work/trace.wasm"
}

build_generated() {
  build_driver "$group/generate"
  "${engine[@]}" --dir "$work::." "$work/generate.wasm"
  build_checker
  build_trace
}

# Command checks reuse the same module fixtures with explicit exports.
suite=$group
if [[ $kind == --compiler ]]; then
  while read -r name scope companion || [[ -n $name ]]; do
    if [[ $scope == module && -n $companion && $companion == "$group" ]]; then
      suite=$name
      break
    fi
  done < tests/wasm-groups.txt
fi
if [[ ! $suite =~ ^[a-z0-9]+(-[a-z0-9]+)*$ || ! -f tests/wasm/$suite/run.sh ]]; then
  echo "Unknown Wasm group $group" >&2
  exit 2
fi
if [[ $kind == --adapter ]]; then build_helper adapter driver_bytes adapter; fi
# Stage the same shared inputs that --changed uses to select consumers.
while read -r -a row; do
  for consumer in "${row[@]:1}"; do
    if [[ $consumer == "$suite" ]]; then cp "${row[0]}" "$work/"; fi
  done
done < tests/wasm/inputs.txt
# Keep cleanup in the parent because a Bash 3.2 EXIT trap can turn an expansion error into success.
(source "tests/wasm/$suite/run.sh")
