#!/usr/bin/env bash
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
export DX_CACHE_DIR=$work/cache
fixture=$repo/tests/fixtures/remapped
# Exercise the native launcher even when the mixed test runner has Node installed.
if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 && -x $repo/lib/build-host ]]; then
  mkdir bin
  printf '%s\n' '#!/bin/sh' 'echo "Unexpected Node fallback" >&2' 'exit 1' >bin/node
  chmod +x bin/node
  export PATH=$work/bin:$PATH
fi
cp "$fixture"/{local,model,imports}.dx .
for name in local imports; do
  "$repo/dx" build "$name.dx" -o "$name.wasm" --source-map
  "$repo/dx" locate --segments <"$name.wasm.map" >"$name.positions"
done
grep -Fq $'\tlocal.dx:23:15' local.positions
grep -Fq $'\timports.dx:18:23' imports.positions
if compgen -G "$DX_CACHE_DIR/dx-*trace-v1/*.frames" >/dev/null; then
  echo "Mapped custom host unexpectedly produced a direct-run cache entry" >&2
  exit 1
fi
"$repo/dx" build "$fixture/check.dx" -o check.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y --dir . check.wasm
binary() {
  local name=$1
  echo "(module \$$name binary"
  od -An -v -tx1 "$name.wasm" | sed 's/ /\\/g;s/^/"/;s/$/"/'
  echo ')'
}
aliases=(applied direct generic-alias generic chain shadow same closure)
for name in "${aliases[@]}"; do
  "$repo/dx" build "$name.dx" -o "$name.wasm"
  wasm-tools strip -d '^name$' "$name.wasm" >"$name.stripped"
done
for name in direct chain shadow; do
  cmp applied.stripped "$name.stripped"
done
cmp generic.stripped generic-alias.stripped
for name in globals cycles capture; do
  "$repo/dx" build "$fixture/$name.dx" -o "$name.wasm"
  binary "$name" >"$name.binary"
done
{
  cat "$fixture/host.wast"
  for name in local imports; do
    binary "$name"
  done
  cat "$fixture/check.wast"
  for name in globals cycles capture; do
    sed "/^;; COMMAND$/r $name.binary" "$fixture/$name.wast"
  done
  for name in "${aliases[@]}"; do
    binary "$name"
    echo "(assert_return (invoke \$$name \"answer\") (i32.const 42))"
  done
} >remapped.wast
wasmtime wast -W gc=y,function-references=y,tail-call=y remapped.wast
