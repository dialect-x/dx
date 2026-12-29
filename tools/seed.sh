#!/usr/bin/env bash
# Installs a verified compiler without replacing an existing destination.
set -euCo pipefail
repo=$(cd -P -- "${BASH_SOURCE[0]%/*}/.." && pwd)
latest=
if [[ ${1-} == --latest ]]; then latest=1; shift; fi
out=${1-"$repo/lib/dx.wasm"}
if (( $# > 1 )) || [[ -z $out || $out == -* || ( -n $latest && $# == 0 ) ]]; then
  echo 'Usage: tools/seed.sh [OUTPUT.wasm | --latest OUTPUT.wasm]' >&2
  if [[ $out == --help && $# == 1 && -z $latest ]]; then exit 0; fi
  exit 2
fi
if [[ $out != /* ]]; then out=$PWD/$out; fi
if [[ -e $out || -L $out ]]; then echo "Output already exists: $out" >&2; exit 1; fi
releases=https://github.com/dialect-x/dx/releases
if [[ -n $latest ]]; then
  version=latest
  url=$releases/latest/download/dx.wasm
else
  read -r version digest < "$repo/tools/seed.txt"
  if [[ ! $version =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ || ! $digest =~ ^[0-9a-f]{64}$ ]]; then
    echo 'Invalid compiler pin in tools/seed.txt' >&2
    exit 1
  fi
  url=$releases/download/$version/dx.wasm
fi
umask 077
mkdir -p -- "${out%/*}/"
work=$(mktemp -d "${out%/*}/.seed-XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
curl -fsSL --max-time 30 "$url" > "$work/dx.wasm"
if type -P sha256sum >/dev/null; then actual=$(sha256sum < "$work/dx.wasm")
else actual=$(shasum -a 256 < "$work/dx.wasm")
fi
if [[ -n $latest ]]; then
  curl -fsSL --max-time 30 "$url.sha256" > "$work/checksum"
  if ! printf '%s  dx.wasm\n' "${actual%% *}" | cmp -s - "$work/checksum"; then
    echo 'Compiler seed checksum mismatch for latest release' >&2
    exit 1
  fi
elif [[ ${actual%% *} != "$digest" ]]; then
  echo "Compiler seed checksum mismatch for $version" >&2
  exit 1
fi
# Install a reader for the checkout when the pinned release predates source exports.
# An explicit destination always receives the exact verified release bytes.
if (( $# == 0 )) && [[ $version == v0.25.0 ]]; then
  bash "$repo/tools/bootstrap.sh" --command "$work/checkout.wasm" "$work/dx.wasm"
  link "$work/checkout.wasm" "$out"
  printf 'Installed checkout compiler from dX %s at %s\n' "$version" "$out"
  exit 0
fi
# The link utility fails even if a racing installer created a directory.
link "$work/dx.wasm" "$out"
printf 'Installed dX %s seed at %s\n' "$version" "$out"
