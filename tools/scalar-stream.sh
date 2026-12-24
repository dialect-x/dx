#!/usr/bin/env bash
# Relays the compiler's binary expression frames when the native build host is absent.
set -euCo pipefail
set +o posix
export LC_ALL=C
work=$1
tools=$2
shift 2
tag=DXWASM1
if [[ $1 == --tests ]]; then tag=DXTEST1; shift; fi
source "$tools/scalar-exchange.sh"

exchange() {
  local line snapshot= size seen= count=0
  while IFS= read -r -n 180 line; do
    if [[ $line =~ ^$tag\ ([1-9][0-9]{0,9})$ ]]; then
      size=${BASH_REMATCH[1]}
      head -c "$((size + 1))" > output
      [[ $(wc -c < output) == "$size" ]] || exit 2
      return 0
    fi
    if [[ $line == DXERROR1 ]]; then exit 1; fi
    scalar_reply "$line"
  done
  exit 2
}

# Keep the reply channel outside the compiler's source directory.
mkdir "$work/evaluate" && mkfifo "$work/evaluate/replies" || exit 2
set +e
"$@" < "$work/evaluate/replies" | (set -e; cd "$work/evaluate"; exchange) > "$work/evaluate/replies"
results=("${PIPESTATUS[@]}")
set -e
if [[ ${results[1]} == 1 ]]; then exit 1; fi
if [[ ${results[*]} != '0 0' ]]; then
  if [[ -e $work/expression.wasm ]]; then echo 'Invalid compile-time exchange' >&2; exit 1; fi
  exit 2
fi
cat "$work/evaluate/output"
