#!/usr/bin/env bash
# Checks the WASI HTTP service and keeps its generated adapters current.
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx echo XXXXXX")
trap 'rm -rf -- "$work"' EXIT
work=$(cd "$work" && pwd -P)
cd "$repo/app/web-echo"
generate() {
  "$repo/dx" deps --workspace "$repo" --wit --target service "${@:2}" >"$work/$1"
  cmp "$work/$1" "$1"
}
generate wit-type.dx --type-declarations
generate incoming.dx --import-declarations
generate adapter.dx --export-adapters main
"$repo/dx" build --workspace "$repo" --target service -o "$work/service.wasm"

python3 -I - "$work/service.wasm" <<'PYTHON'
import http.client
import re
import socket
import subprocess
import sys

server = subprocess.Popen(("wasmtime", "serve", "-W", "gc=y,tail-call=y,function-references=y",
                           "--addr", "127.0.0.1:0", sys.argv[1]), stderr=subprocess.PIPE)
try:
    # Wasmtime reports the port it chose before it accepts requests.
    line = server.stderr.readline().decode()
    port = int(re.search(r"127\.0\.0\.1:(\d+)", line)[1])

    def request(method, path, body=None, headers=()):
        client = http.client.HTTPConnection("127.0.0.1", port, timeout=20)
        client.putrequest(method, path)
        for name, value in headers:
            client.putheader(name, value)
        if body is not None:
            client.putheader("content-length", str(len(body)))
        client.endheaders(body)
        response = client.getresponse()
        result = response.status, response.getheader("content-type"), response.getheader("allow"), response.read()
        client.close()
        return result

    text = "text/plain; charset=utf-8"
    for path in ("/", "/?name=value"):
        assert request("GET", path) == (200, text, None, b"Hello from dX\n")
    assert request("HEAD", "/") == (200, text, None, b"")
    assert request("PUT", "/", b"x") == (405, text, "GET, HEAD", b"Method not allowed\n")
    assert request("BREW", "/echo") == (405, text, "POST", b"Method not allowed\n")
    assert request("GET", "/echo/more") == (404, text, None, b"Not found\n")

    binary = "application/octet-stream"
    # The last body spans many stream reads and contains every byte value.
    for body in (b"", b"\0\xff", bytes(range(256)) * 4096):
        assert request("POST", "/echo", body) == (200, binary, None, body)
    demo = [("content-type", "text/x-demo")]
    assert request("POST", "/echo?x", b"a", demo) == (200, "text/x-demo", None, b"a")
    assert request("POST", "/echo", b"a", demo * 2) == (200, binary, None, b"a")
    assert request("POST", "/echo", b"a", [("content-type", b"\xff")]) == (200, binary, None, b"a")

    # A request body that ends early must not produce a complete response.
    with socket.create_connection(("127.0.0.1", port), timeout=20) as client:
        client.sendall(b"POST /echo HTTP/1.1\r\nhost: x\r\ncontent-length: 100\r\n\r\npartial")
        client.shutdown(socket.SHUT_WR)
        received = b""
        while chunk := client.recv(65536):
            received += chunk
    assert not received.endswith(b"0\r\n\r\n"), received
    assert request("GET", "/")[0] == 200
finally:
    server.kill()
    server.communicate()
PYTHON
echo 'WASI HTTP service checks passed'
