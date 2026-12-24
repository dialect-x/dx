#!/usr/bin/env bash
# Runs checkout suites whose verified inputs may differ from a Git revision.
set -euCo pipefail
cd "$(dirname "$0")/.."
compiler= list=no limit=
if [[ ${1-} == --compiler && -f ${2-} ]]; then compiler=$2; shift 2; fi
if [[ ${1-} == --jobs && ${2-} =~ ^[1-9][0-9]{0,3}$ ]]; then limit=$2; shift 2; fi
if [[ ${1-} == --list ]]; then list=yes; shift; fi
if (( $# > 1 )) || [[ ${1-} == -* ]]; then
  echo 'Usage: tests/changed.sh [--compiler FILE.wasm] [--jobs N] [--list] [BASE]' >&2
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
  check_partition() {
    local first=$1 i
    local -a files=()
    for (( i=first; i<${#selected[@]}; i+=workers )); do files+=("${selected[i]}"); done
    {
      cat "$work/changes"
      printf '%s\0' "" "${files[@]}"
    } | "${runner[@]}" --dir "$cache::cache" --dir "$PWD/std::std" "${grants[@]}" \
      lib/test-record.wasm --affected "$PWD" "$PWD/std" "${digest%% *}" "${roots[@]}" >"$work/part-$first"
  }
  # Spread large compiler suites across workers and restore discovery order below.
  workers=$limit
  if [[ -z $workers ]]; then
    workers=$(nproc 2>/dev/null) || workers=1
    (( workers <= 12 )) || workers=12
    chunks=$(( (${#selected[@]} + 31) / 32 ))
    (( workers <= chunks )) || workers=$chunks
  fi
  (( workers <= ${#selected[@]} )) || workers=${#selected[@]}
  pids=() parts=()
  for (( first=0; first<workers; first++ )); do
    check_partition "$first" &
    pids+=("$!")
    parts+=("$work/part-$first")
  done
  status=0
  for pid in "${pids[@]}"; do wait "$pid" || status=$?; done
  if (( status )); then exit "$status"; fi
  declare -A picked=()
  for part in "${parts[@]}"; do
    while IFS= read -r -d '' path; do picked[$path]=1; done <"$part"
  done
  selected=()
  for file in "${files[@]:1}"; do
    if [[ ${picked[$file]+x} ]]; then selected+=("$file"); fi
  done
fi
printf 'Selected %d of %d suites\n' "${#selected[@]}" "$((${#files[@]}-1))" >&2
(( ${#selected[@]} )) || exit 0
if [[ $list == yes ]]; then
  printf '%s\n' "${selected[@]}"
else
  jobs=()
  if [[ -n $limit ]]; then jobs=(--jobs "$limit"); fi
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
