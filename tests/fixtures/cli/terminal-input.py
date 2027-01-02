"""Checks editable terminal input with independent command streams and a controlling PTY."""

import fcntl
import os
import select
import signal
import struct
import subprocess
import sys
import termios
import time


def until(fd, suffix, timeout=5):
    """Waits for the actual echo or prompt before sending the next key."""
    data = bytearray()
    deadline = time.monotonic() + timeout
    while not data.endswith(suffix):
        wait = max(0, deadline - time.monotonic())
        if len(data) > 262144 or not select.select([fd], [], [], wait)[0]:
            raise AssertionError((suffix, bytes(data[-160:])))
        block = os.read(fd, 16384)
        if not block:
            raise AssertionError(("unexpected EOF", data[-160:]))
        data.extend(block)
    return bytes(data)


def modes(fd):
    """Reads terminal settings without the flag that macOS sets until the next line is read."""
    settings = termios.tcgetattr(fd)
    if sys.platform == "darwin":
        settings[3] &= ~getattr(termios, "PENDIN", 0)
    return settings


def send(fd, data):
    """Writes a complete paste even when the terminal accepts only a prefix."""
    offset = 0
    while offset < len(data):
        if not select.select([], [fd], [], 5)[1]:
            raise AssertionError(("input stalled", offset))
        offset += os.write(fd, data[offset:])


def interact(master, child, case):
    """Runs one conversation and returns the expected final stdout."""
    if case == "exit":
        return b""
    if case in ("scopes", "background"):
        return b"closed\n" if case == "scopes" else b"background\npipe batch\n"
    if case == "prompt":
        prompt = b"tasks> "
        until(master, prompt, 45)
        for keys in (b"duplicates", b"unknown", b"\x1b[A"):
            send(master, keys + b"\r")
            until(master, prompt)
        send(master, b"partial")
        until(master, b"partial")
        send(master, b"\x03")
        until(master, prompt)
        for keys in (b"list", b"save"):
            send(master, keys + b"\r")
            until(master, prompt)
        send(master, b"quit\r")
        return b"Ada\nLin\nAda\nLin\nAda\nLin\nSam\n"
    prompt = b"go> "
    until(master, prompt, 45)
    output = child.stdout.fileno()

    def submit(keys, expected):
        # Drain the display while pasting and keep any part of the next prompt read before stdout.
        pending = memoryview(keys)
        display = bytearray()
        reply = bytearray()
        deadline = time.monotonic() + 10
        while pending or not reply.endswith(b"\n") or not display.endswith(prompt):
            wait = deadline - time.monotonic()
            if wait <= 0 or max(len(reply), len(display)) > 262144:
                raise AssertionError((len(pending), reply[-80:], display[-80:]))
            reads, writes, _ = select.select([master, output], [master] if pending else [], [], wait)
            for fd in reads:
                block = os.read(fd, 16384)
                if not block:
                    raise AssertionError(("unexpected EOF", reply[-80:], display[-80:]))
                if fd == master:
                    display.extend(block)
                else:
                    reply.extend(block)
            if writes:
                pending = pending[os.write(master, pending[:512]):]
        assert reply == expected + b"\n", (reply[:100], len(reply), len(expected))

    if case == "cancel":
        submit(b"keep\r", b"line keep")
        for _ in range(20):
            send(master, b"partial")
            until(master, b"partial")
            submit(b"\x03", b"cancel")
            submit(b"\x1b[A\r", b"line keep")
    elif case == "narrow":
        send(master, b"partial")
        until(master, b"partial")
        submit(b"\x15abc\x01\x1b[C\x0b!\r", b"line a!")
    elif case == "failure":
        send(master, b"fail\r")
        return b"failure\npipe batch\n"
    elif case == "invalid":
        send(master, b"\xf0\x9f\r")
        return b"invalid\npipe batch\n"
    elif case == "short":
        submit("🌱🌱🌱\r".encode(), "line 🌱🌱🌱".encode())
        send(master, "🌱🌱🌱!".encode())
        return b"long\npipe batch\n"
    elif case == "disabled":
        submit(b"one\r", b"line one")
        submit(b"\x1b[A\r", b"blank")
    elif case == "signal":
        child.terminate()
        return b""
    else:
        send(master, b'"first\r')
        until(master, b"..> ")
        submit('last"🌱\r'.encode(), 'line "first\\nlast"🌱'.encode())
        submit(b"\r", b"blank")
        submit(b"\x1b[A\x7f!\r", b'line "first\\nlast"!')
        send(master, b'"discard\r')
        until(master, b"..> ")
        send(master, b"partial")
        until(master, b"partial")
        submit(b"\x03", b"cancel")
        submit(b"\x1b[A\r", b'line "first\\nlast"!')
        submit(b"pre\x1b[A\x1b[Bfix\r", b"line prefix")
        submit(b"a\x1b[Db\x1b[Cc\x01\x1b[3~\x05!\r", b"line ac!")
        submit(b"\x1b[A\x1b[A\x1b[A\r", b"line prefix")
        submit("ab👩🏽‍💻é\x7f\x7f\r".encode(), b"line ab")
        # Text after a lone Escape or an unfinished sequence keeps all of its bytes.
        submit("a\x1bé\x1b[🌱b\r".encode(), "line aé🌱b".encode())
        # The first read ends with a joiner, so the next one must still complete the same emoji.
        send(master, "🌱\x01👩\u200d".encode())
        until(master, "👩\u200d🌱".encode())
        submit("💻!\r".encode(), "line 👩\u200d💻!🌱".encode())
        long_line = b"q" * 16383 + "🌱".encode() + b"tail" * 3000
        submit(long_line + b"\r", b"line " + long_line)
        send(master, b"a\r\nb\r")
        assert until(output, b"line b\n") == b"line a\nline b\n"
        until(master, prompt)
    send(master, b"\x04")
    return b"eof\npipe batch\n"


