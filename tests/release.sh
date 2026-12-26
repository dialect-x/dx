#!/usr/bin/env bash
set -euC -o pipefail
jobs=1
if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 && $(nproc 2>/dev/null || echo 1) -gt 1 ]]; then jobs=2; fi
if [[ ${1-} == --jobs && ${2-} =~ ^[12]$ ]]; then jobs=$2; shift 2; fi
if [[ $# != 1 && ( $# != 2 || ${2-} != --native ) ]]; then
  echo 'Usage: tests/release.sh [--jobs 1|2] RELEASE_DIRECTORY [--native]' >&2
  exit 2
fi
tests=$(cd -- "$(dirname -- "$0")" && pwd)
release=$(cd -- "$1" && pwd)
verify_release() (
  cd -- "$release"
  if [[ $(uname -s) == Darwin ]]; then
    shasum -a 256 -c dx.wasm.sha256 dx-tools.tar.gz.sha256
  else
    sha256sum --check dx.wasm.sha256 dx-tools.tar.gz.sha256
  fi
)
verify_release
bash "$tests/release-downloads.sh" "$release"
bash "$tests/seed.sh" "$release/dx.wasm"
# Exercise the bootstrap argument checks without granting a valid seed.
reject_output() {
  local expected=$1 message
  shift
  if message=$(node "$tests/bootstrap.mjs" missing.wasm "$@" 2>&1); then exit 1; fi
  [[ $message == *"$expected"* ]] || { echo "$message" >&2; exit 1; }
}
reject_output 'Output already exists' --save-command "$release/dx.wasm"
reject_output 'distinct command and adapter' --save-command "$release/dx.wasm" --keep-adapter "$release/./dx.wasm"
reject_output 'Usage:' --commands-only --save-command "$release/dx.wasm"
reject_output 'Usage:' --commands-only --native-wasm
reject_output 'Usage:' --native --native-wasm
reject_output 'Usage:' --mutate
reject_output 'Usage:' --native-wasm --mutate
reject_output 'Usage:' --native --shared-adapter "$release/dx.wasm"
reject_output 'Usage:' --commands-only --shared-adapter ''
verify_release >/dev/null
# Both checks read the verified archive and create independent homes and caches.
if (( jobs == 1 )); then
  bash "$tests/install.sh" "$@"
  exec bash "$tests/release-project.sh" "$@"
fi
work=$(mktemp -d)
installer=
cleanup() {
  if [[ -n $installer ]]; then wait "$installer" || :; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
bash "$tests/install.sh" "$@" >"$work/install" 2>"$work/install-error" &
installer=$!
project_status=0
bash "$tests/release-project.sh" "$@" >"$work/project" 2>"$work/project-error" || project_status=$?
install_status=0
wait "$installer" || install_status=$?
installer=
cat "$work/install" "$work/project"
cat "$work/install-error" "$work/project-error" >&2
if (( install_status != 0 )); then exit "$install_status"; fi
exit "$project_status"
