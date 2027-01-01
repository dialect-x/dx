#!/usr/bin/env bash
set -euC -o pipefail
unset CDPATH
jobs=1
if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 && $(nproc 2>/dev/null || echo 1) -gt 1 ]]; then jobs=2; fi
if [[ ${1-} == --jobs && ${2-} =~ ^[12]$ ]]; then jobs=$2; shift 2; fi
from_seed=false
if [[ ${1-} == --from-seed ]]; then from_seed=true; shift; fi
if [[ $# != 1 && ( $# != 2 || ${2-} != --native ) ]]; then
  echo 'Usage: tests/release.sh [--jobs 1|2] [--from-seed] RELEASE_DIRECTORY [--native]' >&2
  exit 2
fi
tests=$(cd -- "$(dirname -- "$0")" && pwd)
release=$(cd -- "$1" && pwd)
source "$tests/../tools/scratch.sh"
work=$(scratch_directory release)
installer=
cleanup() {
  if [[ -n $installer ]]; then wait "$installer" || :; fi
  local calls=
  if [[ -s $work/calls ]]; then cat "$work/calls" >&2; calls=1; fi
  rm -rf -- "$work"
  if [[ -n $calls ]]; then exit 1; fi
}
trap cleanup EXIT
# Detect even a failed probe whose caller falls back to another implementation.
if [[ $OSTYPE == darwin* || ( $OSTYPE == linux* && $BASH_VERSINFO -ge 5 &&
    ( $HOSTTYPE == x86_64 || $HOSTTYPE == aarch64 || $HOSTTYPE == arm64 ) ) ]]; then
  cat > "$work/node" <<'BLOCK'
#!/bin/sh
echo "Unexpected invocation: $0 ${1-}" >> "${0%/*}/calls"
exit 45
BLOCK
  chmod +x "$work/node"
  ln -s node "$work/npm"
  ln -s node "$work/npx"
  export PATH="$work:$PATH"
fi
bash "$tests/../tools/check-release.sh" --local "$release"
bash "$tests/release-downloads.sh" "$release"
bash "$tests/seed.sh" "$release/dx.wasm"
install=("$@")
if $from_seed; then
  read -r version _ < "$tests/../tools/seed.txt"
  [[ $version =~ ^v[0-9]+[.][0-9]+[.][0-9]+$ ]] || exit 1
  curl -q --proto '=https' --proto-redir '=https' -fsSL --retry 2 --max-time 60 \
    "https://github.com/dialect-x/dx/releases/download/$version/dx-tools.tar.gz" > "$work/seed.tar.gz"
  install=(--previous "$work/seed.tar.gz" "$@")
fi
# Both checks read the verified archive and create independent homes and caches.
if (( jobs == 1 )); then
  bash "$tests/install.sh" "${install[@]}"
  bash "$tests/release-project.sh" "$@"
  exit 0
fi
# Use the shorter installer job for the independent cache and suite tests.
(
  bash "$tests/install.sh" "${install[@]}" &&
    bash "$tests/release-project.sh" --cache-tests "$@"
) >"$work/install" 2>"$work/install-error" &
installer=$!
project_status=0
bash "$tests/release-project.sh" --project "$@" >"$work/project" 2>"$work/project-error" || project_status=$?
install_status=0
wait "$installer" || install_status=$?
installer=
cat "$work/install" "$work/project"
cat "$work/install-error" "$work/project-error" >&2
if (( install_status != 0 )); then exit "$install_status"; fi
exit "$project_status"
