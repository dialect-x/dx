"""Drives real job-control signals from the master of an isolated controlling terminal."""

import errno
import fcntl
import os
from pathlib import Path
import resource
import select
import signal
import struct
import subprocess
import sys
import tempfile
import termios
import time


def stage(name):
    """Runs inside the group and synchronizes with the terminal driver without using its streams."""
    if name == "reader":
        # A resumed terminal read can report EINTR on macOS.
        # Python retries it while the system cat command can exit with an error.
        line = os.read(0, 64)
        assert os.tcgetpgrp(0) == os.getpgrp()
        assert line == b"hello\n", line
        os.write(1, line)
        return
    if name == "plan":
        assert Path.cwd().name == "grant"
        print(input(), os.environ["WORD"])
        return
    if name == "binary":
        sys.stdout.buffer.write(bytes(range(256)) * 1024)
        sys.exit(130)
    if name in ("stop-source", "int-source"):
        tty = 0
        if name == "int-source":
            assert sys.stdin.buffer.read() == b"\0\xff\n"
            tty = os.open("/dev/tty", os.O_RDWR)
        assert os.tcgetpgrp(tty) == os.getpgrp()
        settings = termios.tcgetattr(tty)
        assert settings[3] & termios.ECHO
        settings[3] &= ~termios.ECHO
        termios.tcsetattr(tty, termios.TCSANOW, settings)
        if tty:
            os.close(tty)
        signal.signal(signal.SIGINT, signal.SIG_DFL)
        assert os.write(1, b"partial") == 7
    if name in ("stop-sink", "int-sink"):
        # Only the first stage reacts to the key.
        # Keep the pipe open for the stop and close it before the interruption.
        signal.signal(signal.SIGTSTP, signal.SIG_IGN)
        signal.signal(signal.SIGINT, signal.SIG_IGN)
        assert os.read(0, 7) == b"partial"
        assert os.write(1, b"partial") == 7
        if name == "int-sink":
            os.close(1)
    if name == "hold":
        signal.signal(signal.SIGHUP, signal.SIG_IGN)
    if name in ("modes", "terminate", "echo"):
        assert os.tcgetpgrp(0) == os.getpgrp()
        settings = termios.tcgetattr(0)
        assert settings[3] & termios.ECHO
        if name == "echo":
            return
        settings[3] &= ~termios.ECHO
        termios.tcsetattr(0, termios.TCSANOW, settings)
    with open(name + ".pid", "x") as out:
        print(os.getpid(), file=out)
    if name in ("modes", "stop", "left", "right"):
        os.kill(os.getpid(), signal.SIGSTOP)
    if name == "modes":
        assert os.tcgetpgrp(0) == os.getpgrp()
        assert not termios.tcgetattr(0)[3] & termios.ECHO
    if name in ("left", "right", "first"):
        with open(name, "rb") as gate:
            assert gate.read() == b"go"
    if name in ("last", "right"):
        sys.exit(23)
    if name == "code":
        sys.exit(130)
    if name in ("hold", "terminate", "stop-source", "stop-sink", "int-source", "int-sink"):
        while True:
            signal.pause()


def wait_for(test, label):
    """Waits for a protocol event with a bounded deadline."""
    deadline = time.monotonic() + 8
    while not (result := test()):
        if time.monotonic() >= deadline:
            raise AssertionError(label)
        time.sleep(0.01)
    return result


def pid(name):
    """Reads a stage's PID only after the child has published it."""
    path = Path(name + ".pid")
    return int(wait_for(lambda: path.exists() and path.read_text().strip(), name))


def gone(child):
    """Checks for reaping because even a zombie still has a PID."""
    def missing():
        try:
            os.kill(child, 0)
        except ProcessLookupError:
            return True
        return False

    wait_for(missing, ("unreaped child", child))


def gate(name):
    """Opens a FIFO only once the resumed stage has reached its read."""
    def connect():
        try:
            return os.open(name, os.O_WRONLY | os.O_NONBLOCK)
        except OSError as error:
            if error.errno != errno.ENXIO:
                raise
            return None

    return os.fdopen(wait_for(connect, name), "wb")


def modes(fd):
    """Ignores the pending input flag macOS can retain until the next read."""
    settings = termios.tcgetattr(fd)
    if sys.platform == "darwin":
        settings[3] &= ~getattr(termios, "PENDIN", 0)
    return settings


