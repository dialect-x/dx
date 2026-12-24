#!/usr/bin/env bash
set -euCo pipefail
usage() {
  echo 'Usage: bench/check-session.sh [--wasm|--payments|--unsaved|--large|--position]' >&2
  exit 2
}
(( $# <= 1 )) || usage
entry=main.dx
leaf=main.dx
case ${1-} in
  '') name=import-chain; leaf=step0.dx ;;
  --wasm) name=wasm-to-dx ;;
  --payments) name=json-total ;;
  --unsaved) name=unsaved-json-total ;;
  --position) name=position; entry=compiler/position.dx; leaf=$entry ;;
  --large) name=compiler; entry=compiler/lookup.dx; leaf=compiler/position.dx ;;
  *) usage ;;
esac
operation=check
source "$(dirname -- "$0")/compare-session.sh"
dir="$work/project"
mkdir "$dir"
case $name in
  position|compiler) cp -R compiler "$dir/" ;;
  wasm-to-dx) cp tools/wasm-to-dx.dx "$dir/main.dx"; cp tools/recovery.dx "$dir/" ;;
  *json-total) cp app/json-total.dx "$dir/main.dx" ;;
esac
mkfifo "$dir"/{replies,input,output,old-input,old-output}
./dx run --allow-clock --write-dir "$dir" --allow-run "$PWD/bench/check-once.sh" \
  --env PATH --env TMPDIR --env DX_COMPILER --env DX_CACHE_DIR \
  bench/check-session.dx "$PWD/bench/check-once.sh" "$PWD/dx" "$dir" "$name" "$entry" "$leaf" "${DX_BASELINE:+compare}" \
  <"$dir/replies" | relay >"$dir/replies"
cat "$dir/report"
