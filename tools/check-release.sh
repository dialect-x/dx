#!/usr/bin/env bash
# Verifies a local package and optionally compares public release downloads with its files.
set -euCo pipefail
unset CDPATH
assets=(dx.wasm dx-tools.tar.gz)
if [[ ${1-} == --with-editor ]]; then
  assets+=(dx-lsp.tar.gz dx.vsix)
  shift
fi
latest=
if [[ ${1-} == --latest ]]; then latest=1; shift; fi
if [[ $# != 2 || ( -n $latest || $1 != --local ) && ! $1 =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
  echo 'Usage: tools/check-release.sh [--with-editor] [--latest] VERSION RELEASE_DIRECTORY' >&2
  echo '       tools/check-release.sh [--with-editor] --local RELEASE_DIRECTORY' >&2
  exit 2
fi
version=$1
release=$(cd -P -- "$2" && pwd)
downloads=()
for file in "${assets[@]}"; do
  downloads+=("$file" "$file.sha256")
  if type -P sha256sum >/dev/null; then digest=$(sha256sum < "$release/$file")
  else digest=$(shasum -a 256 < "$release/$file")
  fi
  if ! printf '%s  %s\n' "${digest%% *}" "$file" | cmp -s - "$release/$file.sha256"; then
    echo "Invalid local checksum for $file" >&2
    exit 1
  fi
done
if ! tar -xOzf "$release/dx-tools.tar.gz" dx-tools/lib/dx.wasm | cmp -s - "$release/dx.wasm"; then
  echo 'The local archive contains a different compiler' >&2
  exit 1
fi
if [[ $version == --local ]]; then
  echo "Verified ${#assets[@]} checksums and the packaged compiler in $release"
  exit 0
fi

parent=${TMPDIR:-/tmp}
if [[ $parent != /* ]]; then parent=$PWD/$parent; fi
work=$(mktemp -d "${parent%/}/dx-download-XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
verify_downloads() {
  local url=https://github.com/dialect-x/dx/releases/$1 target=$work/${1##*/} file
  mkdir "$target"
  for file in "${downloads[@]}"; do
    curl -fsSL --retry 3 --retry-all-errors --max-time 60 -o "$target/$file" "$url/$file"
    if ! cmp -s "$target/$file" "$release/$file"; then
      echo "Unexpected bytes at $url/$file" >&2
      exit 1
    fi
  done
  echo "Verified $url against $release"
}
verify_downloads "download/$version"
if [[ -n $latest ]]; then verify_downloads latest/download; fi
