#!/usr/bin/env bash
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-remapped-references.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
source "$repo/tests/commands/binary.sh"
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
grep -Fq $'\timports.dx:18:30' imports.positions
# Neither mapped modules nor library builds have a reusable loose-command proof.
mkdir library
printf '%s\n' '(library "example")' > library/lib.dx
printf '%s\n' '(export/fn answer [] i32/T 42)' '(fn main [] unit/T (if (= (answer) 42) () (trap)))' > library/main.dx
for kind in command module; do
  build=("$repo/dx" build)
  if [[ $kind == module ]]; then build+=(--module); fi
  "${build[@]}" library/main.dx --source-map -o "$kind.wasm"
  "$repo/dx" locate --segments < "$kind.wasm.map" > "$kind.positions"
  grep -Fq 'library/main.dx:' "$kind.positions"
done
if compgen -G "$DX_CACHE_DIR/dx-*trace-v1/*.frames" >/dev/null; then
  echo "Mapped custom host unexpectedly produced a direct-run cache entry" >&2
  exit 1
fi
"$repo/dx" build "$fixture/check.dx" -o check.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y --dir . check.wasm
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
  binary_module "$name" "\$$name" >"$name.binary"
done
{
  cat "$fixture/host.wast"
  for name in local imports; do
    binary_module "$name" "\$$name"
  done
  cat "$fixture/check.wast"
  for name in globals cycles capture; do
    sed "/^;; COMMAND$/r $name.binary" "$fixture/$name.wast"
  done
  for name in "${aliases[@]}"; do
    binary_module "$name" "\$$name"
    echo "(assert_return (invoke \$$name \"answer\") (i32.const 42))"
  done
} >remapped.wast
wasmtime wast -W gc=y,function-references=y,tail-call=y remapped.wast
