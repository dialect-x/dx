# Sets up a disposable tool checkout and checks exact command output.
if [[ $# != 2 || $1 != --compiler || ! -f $2 ]]; then
  echo 'Expected --compiler FILE.wasm' >&2
  exit 2
fi
repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx search cache XXXXXX")
trap 'rm -rf -- "$work"' EXIT
mkdir "$work"/{tree,lib,blocked,bin,engine,compiler,std,tools}
for dir in compiler std tools; do
  cp -R "$repo/$dir/." "$work/$dir/"
  chmod u+w "$work/$dir"
done
cp "$repo/dx" "$work/dx"
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -P "$work"
work=$PWD
unset DX_CACHE_DIR
has_verifiers() {
  type -P wasm-tools >/dev/null && type -P sha256sum >/dev/null
}
verified=false
if [[ $(uname -sm) == 'Linux x86_64' ]] && has_verifiers; then
  verified=true
fi
block_node() {
  printf '%s\n' '#!/bin/sh' 'touch "${0%/*}/../node-called"' 'exit 91' >blocked/node || exit 1
  chmod +x blocked/node || exit 1
  export PATH="$work/blocked:$PATH"
}
# Portable test helpers also have a verified checkout path on Apple Silicon and ARM64 Linux.
verified_test_checkout() {
  if "$verified"; then
    (( BASH_VERSINFO >= 5 )) || false
  else
    [[ $OSTYPE == darwin* || ( $OSTYPE == linux* && $BASH_VERSINFO -ge 5 &&
      ( $HOSTTYPE == aarch64 || $HOSTTYPE == arm64 ) ) ]] &&
      has_verifiers && block_node
  fi
}
if "$verified"; then block_node; fi
for path in tree/file tree/.hidden tree/_build; do printf needle >"$path"; done

invoke() {
  local code=$1 expected=$2 status=0
  shift 2
  "$work/dx" "$@" >out 2>err || status=$?
  if [[ $status != "$code" || -e node-called ]] || ! printf %s "$expected" | cmp - out; then
    printf 'Unexpected result (%s) for %s\n' "$status" "$*" >&2
    cat err >&2
    exit 1
  fi
}
