#!/usr/bin/env bash
# Adds the tested editor files to a release directory or compares an independent build.
set -euCo pipefail
unset CDPATH
check=
if [[ ${1-} == --check ]]; then check=1; shift; fi
if [[ $# != 1 || ! -d $1 ]]; then
  echo 'Usage: bash plugins/vscode/release.sh [--check] RELEASE_DIRECTORY' >&2
  exit 2
fi
release=$(cd -P -- "$1" && pwd)
cd -P -- "${BASH_SOURCE[0]%/*}"
files=(dx-lsp.tar.gz dx.vsix)
if [[ -z $check ]]; then
  for file in "${files[@]}"; do
    for path in "$release/$file"{,.sha256}; do
      if [[ -e $path || -L $path ]]; then echo "Already exists: $path" >&2; exit 1; fi
    done
  done
fi
npm run package
if [[ -n $check ]]; then
  for file in "${files[@]}"; do
    cmp "$file" "$release/$file"
    sha256sum "$file" | cmp - "$release/$file.sha256"
  done
  echo 'Reproduced the VSIX, language server and both checksums'
else
  stage=$(mktemp -d "$release/.editor-XXXXXXXX")
  trap 'rm -rf -- "$stage"' EXIT
  for file in "${files[@]}"; do
    cp -- "$file" "$stage/"
    sha256sum "$file" > "$stage/$file.sha256"
  done
  # Publish only complete files and leave any concurrent output untouched.
  for file in "$stage"/*; do ln -T -- "$file" "$release/${file##*/}"; done
fi
