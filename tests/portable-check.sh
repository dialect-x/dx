#!/usr/bin/env bash
# Exercises the installed checker across live edits and changes to its directory grants.
set -euCo pipefail
unset CDPATH DX_COMPILER
root=$(cd -- "$1" && pwd -P)
[[ ! -e $root/lib/build-host ]]
work=$(mktemp -d)
work=$(cd -- "$work" && pwd -P)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
mkdir bin project dependency
printf '%s\n' '#!/bin/sh' 'echo unexpected-node >&2' 'exit 42' > bin/node
chmod +x bin/node
export PATH="$work/bin:$PATH" DX_CACHE_DIR=$work/cache
printf '%s\n' '(fn f [] i32/T 42)' > project/main.dx
printf '%s\n' '(library "numbers" (expose api))' > dependency/dx.lib
printf '%s\n' '(fn value [] i32/T 42)' > dependency/api.dx
cp "$root/lib/dx.wasm" pinned.wasm
coproc CLIENT { exec "$root/dx" check --compiler "$work/pinned.wasm" --workspace . --stdio project/main.dx 2> errors; }
pid=$CLIENT_PID
input=${CLIENT[1]} output=${CLIENT[0]}
exec 3>&"$input" 4<&"$output"
exec {input}>&- {output}<&-
reply() {
  local actual
  IFS= read -r -t 15 actual <&4 || { cat errors >&2; exit 1; }
  [[ $actual == "$1"* ]] || { printf 'Expected %s but received %s\n' "$1" "$actual" >&2; exit 1; }
}
ok='{"ok":true}'
bad='{"ok":false,"diagnostic":'
# CR must deliver the first request before the optional LF arrives.
printf 'check\r' >&3
reply "$ok"
# A later grant change must restart with the originally selected image.
printf 'invalid' >| pinned.wasm
printf '\ncheck\0007\ncheck-source "(fn f [] i32/T true)"\rcheck\n' >&3
reply "$bad"
reply "$bad\"$work/project/main.dx:1:16:"
reply "$ok"
printf 'check-source "%131072s(fn f [] i32/T 42)" type 1 131077\n' '' >&3
reply '{"ok":true,"type":"(-> i32/T)"}'
printf '%s\n' 'check-source "(fn f [] i32/T 42)" definition 1 5' >&3
reply "{\"ok\":true,\"definition\":\"$work/project/main.dx:1:5\"}"
# The wider workspace becomes an import root only while the manifest is present.
printf '%s\n' '(import dep/api)' '(fn f [] i32/T (api/value))' >| project/main.dx
printf 'check\n' >&3
reply "$bad"
printf '%s\n' '(library "app" (depend dep (path "../dependency")))' > project/dx.lib
printf 'check\n' >&3
reply "$ok"
rm project/dx.lib
printf 'check\n' >&3
reply "$bad"
# The old directory descriptor still names the broken source.
mv project previous
mkdir project
printf '%s\n' '(fn f [] bool/T true)' > project/main.dx
printf 'type 1 5\rcheck' >&3
exec 3>&-
reply '{"ok":true,"type":"(-> bool/T)"}'
reply "$ok"
if IFS= read -r extra <&4; then echo "Unexpected reply $extra" >&2; exit 1; fi
wait "$pid"
[[ ! -s errors ]] || { cat errors >&2; exit 1; }