def session(case, argv):
    """Runs inside a new session so the test can verify the foreground group on return."""
    master, slave = os.openpty()
    try:
        fcntl.ioctl(slave, termios.TIOCSCTTY, 0)
        columns = 12 if case == "narrow" else 80
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 24, columns, 0, 0))
        settings = termios.tcgetattr(slave)
        settings[3] |= termios.TOSTOP
        termios.tcsetattr(slave, termios.TCSANOW, settings)
        original = modes(slave)
        group = os.tcgetpgrp(slave)
        assert group == os.getpgrp()
        start = os.setpgrp if case == "background" else None
        child = subprocess.Popen([*argv, case], stdin=subprocess.PIPE, stdout=subprocess.PIPE, preexec_fn=start)
        try:
            child.stdin.write(b"batch")
            child.stdin.close()
            expected = interact(master, child, case)
            status = child.wait(timeout=10)
            assert status == {"signal": -signal.SIGTERM, "exit": 42}.get(case, 0), (case, status)
            actual = child.stdout.read()
            assert actual == expected, (case, actual, expected)
            assert modes(slave) == original, case
            assert os.tcgetpgrp(slave) == group, case
        finally:
            if child.poll() is None:
                child.kill()
                child.wait()
    finally:
        signal.signal(signal.SIGHUP, signal.SIG_IGN)
        os.close(slave)
        os.close(master)


def run(case, argv):
    """Starts a fresh controlling session and enforces a wall-clock bound."""
    subprocess.run([sys.executable, "-IS", __file__, "--session", case, *argv],
                   start_new_session=True, check=True, timeout=75)


if __name__ == "__main__":
    if sys.argv[1] == "--session":
        session(sys.argv[2], sys.argv[3:])
    elif sys.argv[1] == "--batch":
        result = subprocess.run([*sys.argv[3:], "batch"], input=b"batch", stdout=subprocess.PIPE,
                                check=True, start_new_session=True, timeout=45)
        assert result.stdout == sys.argv[2].encode() + b"\npipe batch\n", result.stdout
    elif sys.argv[1] == "--tasks":
        run("prompt", sys.argv[2:])
        print("Verified a report, recall, cancellation and saving in the generated tasks project")
    elif sys.argv[1] == "--stress":
        for _ in range(25):
            run("cancel", sys.argv[2:])
        print("Verified 500 immediate cancellations in 25 fresh terminal sessions")
    elif sys.argv[1] == "--native":
        for case in ("edit", "short", "invalid", "failure", "disabled", "scopes", "background", "signal", "exit", "narrow"):
            run(case, sys.argv[2:])
        print("Verified editing, history, limits, foreground ownership and terminal restoration")
    else:
        run("edit", sys.argv[1:])
        print("Verified interactive input alongside piped stdin")
