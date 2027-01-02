#!/usr/bin/env bash
set -euCo pipefail
usage() {
  echo 'Usage: bench/type-query.sh [--adapter FILE] [--large] [--offsets] [--check]' >&2
  exit 2
}
adapter=
entry=tools/find-files.dx
offsets=no
check=no
while (( $# )); do
  case $1 in
    --adapter) [[ -z $adapter && -n ${2-} ]] || usage; adapter=$2; shift ;;
    --large) entry=compiler/position.dx ;;
    --offsets) offsets=yes ;;
    --check) check=yes ;;
    *) usage ;;
  esac
  shift
done
if [[ -n $adapter && $adapter != /* ]]; then adapter=$PWD/$adapter; fi
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-type-query.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
if [[ -z ${DX_COMPILER-} ]]; then
  tools/bootstrap.sh --command "$work/compiler.wasm" lib/dx.wasm
  export DX_COMPILER="$work/compiler.wasm"
fi
cp -- "$entry" "$work/entry.dx"
run=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=67108864 --dir "$work::.")
args=("$work/driver.wasm" "$entry" "$offsets" "$check")
if [[ -n $adapter ]]; then
  ./dx build bench/type-adapter.dx -o "$work/driver.wasm"
  dir=${entry%/*}
  find std "$dir" -type f -name '*.dx' ! -name '*.test.dx' -print0 >"$work/files"
  while IFS= read -r -d '' file; do args+=("$file"); done <"$work/files"
  "${run[@]}" --preload "adapter=$adapter" --dir std::std --dir "$dir::$dir" "${args[@]}"
else
  ./dx build bench/type-session.dx -o "$work/driver.wasm"
  mkfifo "$work/replies"
  "${run[@]}" "${args[@]}" <"$work/replies" | {
    read -r start && [[ $start == start ]] || exit 1
    exec ./dx check --stdio "$entry"
  } >"$work/replies"
fi
cat "$work/report"
