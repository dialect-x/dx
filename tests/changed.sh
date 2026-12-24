#!/usr/bin/env bash
# Runs checkout suites whose verified inputs may differ from a Git revision.
set -euCo pipefail
cd "$(dirname "$0")/.."
compiler= list=no
if [[ ${1-} == --compiler && -f ${2-} ]]; then compiler=$2; shift 2; fi
if [[ ${1-} == --list ]]; then list=yes; shift; fi
if (( $# > 1 )) || [[ ${1-} == -* ]]; then
  echo 'Usage: tests/changed.sh [--compiler FILE.wasm] [--list] [BASE]' >&2
  exit 2
fi
base=$(git rev-parse --verify "${1-HEAD}^{commit}")
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
unset DX_COMPILER
git diff --no-renames --name-only -z "$base" -- >"$work/changes"
git ls-files --others --exclude-standard -z >>"$work/changes"
if [[ -f tools/bootstrap.sh && -x lib/test-host ]]; then
  tools/test-host.sh --check || tools/test-host.sh --refresh
fi
if [[ ! -f lib/test-files.wasm || ! -f lib/test-record.wasm ]]; then
  echo 'Run tools/test-host.sh to install the checkout test helpers.' >&2
  exit 1
fi
runner=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y)
"${runner[@]}" --dir "$PWD::root0" lib/test-files.wasm "$PWD" "" ./ >"$work/files"
mapfile -d '' -t files <"$work/files"
(( ${#files[@]} > 1 )) || { echo 'No checkout suites discovered' >&2; exit 1; }
cache=${DX_CACHE_DIR:-$PWD/_build}/dx-tests-v4
all=no
while IFS= read -r -d '' path; do
  case $path in
    *.test.dx) ;;
    compiler/*|tools/test-*|tools/compile-host.sh|dx|lib/*|tests/changed.sh) all=yes; break ;;
  esac
done <"$work/changes"
if [[ ! -d $cache || -L $cache ]]; then all=yes; fi
# A complete preview needs discovery only, even while the edited compiler cannot build.
if [[ -z $compiler && ( $list == no || $all == no ) ]]; then
  compiler=$work/dx.wasm
  ./dx build --compiler lib/dx.wasm compiler/lookup.dx -o "$compiler"
fi
selected=("${files[@]:1}")
if [[ $all == no ]]; then
  # Reuse the listing reader with the same directory grants as dx test.
  roots=() grants=()
  declare -A seen=()
  for file in "${selected[@]}"; do
    dir=$PWD
    if [[ $file == */* ]]; then dir+=/${file%/*}; fi
    if [[ ! ${seen[$dir]+x} ]]; then
      grants+=(--dir "$dir::root${#roots[@]}")
      roots+=("$dir")
      seen[$dir]=1
    fi
  done
  digest=$(sha256sum <"$compiler")
  {
    cat "$work/changes"
    printf '%s\0' "" "${selected[@]}"
  } | "${runner[@]}" --dir "$cache::cache" --dir "$PWD/std::std" "${grants[@]}" \
    lib/test-record.wasm --affected "$PWD" "$PWD/std" "${digest%% *}" "${roots[@]}" >"$work/selected"
  mapfile -d '' -t selected <"$work/selected"
fi
printf 'Selected %d of %d suites\n' "${#selected[@]}" "$((${#files[@]}-1))" >&2
(( ${#selected[@]} )) || exit 0
if [[ $list == yes ]]; then
  printf '%s\n' "${selected[@]}"
else
  jobs=()
  if (( ${#selected[@]} == 1 )); then
    file=${selected[0]}
    dir=.
    if [[ $file == */* ]]; then dir=${file%/*}; fi
    if [[ ! -e $dir/dx.lib && ! -L $dir/dx.lib ]]; then
      # A focused loose run updates its module cache independently of the discovery listing.
      ./dx test --compiler "$compiler" --list -- "$file" >/dev/null 2>"$work/list-error" &
      listing=$!
      status=0
      ./dx test --compiler "$compiler" -- "$file" || status=$?
      if ! wait "$listing" && (( status == 0 )); then
        cat "$work/list-error" >&2
        exit 1
      fi
      exit "$status"
    fi
    # Library suites still need workspace discovery.
    jobs=(--jobs 1)
  fi
  ./dx test --compiler "$compiler" "${jobs[@]}" -- "${selected[@]}"
fi
