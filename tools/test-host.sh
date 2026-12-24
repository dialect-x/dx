#!/usr/bin/env bash
# Builds the native test engine and its dX reporter for the current installation.
set -euC
[[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]] || { echo 'The test host requires Linux amd64.' >&2; exit 2; }
host_inputs() {
  sha256sum tools/{test-host.sh,compile-host.sh,test-host.c,compiler-worker.h,command-engine.h,scalar-host.h,scalar-options.txt}
}
# Identify the large local executable by inode and change time as well as size.
host_identity() {
  stat -Lc '%d:%i:%s:%z' lib/test-host
}
# Check the helper sources independently of edits to the checkout compiler.
inputs() (
  cd -- "$root" || exit 1
  export LC_ALL=C
  host_inputs && sha256sum tools/{test-files,repository-path}.dx compiler/{test-import,test-output,test-record}.dx std/*.dx
)
outputs() (
  cd -- "$root" || exit 1
  export LC_ALL=C
  sha256sum lib/test-{files,record,output}.wasm || exit 1
  host_identity
)
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
stamp=$root/lib/test-host.inputs
protocol=$root/lib/test-host.eval
# Match the selected compiler by contents and the Wasmtime executable by file identity.
eval_identity() {
  local engine
  engine=$(type -P wasmtime) && [[ $(type -t wasmtime) == file ]] &&
    stat -Lc '%d:%i:%s:%z' -- "$engine" && sha256sum <"$1"
}
# Use a private blank line without imports or grants before consuming any caller input.
eval_probe() {
  local reply
  reply=$(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y "$1" eval-once -- --lines <<<'' 2>/dev/null) &&
    [[ $reply == skip ]]
}
if [[ ${1-} == --check-eval ]]; then
  # Evaluation uses the native executable without the test reporters.
  [[ -f $stamp && ! -L $stamp ]]
  if [[ -n ${2-} ]]; then
    if [[ ! -f $protocol || -L $protocol ]] || ! key=$(eval_identity "$2") || [[ $(<"$protocol") != "$key" ]]; then
      eval_probe "$2"
    fi
  fi
  cd -- "$root"
  export LC_ALL=C
  sources=$(host_inputs)
  identity=$(host_identity)
  [[ $(<"$stamp") == "$sources"$'\n'*$'\n'"$identity" ]]
  exit
fi
if [[ ${1-} == --check ]]; then
  [[ -f $stamp && ! -L $stamp ]]
  current=$(inputs && outputs)
  [[ $current == "$(<"$stamp")" ]]
  exit
fi
host=test-host before=
if [[ -f $root/tools/bootstrap.sh ]]; then before=$(inputs); fi
if [[ ${1-} == --refresh && -n $before ]] && "$root/tools/test-host.sh" --check-eval; then
  # Only the Wasm helpers changed, so keep the executable and verify it again before recording it.
  identity=$(cd "$root" && LC_ALL=C host_identity)
  source "$root/tools/compile-host.sh" --helpers
  [[ $identity == "$(cd "$root" && LC_ALL=C host_identity)" ]]
  "$root/tools/test-host.sh" --check-eval
else
  source "$root/tools/compile-host.sh" --full
fi
if [[ -n $before ]]; then
  after=$(inputs)
  [[ $before == "$after" ]]
  printf '%s\n' "$before" >"$work/inputs"
  outputs >>"$work/inputs"
  # Only record a positive result for a stable seed and engine.
  if key=$(eval_identity "$lib/dx.wasm") && eval_probe "$lib/dx.wasm" &&
     after=$(eval_identity "$lib/dx.wasm") && [[ $key == "$after" ]]; then
    printf '%s\n' "$key" >"$work/eval"
  else
    : >"$work/eval"
  fi
  mv -T -- "$work/eval" "$protocol"
  mv -T -- "$work/inputs" "$stamp"
elif [[ ${1-} == --install ]]; then
  # Only a staged native installation can discard the portable command hosts.
  rm -f -- "$root/tools/"{artifact,cache-dir,compile-evaluator,local-compiler,source-map,standalone-cache,standalone,transfer}.mjs
  rm -f -- "$root/tools/"{component,eval,eval-runtime}.mjs
  rm -f -- "$root/tools/"{check-session,build-session,standalone-session}.mjs
  rm -f -- "$root/tools/"{test,test-compiler,test-discovery,test-runtime,check-source,documentation}.mjs "$lib/"{test-discovery,documentation-reader}.wasm
fi
