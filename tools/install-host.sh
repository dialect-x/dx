#!/usr/bin/env bash
# Installs the pinned host tools in a private staging directory before dX can run.
set -euCo pipefail
unset CDPATH
export LC_ALL=C
usage() {
  echo 'Usage: bash tools/install-host.sh {runtime|native|sdk} DESTINATION CACHE [--offline | --from DIR]' >&2
  exit 2
}
case ${1-} in runtime|native|sdk) mode=$1 ;; *) usage ;; esac
(( $# >= 3 )) && [[ -n $2 && -n $3 ]] || usage
destination=$2 cache=$3
shift 3
source_dir='' offline=false
if (( $# == 1 )) && [[ $1 == --offline ]]; then offline=true
elif (( $# == 2 )) && [[ $1 == --from && -d $2 ]]; then source_dir=$2
elif (( $# )); then usage
fi
case "$(uname -s) $(uname -m)" in
  'Linux x86_64') target=x86_64-linux ;;
  'Linux aarch64'|'Linux arm64') target=aarch64-linux ;;
  'Darwin arm64') target=aarch64-macos ;;
  *) echo 'Managed tools require Linux amd64, Linux ARM64 or Apple Silicon macOS.' >&2; exit 1 ;;
esac
if [[ $target == *-macos ]]; then checksum=(shasum -a 256); shared=dylib
else checksum=(sha256sum); shared=so
fi
tools=$(cd -P -- "$(dirname -- "$0")" && pwd)
mkdir -- "$destination"
mkdir -p -- "$cache"
work=$(mktemp -d "$cache/.host-XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT

# Verify a private copy on every path, including reuse from this prefix.
prepare_archive() {
  local file=$1 expected=$2 url=$3 digest='' staged=$work/$1
  if [[ -n $source_dir ]]; then
    [[ -f $source_dir/$file ]] || { echo "Missing host archive: $source_dir/$file" >&2; exit 1; }
    cat < "$source_dir/$file" > "$staged"
  elif [[ -f $cache/$file ]]; then
    cat < "$cache/$file" > "$staged"
    digest=$("${checksum[@]}" < "$staged")
    if [[ ${digest%% *} == "$expected" ]]; then return 0; fi
    rm -- "$staged"
  fi
  if [[ -z $source_dir ]]; then
    if $offline; then
      echo "Need a verified $file for offline installation. Use --tools-from DIR." >&2
      exit 1
    fi
    echo "Downloading $file for dX." >&2
    curl -q --proto '=https' --proto-redir '=https' -fsSL --retry 3 --retry-all-errors \
      --connect-timeout 20 --max-time 120 "$url" -o "$staged"
  fi
  digest=$("${checksum[@]}" < "$staged")
  [[ ${digest%% *} == "$expected" ]] || { echo "Wrong SHA-256 for $file." >&2; exit 1; }
  # Publish only complete, verified archives on the cache filesystem.
  [[ ! -d $cache/$file ]] || { echo "Invalid archive cache entry: $cache/$file" >&2; exit 1; }
  ln "$staged" "$work/archive"
  mv -f -- "$work/archive" "$cache/$file"
}

# Use the release file name to select its upstream repository and version.
while read -r digest file extra; do
  case $file in
    wasmtime-v*-"$target".tar.xz) name=wasmtime ;;
    wasmtime-v*-"$target"-c-api.tar.xz) name=sdk ;;
    wasm-tools-*-"$target".tar.gz) name=wasm-tools ;;
    *) continue ;;
  esac
  case $mode/$name in runtime/wasmtime|native/*|sdk/sdk) ;; *) continue ;; esac
  [[ $digest =~ ^[a-f0-9]{64}$ && -z $extra && $file != */* ]] || exit 1
  if [[ $name == wasm-tools ]]; then
    project=wasm-tools version=v${file#wasm-tools-}
  else project=wasmtime version=${file#wasmtime-}
  fi
  version=${version%%-*}
  [[ $version =~ ^v[0-9]+[.][0-9]+[.][0-9]+$ ]] || exit 1
  prepare_archive "$file" "$digest" "https://github.com/bytecodealliance/$project/releases/download/$version/$file"
  if [[ $name == sdk ]]; then
    mkdir "$destination/sdk"
    stem=${file%.tar.*}
    tar -xf "$work/$file" --strip-components=1 -C "$destination/sdk" "$stem/include" "$stem/lib" "$stem/LICENSE"
  else
    mkdir -p "$destination/bin"
    tar -xf "$work/$file" --strip-components=1 -C "$destination/bin" "${file%.tar.*}/$name"
  fi
done < "$tools/host-downloads.txt"

# Link identical large files only after comparing them with newly verified bytes.
# Each installation prefix supplies its own previous tools, never another project's cache.
previous=${DX_PREVIOUS_HOST-}
for relative in bin/wasmtime bin/wasm-tools sdk/lib/libwasmtime.a "sdk/lib/libwasmtime.$shared"; do
  fresh=$destination/$relative
  [[ -f $fresh ]] || continue
  chmod a-w "$fresh"
  if [[ -n $previous && -f $previous/$relative && ! -L $previous/$relative &&
        ( ! -x $fresh || -x $previous/$relative ) ]] && ln "$previous/$relative" "$work/previous" 2>/dev/null; then
    if cmp -s "$work/previous" "$fresh"; then
      mv -f -- "$work/previous" "$fresh"
    else rm -f -- "$work/previous"
    fi
  fi
done

if [[ $mode != sdk ]]; then "$destination/bin/wasmtime" --version >/dev/null; fi
if [[ $mode == native ]]; then "$destination/bin/wasm-tools" --version >/dev/null; fi
if [[ $mode != runtime ]]; then
  [[ -f $destination/sdk/include/wasmtime.h && -f $destination/sdk/lib/libwasmtime.a &&
     -f $destination/sdk/lib/libwasmtime.$shared ]] || { echo 'Incomplete Wasmtime C API SDK.' >&2; exit 1; }
fi
printf '%s\n' "$mode" > "$destination/mode"
