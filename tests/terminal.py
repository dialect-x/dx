"""Exercises the packaged launcher on a pseudo-terminal with the host's Bash."""

import os
import select
import signal
import subprocess
import sys
import time


def read_prompt(master, expected):
    """Checks all bytes up to the next prompt without relying on terminal timing."""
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
    assert output.replace(b"\r\n", b"\n") == expected, output


master, slave = os.openpty()
try:
    env = dict(os.environ, TERM="dumb", INPUTRC="/dev/null")
    child = subprocess.Popen([sys.argv[1]], stdin=slave, stdout=slave, stderr=slave,
                             env=env, start_new_session=True)
    try:
        read_prompt(master, b"dx> ")
        os.write(master, b"(+ 20 22)\r")
        read_prompt(master, b"(+ 20 22)\n42 : i32/T\ndx> ")
        os.write(master, b"\x04")
        assert child.wait(timeout=10) == 0
    finally:
        if child.poll() is None:
            os.killpg(child.pid, signal.SIGKILL)
            child.wait()
finally:
    os.close(master)
    os.close(slave)
