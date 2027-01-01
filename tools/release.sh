#!/usr/bin/env bash
set -euC -o pipefail
unset CDPATH
if [[ $# != 2 ]]; then
  echo 'Usage: tools/release.sh COMPILER.wasm NEW_DIRECTORY' >&2
  exit 2
fi
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
source "$repo/tools/scratch.sh"
work=$(scratch_directory release)
trap 'rm -rf -- "$work"' EXIT
cp -- "$1" "$work/dx.wasm"
bash "$repo/tools/distribute.sh" "$work/dx.wasm" "$work/dx-tools"
# Normalize timestamps, ownership and permissions across clean builds.
tar -C "$work" --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner \
  --mode='u+rwX,go+rX,go-w' -cf - dx-tools | gzip -n > "$work/dx-tools.tar.gz"
mkdir -- "$2"
cp -- "$work/dx.wasm" "$work/dx-tools.tar.gz" "$2/"
(
  cd -- "$2"
  sha256sum dx.wasm > dx.wasm.sha256
  sha256sum dx-tools.tar.gz > dx-tools.tar.gz.sha256
)
