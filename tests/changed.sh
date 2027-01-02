#!/usr/bin/env bash
# Runs checkout suites whose verified inputs may differ from a Git revision.
set -euCo pipefail
unset CDPATH
cd "$(dirname "$0")/.."
compiler= list=no limit= mode=--affected
if [[ ${1-} == --compiler && -f ${2-} ]]; then compiler=$2; shift 2; fi
if [[ ${1-} == --jobs && ${2-} =~ ^[1-9][0-9]{0,3}$ ]]; then limit=$2; shift 2; fi
if [[ ${1-} == --explain ]]; then mode=--explain-affected; shift; fi
if [[ ${1-} == --list ]]; then list=yes; shift; fi
if (( $# > 1 )) || [[ ${1-} == -* ]]; then
  echo 'Usage: tests/changed.sh [--compiler FILE.wasm] [--jobs N] [--explain] [--list] [BASE]' >&2
  exit 2
fi
base=$(git rev-parse --verify "${1-HEAD}^{commit}")
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-changed.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
unset DX_COMPILER
git diff --no-renames --name-only -z "$base" -- >"$work/changes"
git ls-files --others --exclude-standard -z >>"$work/changes"
if [[ -f tools/bootstrap.sh && -x lib/test-host ]]; then
  tools/test-host.sh --check || tools/test-host.sh --refresh
fi
walker=lib/test-files.wasm
reader=lib/test-record.wasm
portable=no
if [[ -f tools/bootstrap.sh && ! -e lib/test-host ]]; then
  portable=yes
  # Discovery must still work while the checkout compiler is being edited.
  walker=$work/test-files.wasm
  ./dx build --compiler lib/dx.wasm tools/test-files.dx -o "$walker"
elif [[ ! -f $walker || ! -f $reader ]]; then
  echo 'Run tools/test-host.sh to install the checkout test helpers.' >&2
  exit 1
fi
runner=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y)
"${runner[@]}" --dir "$PWD::root0" "$walker" "$PWD" "" ./ >"$work/files"
mapfile -d '' -t files <"$work/files"
(( ${#files[@]} > 1 )) || { echo 'No checkout suites discovered' >&2; exit 1; }
cache=${DX_CACHE_DIR:-$PWD/_build}/dx-tests-v4
all=no
reason=
while IFS= read -r -d '' path; do
  case $path in
    *.test.dx) ;;
    compiler/*|tools/test-*|tools/compile-host.sh|dx|lib/*|tests/changed.sh) all=yes; printf -v reason "shared input %q" "$path"; break ;;
  esac
done <"$work/changes"
if [[ $all == no && ( ! -d $cache || -L $cache ) ]]; then
  all=yes
  reason="no usable listing cache"
fi
if [[ $mode == --explain-affected && $all == yes ]]; then
  printf 'All suites: %s\n' "$reason" >&2
fi
# A complete preview needs discovery only, even while the edited compiler cannot build.
if [[ -z $compiler && ( $list == no || $all == no ) ]]; then
  compiler=$work/dx.wasm
  ./dx build --compiler lib/dx.wasm compiler/lookup.dx -o "$compiler"
fi
selected=("${files[@]:1}")
if [[ $all == no ]]; then
  if [[ $portable == yes ]]; then
    reader=$work/test-record.wasm
    ./dx build --compiler lib/dx.wasm compiler/test-record.dx -o "$reader"
  fi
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
      "$reader" "$mode" "$PWD" "$PWD/std" "${digest%% *}" "${roots[@]}" >"$work/part-$first"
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
    while IFS= read -r -d '' path; do
      cause=
      if [[ $mode == --explain-affected ]]; then
        IFS= read -r -d '' cause || { echo 'Missing selection reason' >&2; exit 1; }
      fi
      picked[$path]=$cause
    done <"$part"
  done
  selected=()
  for file in "${files[@]:1}"; do
    [[ ${picked[$file]+x} ]] || continue
    selected+=("$file")
    if [[ $mode == --explain-affected ]]; then
      cause=${picked[$file]}
      if [[ -n $cause ]]; then
        printf '%q: changed input %q\n' "$file" "${cause#"$PWD"/}" >&2
      else
        printf '%q: missing or stale listing\n' "$file" >&2
      fi
    fi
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
    if [[ $portable == no && ! -e $dir/lib.dx && ! -L $dir/lib.dx ]]; then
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
    # The portable runner and library suites publish listings during discovery.
    jobs=(--jobs 1)
  fi
  ./dx test --compiler "$compiler" "${jobs[@]}" -- "${selected[@]}"
fi
