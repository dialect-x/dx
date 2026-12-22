#!/usr/bin/env bash
# Builds the native test engine and its dX reporter for the current installation.
set -euC
[[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]] || { echo 'The test host requires Linux amd64.' >&2; exit 2; }
# Check the helper sources independently of edits to the checkout compiler.
inputs() (
  cd -- "$root" || exit 1
  export LC_ALL=C
  sha256sum tools/{test-host.sh,compile-host.sh,test-host.c,compiler-worker.h,command-engine.h,scalar-host.h,scalar-options.txt} \
    tools/{test-files,repository-path}.dx compiler/{test-output,test-record}.dx std/*.dx
)
outputs() (
  cd -- "$root" || exit 1
  export LC_ALL=C
  sha256sum lib/test-{files,record,output}.wasm || exit 1
  # Identify the large local executable by inode and change time as well as size.
  stat -Lc '%d:%i:%s:%z' lib/test-host
)
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
stamp=$root/lib/test-host.inputs
if [[ ${1-} == --check ]]; then
  [[ -f $stamp && ! -L $stamp ]]
  current=$(inputs && outputs)
  [[ $current == "$(<"$stamp")" ]]
  exit
fi
host=test-host before=
if [[ -f $root/tools/bootstrap.mjs ]]; then before=$(inputs); fi
source "$(dirname -- "$0")/compile-host.sh"
if [[ -n $before ]]; then
  after=$(inputs)
  [[ $before == "$after" ]]
  printf '%s\n' "$before" >"$work/inputs"
  outputs >>"$work/inputs"
  mv -T -- "$work/inputs" "$stamp"
fi
