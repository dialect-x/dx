#!/usr/bin/env bash
# Exercises the installed checker and builder across live edits and changes to their directory grants.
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
start_session() {
  coproc CLIENT { exec "$root/dx" "$@" 2>| errors; }
  pid=$CLIENT_PID
  input=${CLIENT[1]} output=${CLIENT[0]}
  exec 3>&"$input" 4<&"$output"
  exec {input}>&- {output}<&-
}
finish_session() {
  if IFS= read -r extra <&4; then echo "Unexpected reply $extra" >&2; exit 1; fi
  wait "$pid"
  [[ ! -s errors ]] || { cat errors >&2; exit 1; }
  exec 4<&-
}
reply() {
  local actual
  IFS= read -r -t 15 actual <&4 || { cat errors >&2; exit 1; }
  [[ $actual == "$1"* ]] || { printf 'Expected %s but received %s\n' "$1" "$actual" >&2; exit 1; }
}
ok='{"ok":true}'
bad='{"ok":false,"diagnostic":'
start_session check --compiler "$work/pinned.wasm" --workspace . --stdio project/main.dx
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
finish_session

# Recheck output aliases after a successful publication in the same session.
printf '%s\n' '(import leaf)' '(fn f [] i32/T (leaf/value))' >| project/main.dx
printf '%s\n' '(fn value [] i32/T (compile (* 6 7)))' > project/leaf.dx
cp project/leaf.dx saved.dx
start_session build --module --stdio project/main.dx -o result.wasm
printf 'build\n' >&3
reply "$ok"
mv result.wasm saved.wasm
ln project/leaf.dx result.wasm
printf 'build\n' >&3
reply "$bad"
[[ project/leaf.dx -ef result.wasm ]]
cmp saved.dx project/leaf.dx
rm result.wasm
cp saved.wasm result.wasm
chmod 640 result.wasm
printf '%s\n' '(fn value [] i32/T (compile (i32/div 1 0)))' >| project/leaf.dx
printf 'build\n' >&3
reply "$bad"
cmp saved.wasm result.wasm
cp saved.dx project/leaf.dx
printf 'build\n' >&3
exec 3>&-
reply "$ok"
finish_session
cmp saved.wasm result.wasm
[[ $(stat -c %a result.wasm) == 640 ]]
