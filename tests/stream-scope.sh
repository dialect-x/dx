#!/usr/bin/env bash
# Checks descriptor sharing and restoration in both process runners.
set -euCo pipefail
unset CDPATH
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-stream-scope.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
fixture=$repo/tests/fixtures/cli/stream-scope.dx

invoke() {
  local mode=$1
  shift
  if [[ $runner == source ]]; then
    "$repo/dx" run "$@" "$fixture" "$mode"
  else
    "$repo/dx" build "$@" "$fixture" --format native -o "$mode"
    (ulimit -n 96 && exec "./$mode" "$mode")
  fi
}

for runner in source native; do
  mkdir -p "$work/$runner/grant/a b"
  cd "$work/$runner"
  printf 'one\ntwo\n' >"grant/a b/records"
  printf 'stage\n' >grant/override
  printf 'caller\n' >input
  printf 'safe' >outside
  ln -s ../outside grant/link
  ln -s 'a b' grant/via-link

  invoke read --read-dir grant --allow-run /bin/cat <input >read-out 2>read-err
  printf 'read <one>\nstage\ntwo\ncaller\n' | cmp - read-out
  [[ ! -e 'grant/a b/denied' && ! -s read-err ]] || exit 1
  if [[ $runner == native ]]; then
    # The WASI directory grant must survive redirecting a closed stdin.
    ./read closed <&- >closed-out
    printf 'read <one>\n' | cmp - closed-out
  fi

  invoke payload --allow-run /bin/cat <input >payload-out 2>payload-err
  printf 'read <é>\nread <nested>\nx\000y\ncaller\n' | cmp - payload-out
  [[ ! -s payload-err ]] || exit 1

  invoke write --write-dir grant --allow-run /bin/sh >write-out 2>write-err
  printf 'YBout' | cmp - write-out
  printf 'err' | cmp - write-err
  printf 'XA' | cmp - grant/separate
  printf 'XYABXYAB' | cmp - grant/together
  printf 'PAB' | cmp - grant/shared
  printf 'X' | cmp - grant/x
  printf 'Y' | cmp - grant/y
  printf 'T' | cmp - grant/thrown
  printf 'safe' | cmp - outside
  [[ ! -e grant/untouched ]] || exit 1

  invoke alone --write-dir grant <input >alone-out 2>alone-err
  printf 'read <one>\n' | cmp - 'grant/a b/guest'
  printf 'read <caller>\n' | cmp - alone-out
  [[ ! -s alone-err ]] || exit 1

  invoke denied >denied-out 2>denied-err
  printf 'outer' | cmp - denied-err
  printf 'read <solo>\n' | cmp - denied-out
done
