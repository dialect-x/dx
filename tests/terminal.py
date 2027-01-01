"""Exercises the packaged launcher on a pseudo-terminal with the host's Bash."""

import fcntl
import os
import select
import signal
import struct
import subprocess
import sys
import termios
import time


def read_prompt(master):
    """Reads all bytes up to the next prompt without relying on terminal timing."""
    deadline = time.monotonic() + 30
    output = b""
    while not output.endswith(b"dx> "):
        remaining = max(0, deadline - time.monotonic())
        if not select.select([master], [], [], remaining)[0]:
            raise TimeoutError(output)
        part = os.read(master, 4096)
        if not part or len(output) > 4096:
            raise AssertionError(output)
        output += part
    return output.replace(b"\r\n", b"\n")


def finish(master, child):
    """Drains the last echo while waiting for the launcher to exit."""
    deadline = time.monotonic() + 10
    output = bytearray()
    try:
        while child.poll() is None or select.select([master], [], [], 0)[0]:
            if time.monotonic() >= deadline:
                raise TimeoutError("Launcher did not exit after the last command")
            if select.select([master], [], [], 0.05)[0]:
                # A macOS terminal can stay readable at EOF until the parent closes it.
                part = os.read(master, 4096)
                if not part:
                    break
                output.extend(part)
                if output.endswith(b"dx> ") or len(output) > 4096:
                    raise AssertionError("Unexpected output after the last command")
        if child.wait(timeout=max(0, deadline - time.monotonic())) != 0:
            raise AssertionError(f"Prompt exited with status {child.returncode}")
    finally:
        sys.stdout.buffer.write(output.replace(b"\r\n", b"\n"))


def replay(master, child):
    """Sends one input line per prompt and records the terminal until the last command exits."""
    for line in sys.stdin.buffer:
        sys.stdout.buffer.write(read_prompt(master))
        os.write(master, line.rstrip(b"\n") + b"\r")
    finish(master, child)


master, slave = os.openpty()
try:
    # Give Readline a stable width even on hosts with no parent terminal.
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 24, 100, 0, 0))
    env = dict(os.environ, TERM="dumb", INPUTRC="/dev/null")
    replaying = sys.argv[2:3] == ["--replay"]
    args = [sys.argv[1], *sys.argv[3:]] if replaying else [sys.argv[1]]
    child = subprocess.Popen(args, stdin=slave, stdout=slave, stderr=slave,
                             env=env, start_new_session=True)
    try:
        if replaying:
            replay(master, child)
        else:
            greeting = read_prompt(master)
            assert greeting == b"dx> ", greeting
            os.write(master, b"(+ 20 22)\r")
            answer = read_prompt(master)
            assert answer == b"(+ 20 22)\n42 : i32/T\ndx> ", answer
            os.write(master, b"\x04")
            status = child.wait(timeout=10)
            assert status == 0, status
    finally:
        if child.poll() is None:
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except (PermissionError, ProcessLookupError):
                if child.poll() is None:
                    child.kill()
            child.wait()
finally:
    os.close(master)
    os.close(slave)
