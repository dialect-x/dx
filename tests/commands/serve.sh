#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d)
server=
trap 'if [[ -n $server ]]; then kill "$server" 2>/dev/null || :; wait "$server" 2>/dev/null || :; fi; rm -rf -- "$work"' EXIT

"$repo/dx" serve --help > "$work/help"
grep -Fq 'dx serve [--port PORT] [DIR]' "$work/help"
grep -Fq '127.0.0.1' "$work/help"

status=0
"$repo/dx" serve --port 0 > "$work/bad-port.out" 2> "$work/bad-port.err" || status=$?
[[ $status == 2 && ! -s $work/bad-port.out ]]
grep -Fq 'dx serve --port requires a decimal port from 1 through 65535' "$work/bad-port.err"

status=0
"$repo/dx" serve "$work/missing" > "$work/missing.out" 2> "$work/missing.err" || status=$?
[[ $status == 1 && ! -s $work/missing.out ]]
grep -Fq 'expected a directory' "$work/missing.err"

mkdir -p "$work/site/library"
printf '%s\n' '<!doctype html><title>home</title>' > "$work/site/index.html"
printf '%s\n' 'body{color:#0A84FF}' > "$work/site/site.css"
printf '%s\n' 'array' > "$work/site/library/index.html"
printf '%s\n' 'secret' > "$work/secret"
ln -s ../secret "$work/site/escape"
# A 1.5 MiB payload checks that replies are no longer capped near 1 MiB.
dd if=/dev/zero of="$work/site/compiler.wasm" bs=1024 count=1536 status=none

port=
for candidate in $(seq 18080 18180); do
  if ! (echo >/dev/tcp/127.0.0.1/"$candidate") 2>/dev/null; then
    port=$candidate
    break
  fi
done
[[ -n $port ]]

"$repo/dx" serve --port "$port" "$work/site" > "$work/server.out" 2> "$work/server.err" &
server=$!
ready=0
for _ in $(seq 50); do
  if grep -Fq "listening on 127.0.0.1:$port" "$work/server.out"; then
    ready=1
    break
  fi
  if ! kill -0 "$server" 2>/dev/null; then
    cat "$work/server.err" >&2
    exit 1
  fi
  sleep 0.1
done
[[ $ready == 1 ]]

fetch() {
  curl -sS --http1.1 --max-time 5 -D "$work/headers" -o "$work/body" "$@"
}

fetch "http://127.0.0.1:$port/"
grep -Fq 'HTTP/1.1 200' "$work/headers"
grep -Fq 'Content-Type: text/html; charset=utf-8' "$work/headers"
grep -Fq '<title>home</title>' "$work/body"

fetch "http://127.0.0.1:$port/site.css"
grep -Fq 'Content-Type: text/css; charset=utf-8' "$work/headers"
grep -Fq 'body{color:#0A84FF}' "$work/body"

curl -sS --http1.1 --max-time 5 --head "http://127.0.0.1:$port/" > "$work/headers"
grep -Fq 'HTTP/1.1 200' "$work/headers"
grep -Fq 'Content-Length: ' "$work/headers"

fetch "http://127.0.0.1:$port/library"
grep -Fq 'HTTP/1.1 301' "$work/headers"
grep -Fq "Location: /library/" "$work/headers"

fetch "http://127.0.0.1:$port/library/"
grep -Fq 'HTTP/1.1 200' "$work/headers"
grep -Fq array "$work/body"

fetch "http://127.0.0.1:$port/missing"
grep -Fq 'HTTP/1.1 404' "$work/headers"

fetch --path-as-is "http://127.0.0.1:$port/../secret"
grep -Fq 'HTTP/1.1 400' "$work/headers"

fetch "http://127.0.0.1:$port/escape"
grep -Fq 'HTTP/1.1 403' "$work/headers"

fetch -X POST "http://127.0.0.1:$port/"
grep -Fq 'HTTP/1.1 405' "$work/headers"

fetch "http://127.0.0.1:$port/compiler.wasm"
grep -Fq 'Content-Type: application/wasm' "$work/headers"
[[ $(wc -c < "$work/body") -eq 1572864 ]]

kill "$server"
wait "$server" || :
server=
