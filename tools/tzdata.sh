#!/usr/bin/env bash
# Places the private build beside its destination so dX can publish the directory by rename.
set -euCo pipefail
unset CDPATH
usage() {
  echo 'Usage: tools/tzdata.sh [--check | [--archive FILE | --update] [--output DIR]]' >&2
  exit 2
}
repo=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
mode=install
output=
archive=
while (( $# )); do
  case $1 in
    --check|--update) [[ $mode == install ]] || usage; mode=${1#--} ;;
    --archive|--output)
      (( $# >= 2 )) && [[ -n $2 && $2 != --* ]] || usage
      if [[ $1 == --archive ]]; then archive=$2; else output=$2; fi
      shift ;;
    --archive=?*) archive=${1#*=} ;;
    --output=?*) output=${1#*=} ;;
    *) usage ;;
  esac
  shift
done
if [[ $mode == check ]]; then
  [[ -z $archive && -z $output ]] || usage
  output=${TMPDIR:-/tmp}
else
  if [[ -n $archive ]]; then [[ $mode == install ]] || usage; mode=offline; fi
  output=${output:-"$repo/lib/tzdata"}
  mkdir -p -- "$output"
fi
root=$(cd -- "$output" && pwd -P)
work=$(mktemp -d "$root/.tzdata.XXXXXXXX")
pin_stage=
cleanup() {
  rm -rf -- "$work"
  if [[ -n $pin_stage ]]; then rm -rf -- "$pin_stage"; fi
}
trap cleanup EXIT
name=${work##*/}
if [[ $mode == check ]]; then
  root=$work
  name=.
fi
cp "$repo/tools/tzdata.json" "$work/pin.json"
grants=()
curl= tar= zic=
if [[ $mode == offline ]]; then
  cp -- "$archive" "$work/archive"
else
  curl=$(type -P curl)
  grants+=(--allow-run "$curl")
fi
if [[ $mode != check ]]; then
  tar=$(type -P tar)
  zic=$(type -P zic)
  grants+=(--allow-run "$tar" --allow-run "$zic")
fi
"$repo/dx" run --write-dir "$root" "${grants[@]}" "$repo/tools/tzdata.dx" \
  "$mode" "$root" "$name" "$curl" "$tar" "$zic"
if [[ -f $work/next.json ]]; then
  pin_stage=$(mktemp -d "$repo/tools/.tzdata.XXXXXXXX")
  cp "$work/next.json" "$pin_stage/tzdata.json"
  cmp "$work/pin.json" "$repo/tools/tzdata.json"
  mv "$pin_stage/tzdata.json" "$repo/tools/tzdata.json"
fi
if [[ $mode != check ]]; then cat "$work/destination"; fi
