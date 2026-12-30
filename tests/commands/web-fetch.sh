#!/usr/bin/env bash
# Checks the WASI fetch command against a local HTTP server and keeps its adapters current.
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx fetch XXXXXX")
trap 'rm -rf -- "$work"' EXIT
work=$(cd "$work" && pwd -P)

check_fetch() {
  local app=$1
  cd "$repo/support/app/$app"
  "$repo/dx" deps --workspace "$repo" --wit --target command --check-adapters main
  "$repo/dx" build --workspace "$repo" --target command -o "$work/$app.wasm"

  python3 -I - "$work/$app.wasm" "$app" <<'PYTHON'
import http.server
import socket
import socketserver
import subprocess
import sys
import threading

OPTIONS = "p3,http=y" if sys.argv[2] == "web-fetch-p3" else "http=y"
BIG = bytes(range(256)) * 4096


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/trailers":
            self.protocol_version = "HTTP/1.1"
            self.send_response(200)
            self.send_header("transfer-encoding", "chunked")
            self.send_header("trailer", "x-end")
            self.end_headers()
            self.wfile.write(b"3\r\nabc\r\n0\r\nx-end: done\r\n\r\n")
            return
        body = BIG if self.path == "/big" else f"{self.path} {self.headers['host']}".encode()
        if self.path == "/empty":
            body = b""
        self.send_response({"/missing": 404, "/broken": 500, "/created": 201}.get(self.path, 200))
        # One path promises more bytes than it sends.
        self.send_header("content-length", str(len(body) + (9 if self.path == "/short" else 0)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


def fetch(*args):
    result = subprocess.run(("wasmtime", "run", "-W", "gc=y,tail-call=y,function-references=y", "-S", OPTIONS,
                             sys.argv[1], *args), capture_output=True, timeout=30)
    return result.returncode, result.stdout, result.stderr.decode()


# The HTTP handler only needs a loopback address, so skip HTTPServer's reverse lookup.
server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Handler)
server.daemon_threads = True
threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
host = f"127.0.0.1:{server.server_address[1]}"
try:
    for suffix, path in (("", "/"), ("/", "/"), ("?q=1/2", "/?q=1/2"), ("/a/b?c?d#part?x", "/a/b?c?d"),
                         ("/created", "/created")):
        assert fetch(f"http://{host}{suffix}") == (0, f"{path} {host}".encode(), ""), suffix
    assert fetch(f"http://{host}/empty") == (0, b"", "")
    assert fetch(f"http://{host}/big") == (0, BIG, "")
    assert fetch(f"http://{host}/trailers") == (0, b"abc", "")
    for path, status in (("/missing", 404), ("/broken", 500)):
        assert fetch(f"http://{host}{path}") == (1, f"{path} {host}".encode(), f"web-fetch: HTTP status {status}\n")
    code, body, message = fetch(f"http://{host}/short")
    assert (code, body) == (1, f"/short {host}".encode()) and message.startswith("web-fetch: "), message
finally:
    server.shutdown()
    server.server_close()

# A bound socket that does not listen refuses connections and keeps its port reserved.
with socket.socket() as closed:
    closed.bind(("127.0.0.1", 0))
    assert fetch(f"http://127.0.0.1:{closed.getsockname()[1]}/") == (1, b"", "web-fetch: connection refused\n")
for args, message in (((), "expected one URL"), (("http://a", "http://b"), "expected one URL"),
                      (("/path",), "expected an absolute URL"), (("ftp://host/",), "expected an http or https URL"),
                      (("http:///path",), "expected a host name"), (("http://host/a b",), "invalid path"),
                      (("http://a b/",), "invalid host")):
    assert fetch(*args) == (1, b"", f"web-fetch: {message}\n"), args
PYTHON
  echo "$app checks passed"
}

check_fetch web-fetch
check_fetch web-fetch-p3
