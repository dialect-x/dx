#!/usr/bin/env bash
set -euCo pipefail
usage() {
  echo 'Usage: bench/edit-query.sh [--files] [--multiple | --site gap|offset|validate-offset|spelling-at|record] COMMAND.wasm [BASELINE.wasm]' >&2
  exit 2
}
site=offset
multiple=no
files=1
images=()
while (( $# )); do
  case $1 in
    --site) (( $# > 1 )) || usage; site=$2; shift ;;
    --site=*) site=${1#*=} ;;
    --multiple) multiple=yes ;;
    --files) files=2 ;;
    -*) usage ;;
    *) images+=("$1") ;;
  esac
  shift
done
(( ${#images[@]} == 1 || ${#images[@]} == 2 )) || usage
case $site in gap|offset|validate-offset|spelling-at|record) ;; *) usage ;; esac
if [[ $multiple == yes ]]; then [[ $site == offset ]] || usage; site=multiple; fi
DX_COMPILER=${images[0]}
DX_BASELINE=${images[1]-}
operation=query
source "$(dirname -- "$0")/compare-session.sh"
dir="$work/compiler"
cp -R compiler "$dir"
mkfifo "$dir"/{replies,input,old-input}
runtime=$(type -P wasmtime)
engine=(run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=1610612736
  --dir "$dir::." --dir "$PWD/std::std")
./dx run --allow-clock --write-dir "$dir" --allow-run "$runtime" \
  --env HOME --env TMPDIR --env XDG_CACHE_HOME --env XDG_CONFIG_HOME \
  bench/edit-query.dx "$site" "$files" "${DX_BASELINE:+compare}" "$runtime" \
  "${engine[@]}" "$DX_COMPILER" --std-preopen --entry lookup.dx session \
  <"$dir/replies" | relay >"$dir/replies"
cat "$dir/report"
