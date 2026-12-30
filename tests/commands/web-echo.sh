#!/usr/bin/env bash
# Checks the WASI HTTP service and keeps its generated adapters current.
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx echo XXXXXX")
trap 'rm -rf -- "$work"' EXIT
work=$(cd "$work" && pwd -P)
check_service() {
  local app=$1
  cd "$repo/support/app/$app"
  "$repo/dx" deps --workspace "$repo" --wit --target service --check-adapters main
  "$repo/dx" build --workspace "$repo" --target service -o "$work/$app.wasm"

  python3 -I - "$work/$app.wasm" "$app" <<'PYTHON'
import http.client
import re
import socket
import subprocess
import sys

p3 = sys.argv[2] == "web-echo-p3"
options = ("-S", "p3") if p3 else ()
server = subprocess.Popen(("wasmtime", "serve", *options, "-W", "gc=y,tail-call=y,function-references=y",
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

    if p3:
        # Keep the upload open until the first chunk and a separate greeting arrive.
        with socket.create_connection(("127.0.0.1", port), timeout=10) as client:
            client.sendall(b"POST /echo HTTP/1.1\r\nhost: x\r\ntransfer-encoding: chunked\r\n"
                           b"trailer: x-check\r\nte: trailers\r\nconnection: close, te\r\n\r\n3\r\nabc\r\n")
            response = http.client.HTTPResponse(client)
            response.begin()
            assert response.status == 200 and response.chunked
            assert response.read(3) == b"abc"
            assert request("GET", "/")[0] == 200
            client.sendall(b"0\r\nx-check: passed\r\n\r\n")
            # HTTPResponse.read discards trailers, so inspect the final chunk directly.
            assert response.fp.read().lower() == b"\r\n0\r\nx-check: passed\r\n\r\n"
            response.close()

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
  echo "$app service checks passed"
}

check_service web-echo
check_service web-echo-p3
