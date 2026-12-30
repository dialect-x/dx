"""Compare installed TZif files with an independent reader at every transition."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from zoneinfo import ZoneInfo
import argparse
import json
import struct
import subprocess


SECOND = timedelta(seconds=1)

# Include recurring half-hour rules and shifts unrelated to daylight saving.
REJECTIONS = {
    "Australia/Lord_Howe": [("2026-04-05T01:45:00", "repeated"), ("2026-10-04T02:15:00", "skipped")],
    "Pacific/Apia": [("1892-07-04T12:00:00", "repeated"), ("2011-12-30T12:00:00", "skipped")],
    "Asia/Kathmandu": [("1986-01-01T00:07:00", "skipped")],
    "Europe/Kyiv": [("1990-07-01T01:30:00", "repeated")],
}


def probes(data, zone):
    # Skip the legacy table to locate the signed 64-bit transition times.
    ut, standard, leaps, count, types, chars = struct.unpack_from(">6I", data, 20)
    header = 44 + ut + standard + 8 * leaps + 5 * count + 6 * types + chars
    count, = struct.unpack_from(">I", data, header + 32)
    changes = struct.unpack_from(f">{count}q", data, header + 44)
    instants = [datetime(year, month, 1, tzinfo=timezone.utc)
                for year in [1800, 1900, 1960, 1970, 2000, 2026, 2038, 2100, 2400, 8765]
                for month in [1, 4, 7, 10]]
    walls = {t.replace(tzinfo=None) for t in instants}
    for change in changes:
        # Omit sentinel times outside the common calendar range.
        if not -60_000_000_000 < change < 250_000_000_000:
            continue
        t = datetime.fromtimestamp(change, timezone.utc)
        instants.extend([t - SECOND, t, t + SECOND])
        # Compute both edges of the affected wall interval without assuming a one-hour jump.
        before = (t - SECOND).astimezone(zone).replace(tzinfo=None) + SECOND
        after = t.astimezone(zone).replace(tzinfo=None)
        lo, hi = sorted((before, after))
        middle = lo + SECOND * ((hi - lo) // SECOND // 2)
        walls.update([lo - SECOND, lo, middle, hi - SECOND, hi])
    return instants, walls


def compare(path, wasm, data, pairs, *flags):
    for start in range(0, len(pairs), 512):
        batch = pairs[start:start + 512]
        args = [value for value, _ in batch]
        run = subprocess.run(["wasmtime", wasm, *flags, *args], input=data, capture_output=True, timeout=30)
        if run.returncode:
            raise RuntimeError(f"{path}: {run.stderr.decode()}")
        actual = run.stdout.decode().splitlines()
        if len(actual) != len(batch):
            raise AssertionError(f"{path}: expected {len(batch)} timestamps, received {len(actual)}")
        for (value, expected), got in zip(batch, actual):
            if got != expected:
                raise AssertionError(f"{path} {flags} at {value}: expected {expected}, got {got}")


def utc_text(instant):
    return instant.isoformat().replace("+00:00", "Z")


def check(path, wasm):
    data = path.read_bytes()
    with path.open("rb") as source:
        zone = ZoneInfo.from_file(source)
    instants, walls = probes(data, zone)
    compare(path, wasm, data, [(utc_text(t), t.astimezone(zone).isoformat()) for t in instants])

    for value, kind in REJECTIONS.get("/".join(path.parts[-2:]), []):
        walls.add(datetime.fromisoformat(value))
        run = subprocess.run(["wasmtime", wasm, "--resolve", "reject", value],
                             input=data, capture_output=True, timeout=30)
        if run.returncode != 1 or run.stdout or f"{kind} local time" not in run.stderr.decode():
            raise AssertionError(f"{path} at {value}: expected {kind} local time, got {run}")

    earlier, later, compatible = [], [], []
    for wall in sorted(walls):
        # The two fold values map in opposite orders for gaps and overlaps.
        candidates = [wall.replace(tzinfo=zone, fold=f).astimezone(timezone.utc) for f in (0, 1)]
        first, last = sorted(candidates)
        # The pre-transition offset selects the later instant in a gap and the earlier one in a fold.
        compatible.append((wall.isoformat(), utc_text(candidates[0])))
        earlier.append((wall.isoformat(), utc_text(first)))
        later.append((wall.isoformat(), utc_text(last)))
    compare(path, wasm, data, earlier, "--resolve", "earlier")
    compare(path, wasm, data, later, "--resolve", "later")
    compare(path, wasm, data, compatible, "--resolve", "compatible")
    return len(instants), len(walls)


def main():
    version = json.loads(Path("tools/tzdata.json").read_text())["version"]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("lib/tzdata"), help="parent of the installed release")
    root = parser.parse_args().output / version
    files = [p for p in root.rglob("*") if p.is_file() and p.name != ".sha256"]
    if not files:
        raise SystemExit("Run tools/tzdata.sh first")
    with TemporaryDirectory() as work:
        wasm = Path(work) / "zone.wasm"
        subprocess.run(["./dx", "build", "tests/fixtures/cli/zone.dx", "-o", wasm], check=True)
        with ThreadPoolExecutor() as pool:
            instants, walls = zip(*pool.map(lambda path: check(path, wasm), files))
    print(f"{version}: {len(files)} zones and aliases, {sum(instants)} instants and {sum(walls)} wall times passed")


if __name__ == "__main__":
    main()
