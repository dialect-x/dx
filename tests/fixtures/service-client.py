"""Exercises the shipped listener commands with independent loopback clients."""

from contextlib import contextmanager
import http.client
import json
import os
import selectors
import socket
import subprocess
import sys


@contextmanager
def listener(mode, count):
    dx, source = sys.argv[1:]
    with socket.socket() as lease:
        lease.bind(("127.0.0.1", 0))
        address = lease.getsockname()
    port = str(address[1])
    args = [dx, mode, "--timeout", "10000", "--count", str(count), "--port", port, source]
    with subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE) as proc:
        try:
            with selectors.DefaultSelector() as events:
                events.register(proc.stdout, selectors.EVENT_READ)
                assert events.select(30), "timed out waiting for the listener"
            ready = proc.stdout.readline()
            assert ready == f"listening on 127.0.0.1:{port}\n".encode(), ready
            yield address
            assert proc.wait(timeout=12) == 0
            assert not proc.stdout.read()
        finally:
            if proc.poll() is None:
                proc.kill()


def request(address, method, target, status, body=None, **headers):
    conn = http.client.HTTPConnection(*address, timeout=5)
    try:
        conn.request(method, target, body, {"Content-Type": "application/json", **headers})
        reply = conn.getresponse()
        data = reply.read()
        assert reply.status == status, (reply.status, data)
        if status == 200:
            return json.loads(data)
    finally:
        conn.close()


def upgrade(client, reader):
    client.sendall(
        b"GET / HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\n"
        b"Upgrade: websocket\r\nSec-WebSocket-Version: 13\r\n"
        b"Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n"
    )
    # A client must receive the upgrade before writing the first frame.
    assert reader.readline().startswith(b"HTTP/1.1 101 ")
    headers = http.client.parse_headers(reader)
    assert headers["Upgrade"].lower() == "websocket"
    assert headers["Connection"].lower() == "upgrade"
    assert headers["Sec-WebSocket-Accept"] == "s3pPLMBiTxaQ9kYGzzhZRbK+xOo="


def frame(code, data):
    assert len(data) < 126
    key = os.urandom(4)
    masked = bytes(value ^ key[i % 4] for i, value in enumerate(data))
    return bytes([code, 128 | len(data)]) + key + masked


def receive(reader, code):
    header = reader.read(2)
    assert len(header) == 2 and header[0] == code and header[1] < 126, header
    data = reader.read(header[1])
    assert len(data) == header[1]
    return data


call = {"jsonrpc": "2.0", "method": "greet", "params": {"name": "🌊"}}
wire = json.dumps(dict(call, id=7), ensure_ascii=False).encode()
reply = {"jsonrpc": "2.0", "id": 7, "result": "Hello, 🌊!"}

with listener("rest", 12) as address:
    assert request(address, "GET", "/", 200) == [{"name": "greet", "summary": "Greet someone."}]
    assert request(address, "GET", "/greet?name=Ada%20L&loud", 200) == "HELLO, Ada L!"
    request(address, "GET", "/greet?name=A&name=B", 400)
    request(address, "GET", "/", 403, Host="example.invalid")
    request(address, "GET", "/", 403, Origin="https://example.invalid")
    request(address, "GET", "/", 403, Origin="https://example.invalid",
            Connection="Upgrade", Upgrade="websocket",
            **{"Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ=="})
    local = f"http://127.0.0.1:{address[1]}"
    assert request(address, "GET", "/greet?name=Jo", 200, Origin=local) == "Hello, Jo!"
    request(address, "POST", "/greet", 400, b"\xff")
    assert request(address, "POST", "/greet", 200, '{"name":"Zoë"}'.encode()) == "Hello, Zoë!"
    with socket.create_connection(address, 5) as client, client.makefile("rb") as reader:
        upgrade(client, reader)
        # Split a UTF-8 scalar across fragments and wait for a pong between them.
        cut = wire.index("🌊".encode()) + 1
        client.sendall(frame(0x01, wire[:cut]) + frame(0x89, b"still here"))
        assert receive(reader, 0x8A) == b"still here"
        client.sendall(frame(0x80, wire[cut:]))
        assert json.loads(receive(reader, 0x81)) == reply
        assert receive(reader, 0x88) == b"\x03\xe8"
    with socket.create_connection(address, 5) as client, client.makefile("rb") as reader:
        upgrade(client, reader)
        client.sendall(b"\x81\x00")
        assert receive(reader, 0x88) == b"\x03\xea"
    with socket.create_connection(address, 5) as client, client.makefile("rb") as reader:
        upgrade(client, reader)
        client.sendall(frame(0x81, b"\xff"))
        assert receive(reader, 0x88) == b"\x03\xef"

with listener("jsonrpc", 4) as address:
    # Include escaped quotes and delimiters before a required second read.
    name = '}"\\][' * 14000 + 'Zoë'
    large = json.dumps(dict(call, id=8, params={"name": name}), ensure_ascii=False).encode()
    with socket.create_connection(address, 5) as client, client.makefile("rb") as reader:
        client.sendall(large)
        assert json.loads(reader.read()) == dict(reply, id=8, result=f"Hello, {name}!")
    for data, expected in [(b"\xff", -32700), (wire, reply), (json.dumps(call).encode(), None)]:
        with socket.create_connection(address, 5) as client, client.makefile("rb") as reader:
            client.sendall(data)
            if expected == -32700:
                client.shutdown(socket.SHUT_WR)
                assert json.loads(reader.read())["error"]["code"] == -32700
            elif expected is None:
                assert reader.read() == b""
            else:
                # A complete request must not require a half-close.
                assert json.loads(reader.read()) == expected
