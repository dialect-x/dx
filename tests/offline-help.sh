#!/usr/bin/env bash
set -euC -o pipefail
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
root=${1:-$repo}
work=$(mktemp -d)
trap 'wait; rm -rf -- "$work"' EXIT
work=$(cd "$work" && pwd)
mkdir "$work/pages" "$work/bin"
cat > "$work/bin/node" <<'BLOCK'
#!/bin/sh
echo node >> "${0%/*}/calls"
exit 45
BLOCK
chmod +x "$work/bin/node"

# Keep stdout and stderr byte-exact, including empty streams and final newlines.
capture() {
  local file=$work/pages/$1 status=0
  shift
  PATH="$work/bin:$PATH" NODE_OPTIONS=--dx-help-needs-no-node \
    DX_COMPILER="$work/missing.wasm" DX_CACHE_DIR=relative "$root/dx" "$@" \
    </dev/null > "$file.out" 2> "$file.err" || status=$?
  printf '%s' "$status" > "$file.status"
}
# The launcher must restore case sensitivity even when Bash inherits nocasematch.
shopt -s nocasematch
export BASHOPTS
capture overview help
while IFS= read -r line; do
  if [[ $line =~ ^'  '([a-zA-Z0-9_]+)' ' ]]; then
    topic=${BASH_REMATCH[1]}
    capture "topic-$topic" help "$topic"
  fi
done < "$work/pages/overview.out" &
topics=$!
capture upgrade upgrade
capture usage
capture check check
for flag in -h --help; do
  capture "overview$flag" "$flag"
  capture "help$flag" help "$flag"
  capture "upgrade$flag" upgrade "$flag"
  for command in test eval fetch recover deps; do
    capture "$command$flag" "$command" "$flag"
  done
done
capture empty help ''
capture upper-short help -H
capture upper-long help --HELP
capture mixed help Run
capture missing help missing
capture extra help run extra
capture extra-flag help --help extra
for command in type definition references rename effects calls bindings; do
  capture "usage-$command" "$command" --help
done
wait "$topics"
shopt -u nocasematch
[[ ! -e $work/bin/calls ]] || { echo 'Offline help started Node' >&2; exit 1; }

# The verifier gets its own working compiler after the offline invocations have finished.
if [[ $# != 0 ]]; then export DX_COMPILER="$root/lib/dx.wasm"; fi
DX_CACHE_DIR="$work/verify" "$root/dx" run --read-dir "$work/pages" "$repo/verify/help.dx"