def terminal(case, command):
    """Owns the session and gives the command a separate foreground group."""
    master, slave = os.openpty()
    fcntl.ioctl(slave, termios.TIOCSCTTY, 0)
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 24, 80, 0, 0))
    settings = termios.tcgetattr(slave)
    settings[3] |= termios.TOSTOP
    termios.tcsetattr(slave, termios.TCSANOW, settings)
    original = modes(slave)
    for name in ("first", "left", "right"):
        os.mkfifo(name)

    def start():
        if case in ("denied", "missing", "fork", "join", "handoff"):
            soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
            resource.setrlimit(resource.RLIMIT_NOFILE, (min(soft, 128), hard))
        os.setpgrp()
        signal.signal(signal.SIGTTOU, signal.SIG_IGN)
        os.tcsetpgrp(slave, os.getpgrp())
        signal.signal(signal.SIGTTOU, signal.SIG_DFL)

    def send(data):
        assert os.write(master, data) == len(data)

    def expect(text):
        assert select.select([child.stdout], [], [], 10)[0], (case, text)
        actual = child.stdout.readline()
        assert actual == text.encode() + b"\n", (case, text, actual, child.poll())

    def prompt():
        assert os.tcgetpgrp(slave) == child.pid, case
        assert modes(slave) == original, case

    def foreground():
        def transferred():
            group = os.tcgetpgrp(slave)
            return group > 1 and group != child.pid and group != os.getpgrp() and group

        return wait_for(transferred, ("no foreground group", case))

    def echo(data):
        seen = b""
        while data not in seen:
            assert select.select([master], [], [], 8)[0], (case, data, seen[-60:])
            seen += os.read(master, 4096)
            assert len(seen) < 65536

    def descriptors():
        directory = Path("/proc") / str(child.pid) / "fd"
        return sorted(os.readlink(p) for p in directory.iterdir()) if directory.exists() else []

    def processes():
        rows = subprocess.check_output(["ps", "-A", "-o", "pid=,ppid=,pgid=,comm="], text=True)
        for row in rows.splitlines():
            p, parent, group, cmd = row.split(None, 3)
            yield int(p), int(parent), int(group), os.path.basename(cmd)

    source, writer = os.pipe() if case in ("pipe", "scoped-pipe") else (slave, None)
    os.environ["DX_TEST_JOB_FAULT"] = case
    if case == "tasks":
        Path("data").mkdir()
        Path("data/names.txt").write_bytes(b"Zoe\nAda\nZoe\n")
    else:
        command = [*command, case, sys.executable, __file__, os.environ["SLEEP_BIN"]]
    child = subprocess.Popen(command, stdin=source, stdout=subprocess.PIPE, bufsize=0,
                             stderr=subprocess.PIPE if case == "tasks" else None,
                             preexec_fn=start, pass_fds=(slave,) if source != slave else ())
    try:
        if case == "tasks":
            def command_line(line, *reports):
                send(line.encode() + b"\r")
                echo(b"jobs> ")
                assert os.tcgetpgrp(slave) == child.pid
                for report in reports:
                    assert select.select([child.stderr], [], [], 3)[0], report
                    output = child.stderr.readline()
                    assert output == report.encode() + b"\n", (report, output)

            def start_report(command):
                send(command + b"\r")
                group = foreground()
                # The terminal handoff precedes release of the launch barrier.
                # Wait for the reader to consume a line before issuing a control key.
                send(b"Lin\n")
                echo(b"Lin")
                wait_for(lambda: fcntl.ioctl(slave, termios.FIONREAD, bytes(4)) == bytes(4),
                         "the reader did not consume its first line")
                return group

            echo(b"jobs> ")
            group = start_report(b"list")
            send(b"\x1a")
            stopped = f"stopped {int(signal.SIGTSTP)}"
            echo(b"jobs> ")
            assert child.stderr.readline() == f"list  {stopped} | {stopped}\n".encode()
            command_line("jobs", f"list  {stopped} | {stopped}")
            command_line("save", "Started save.")
            command_line("wait save", "save  exit 0 | exit 0")
            assert Path("data/report.txt").read_bytes() == b"Ada\nZoe\n"
            send(b"fg list\r")
            assert foreground() == group
            send(b"Ada\n\x04")
            expect("Ada")
            expect("Lin")
            echo(b"jobs> ")
            assert child.stderr.readline() == b"list  exit 0 | exit 0\n"
            command_line("jobs", "No jobs.")
            command_line("fg list", "No job named list.")
            start_report(b"duplicates")
            send(b"Ada\nLin\n\x04")
            expect("Lin")
            echo(b"jobs> ")
            assert child.stderr.readline() == b"duplicates  exit 0 | exit 0\n"
            start_report(b"count")
            send(b"\x1a")
            echo(b"jobs> ")
            assert child.stderr.readline() == b"Count cancelled.\n"
            command_line("jobs", "No jobs.")
            start_report(b"count")
            send(b"Ada\nLin\n\x04")
            expect("2")
            echo(b"jobs> ")
            send(b"quit\r")
        elif case == "group":
            group = foreground()

            def members():
                procs = {p: name for p, _, g, name in processes() if g == group}
                return procs if sorted(procs.values()) == ["cat", "sleep"] else None

            pair = wait_for(members, ("missing stage", group))
            assert pair[group] == "sleep"
            send(b"\x1a")
            expect(f"stopped {int(signal.SIGTSTP)}")
            prompt()
            send(b"\n")
            expect("running")
            prompt()
            send(b"\n")
            assert foreground() == group
            send(b"\x03")
            for p in pair:
                gone(p)
        elif case == "capture":
            expect("before")
            prompt()
            held = pid("hold")
            with gate("first") as first:
                before = descriptors()
                send(b"\n")
                for name, key, report in (("stop", b"\x1a", f"cancelled {int(signal.SIGTSTP)}"),
                                          ("int", b"\x03", "interrupted")):
                    source_pid = pid(name + "-source")
                    sink_pid = pid(name + "-sink")
                    assert foreground() == source_pid == os.getpgid(sink_pid)
                    assert not modes(slave)[3] & termios.ECHO
                    if name == "stop":
                        first.write(b"go")
                        first.close()
                        gone(pid("first"))
                    send(key)
                    expect(report)
                    prompt()
                    gone(source_pid)
                    gone(sink_pid)
                    assert os.getpgid(held) == held
                    assert descriptors() == before
                    send(b"\n")
        elif case == "modes":
            expect("echo")
            prompt()
            send(b"\n")
        elif case == "twins":
            expect("both stopped")
            prompt()
            send(b"\n")
            with gate("right") as right, gate("left") as left:
                assert foreground() == pid("left") == os.getpgid(pid("right"))
                right.write(b"go")
                right.close()
                gone(pid("right"))
                assert foreground() == pid("left")
                left.write(b"go")
        elif case == "reader":
            expect(f"read {int(signal.SIGTTIN)}")
            prompt()
            send(b"\n")
            foreground()
            send(b"hello\n")
            expect("hello")
        elif case == "idle":
            echo(b"job> ")
            send(b"half")
            echo(b"half")
            gone(pid("last"))
            with gate("first") as first:
                first.write(b"go")
            gone(pid("first"))
            assert not select.select([child.stdout], [], [], 0)[0]
            send(b" done\r")
        elif case == "busy":
            expect("busy")
            prompt()
            gone(pid("code"))
            send(b"\x03")
        elif case in ("record", "pipe", "scoped-pipe"):
            if case == "scoped-pipe":
                expect("before")
                before = descriptors()
                os.write(writer, b"\n")
            expect("reading")
            prompt()
            if case == "record":
                send(b"partial")
                echo(b"partial")
            else:
                os.write(writer, b"partial")
                wait_for(lambda: fcntl.ioctl(source, termios.FIONREAD, bytes(4)) == bytes(4), "pipe not read")
            send(b"\x03")
            expect("cancelled")
            if case == "scoped-pipe":
                assert descriptors() == before
            os.write(writer if writer is not None else master, b"\n")
        elif case == "wait":
            expect("waiting")
            prompt()
            held = pid("hold")
            send(b"\x03")
            expect("interrupted")
            prompt()
            assert os.getpgid(held) == held
            send(b"\n")
        elif case in ("denied", "missing", "fork", "join", "handoff", "restore", "restore-capture", "continue"):
            expect("before")
            before = descriptors()
            send(b"\n")
            expect("after")
            prompt()
            assert not Path("marker.pid").exists()
            assert not Path("last.pid").exists()
            if case != "continue":
                assert not [p for p, parent, _, _ in processes() if parent == child.pid]
            assert descriptors() == before, case
            send(b"\n")
        elif case in ("terminate", "terminate-capture"):
            assert foreground() == pid("terminate")
            assert not modes(slave)[3] & termios.ECHO
            child.terminate()
        elif case in ("exit", "eof", "throw"):
            expect("leave")
            prompt()
            pid("hold")
            send(b"\x04")
        if case not in ("exit", "terminate", "terminate-capture", "tasks"):
            expect("done")
        status = child.wait(timeout=3)
        expected = -signal.SIGTERM if case in ("terminate", "terminate-capture") else 42 if case == "exit" else 0
        assert status == expected, (case, status)
        prompt()
        assert not Path("marker.pid").exists()
        for path in Path(".").glob("*.pid"):
            gone(int(path.read_text()))
        assert not child.stdout.read()
    except Exception:
        if child.stderr is not None and select.select([child.stderr], [], [], 0)[0]:
            pending = os.read(child.stderr.fileno(), 4096)
            if pending:
                print(f"{case} stderr before failure: {pending!r}", file=sys.stderr)
        raise
    finally:
        if child.poll() is None:
            child.kill()
            child.wait()
        signal.signal(signal.SIGHUP, signal.SIG_IGN)
        if writer is not None:
            os.close(writer)
            os.close(source)
        os.close(master)
        os.close(slave)


if __name__ == "__main__":
    if sys.argv[1] == "--stage":
        stage(sys.argv[2])
    elif sys.argv[1] == "--batch":
        response = subprocess.check_output([*sys.argv[3:], "probe"], start_new_session=True, timeout=30)
        if sys.argv[2] == "denied":
            assert response == b"denied\n", response
        else:
            assert response.startswith(b"host "), response
    elif sys.argv[1] == "--session":
        terminal(sys.argv[2], sys.argv[3:])
    else:
        failed = []
        for case in sys.argv[1].split(","):
            with tempfile.TemporaryDirectory() as directory:
                result = subprocess.run([sys.executable, "-IS", __file__, "--session", case, *sys.argv[2:]],
                                        cwd=directory, start_new_session=True, timeout=45)
            if result.returncode:
                failed.append(case)
            else:
                print("Verified", case, flush=True)
        if failed:
            sys.exit("Failed terminal sessions: " + ", ".join(failed))
