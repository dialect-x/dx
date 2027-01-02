"""Drives bounded pipeline cleanup with inherited pipes as witnesses."""
import os
import select
import signal
import subprocess
import sys
import time


def stage(name):
    signal.alarm(25)
    assert os.getpgrp() == os.getpid()
    if name == "flood":
        os.write(2, b"ready\n")
        while True:
            os.write(1, bytes(16384))
    if name == "drain":
        os.write(2, b"abcd")
        signal.pause()
    if name in ("stopped", "paused"):
        leader = os.getpid()
        if not os.fork():
            # Hold stdout until the host can observe the stopped leader.
            time.sleep(0.3)
            os.close(1)
            while name == "paused":
                os.kill(leader, signal.SIGCONT)
                time.sleep(0.05)
            os._exit(0)
        os.write(2, b"ready\n")
        if name == "stopped":
            os.close(1)
        os.kill(leader, signal.SIGSTOP)
        os.write(1, b"ok")
        os._exit(0)
    if name in ("writer", "leader", "late"):
        ready, notify = os.pipe()
        if not os.fork():
            # Keep stderr until the group is killed or the harness releases stdin.
            signal.alarm(25)
            os.close(ready)
            if name in ("leader", "late"):
                os.close(1)
            os.write(notify, b"+")
            os.close(notify)
            os.read(0, 1)
            os._exit(0)
        os.close(notify)
        assert os.read(ready, 1) == b"+"
        if name == "late":
            os.write(1, b"ok")
        if name in ("writer", "late"):
            os.write(2, b"ready\n")
        os._exit(0)

    # EOF arrives when the first leader exits, while its descendant still holds stderr.
    assert os.read(0, 1) == b""
    os.write(2, b"ready\n")
    if name == "overflow":
        os.write(1, b"abcd")
    os.close(1)
    signal.pause()


def check(command, mode):
    child = subprocess.Popen([*command, mode, sys.executable, __file__],
                             stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                             bufsize=0, start_new_session=True)
    try:
        assert select.select([child.stderr], [], [], 15)[0], mode
        assert child.stderr.readline() == b"ready\n", mode
        assert child.wait(timeout=8) == 0, mode
        assert select.select([child.stderr], [], [], 2)[0], (mode, "surviving descendant")
        assert child.stderr.read(1) == b"", mode
        assert select.select([child.stdout], [], [], 2)[0], mode
        expected = b"overflow\n" if mode in ("overflow", "scope", "drain", "flood") else b"timeout\n"
        assert child.stdout.read(64) == (b"ok" if mode in ("late", "pipe", "inner", "paused") else expected), mode
        print("Verified pipeline cleanup for", mode)
    finally:
        child.stdin.close()
        if child.poll() is None:
            child.kill()
            child.wait()
        child.stdout.close()
        child.stderr.close()


if __name__ == "__main__":
    if sys.argv[1] == "--stage":
        stage(sys.argv[2])
    else:
        for mode in sys.argv[1].split(","):
            check(sys.argv[2:], mode)
