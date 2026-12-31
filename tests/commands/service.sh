#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d)
server=
trap 'if [[ -n $server ]]; then kill "$server" 2>/dev/null || :; wait "$server" 2>/dev/null || :; fi; rm -rf -- "$work"' EXIT
file=$repo/examples/catalog/greet.dx

"$repo/dx" cli "$file" --help > "$work/help"
grep -Fq 'greet  Greet someone.' "$work/help"
"$repo/dx" cli "$file" greet --name Ada > "$work/cli"
grep -Fxq 'Hello, Ada!' "$work/cli"

printf '%s\n' '{"jsonrpc":"2.0","method":"greet","params":{"name":"Ada"},"id":1}' | "$repo/dx" jsonrpc "$file" > "$work/rpc"
grep -Fq '"result":"Hello, Ada!"' "$work/rpc"

printf '%s\n' \
  '{"jsonrpc":"2.0","method":"initialize","params":{"protocolVersion":"2025-11-25","clientInfo":{"name":"tester","version":"1"},"capabilities":{}},"id":1}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"greet","arguments":{"name":"Ada"}},"id":2}' \
  | "$repo/dx" mcp "$file" > "$work/mcp"
grep -Fq '"text":"Hello, Ada!"' "$work/mcp"

port=
for candidate in $(seq 19080 19180); do
  if ! (echo >/dev/tcp/127.0.0.1/"$candidate") 2>/dev/null; then
    port=$candidate
    break
  fi
done
[[ -n $port ]]

"$repo/dx" rest --port "$port" --count 3 --timeout 10000 "$file" > "$work/rest.out" 2> "$work/rest.err" &
server=$!
ready=0
for _ in $(seq 80); do
  if grep -Fq "listening on 127.0.0.1:$port" "$work/rest.out"; then
    ready=1
    break
  fi
  if ! kill -0 "$server" 2>/dev/null; then
    cat "$work/rest.err" >&2
    exit 1
  fi
  sleep 0.15
done
[[ $ready == 1 ]]

python3 - "$port" <<'PY'
import socket, os, base64, sys
port = int(sys.argv[1])

def exchange(payload):
    sock = socket.create_connection(("127.0.0.1", port), 5)
    sock.sendall(payload)
    data = sock.recv(4096)
    sock.close()
    return data

get = exchange(b"GET /greet?name=Ada HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
assert b'"Hello, Ada!"' in get, get
body = b'{"name":"Ada"}'
post = exchange(
    b"POST /greet HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: "
    + str(len(body)).encode() + b"\r\n\r\n" + body)
assert b'"Hello, Ada!"' in post, post
key = base64.b64encode(os.urandom(16)).decode()
message = b'{"jsonrpc":"2.0","method":"greet","params":{"name":"Ada"},"id":1}'
mask = os.urandom(4)
masked = bytes(b ^ mask[i % 4] for i, b in enumerate(message))
frame = bytes([0x81, 0x80 | len(message)]) + mask + masked
upgrade = (
    f"GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
    f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
).encode() + frame
reply = exchange(upgrade)
assert b"101 Switching Protocols" in reply, reply
assert b'"result":"Hello, Ada!"' in reply, reply
PY
wait "$server"
server=

rpc_port=
for candidate in $(seq 19181 19280); do
  if ! (echo >/dev/tcp/127.0.0.1/"$candidate") 2>/dev/null; then
    rpc_port=$candidate
    break
  fi
done
[[ -n $rpc_port ]]

"$repo/dx" jsonrpc --port "$rpc_port" --count 1 --timeout 10000 "$file" > "$work/jsonrpc.out" 2> "$work/jsonrpc.err" &
server=$!
ready=0
for _ in $(seq 80); do
  if grep -Fq "listening on 127.0.0.1:$rpc_port" "$work/jsonrpc.out"; then
    ready=1
    break
  fi
  if ! kill -0 "$server" 2>/dev/null; then
    cat "$work/jsonrpc.err" >&2
    exit 1
  fi
  sleep 0.15
done
[[ $ready == 1 ]]

python3 - "$rpc_port" <<'PY'
import socket, sys
port = int(sys.argv[1])
message = b'{"jsonrpc":"2.0","method":"greet","params":{"name":"Ada"},"id":1}'
sock = socket.create_connection(("127.0.0.1", port), 5)
sock.sendall(message)
sock.settimeout(5)
data = sock.recv(4096)
sock.close()
assert b'"result":"Hello, Ada!"' in data, data
PY
wait "$server"
server=

"$repo/dx" example catalog "$work/catalog"
(
  cd "$work/catalog"
  "$repo/dx" fetch --locked .
  "$repo/dx" cli greet.dx greet --name Ada > "$work/copied-cli"
  printf '%s\n' '{"jsonrpc":"2.0","method":"greet","params":{"name":"Ada"},"id":1}' | "$repo/dx" jsonrpc greet.dx > "$work/copied-rpc"
)
grep -Fxq 'Hello, Ada!' "$work/copied-cli"
grep -Fq '"result":"Hello, Ada!"' "$work/copied-rpc"
