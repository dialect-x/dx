"""Compare installed TZif files with an independent reader at every transition."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from zoneinfo import ZoneInfo
import json
import struct
import subprocess


def probes(data):
    # Skip the legacy table to locate the signed 64-bit transition times.
    ut, standard, leaps, count, types, chars = struct.unpack_from(">6I", data, 20)
    header = 44 + ut + standard + 8 * leaps + 5 * count + 6 * types + chars
    count, = struct.unpack_from(">I", data, header + 32)
    changes = struct.unpack_from(f">{count}q", data, header + 44)
    for year in [1800, 1900, 1960, 1970, 2000, 2026, 2038, 2100, 2400, 8765]:
        for month in [1, 4, 7, 10]:
            yield datetime(year, month, 1, tzinfo=timezone.utc)
    for change in changes:
        # Omit sentinel times outside the common calendar range.
        if -60_000_000_000 < change < 250_000_000_000:
            for delta in [-1, 0, 1]:
                yield datetime.fromtimestamp(change + delta, timezone.utc)


def check(path, wasm):
    data = path.read_bytes()
    with path.open("rb") as source:
        zone = ZoneInfo.from_file(source)
    times = list(probes(data))
    for start in range(0, len(times), 512):
        batch = times[start:start + 512]
        args = [t.isoformat().replace("+00:00", "Z") for t in batch]
        run = subprocess.run(["wasmtime", wasm, *args], input=data, capture_output=True, timeout=30)
        if run.returncode:
            raise RuntimeError(f"{path}: {run.stderr.decode()}")
        actual = run.stdout.decode().splitlines()
        if len(actual) != len(batch):
            raise AssertionError(f"{path}: expected {len(batch)} timestamps, received {len(actual)}")
        for t, got in zip(batch, actual):
            expected = t.astimezone(zone).isoformat()
            if got != expected:
                raise AssertionError(f"{path} at {t}: expected {expected}, got {got}")
    return len(times)


def main():
    version = json.loads(Path("tools/tzdata.json").read_text())["version"]
    root = Path("lib/tzdata") / version
    files = [p for p in root.rglob("*") if p.is_file() and p.name != ".sha256"]
    if not files:
        raise SystemExit("Run node tools/tzdata.mjs first")
    with TemporaryDirectory() as work:
        wasm = Path(work) / "zone.wasm"
        subprocess.run(["./dx", "build", "examples/zone.dx", "-o", wasm], check=True)
        with ThreadPoolExecutor(4) as pool:
            total = sum(pool.map(lambda path: check(path, wasm), files))
    print(f"{version}: {len(files)} zones and aliases, {total} instants passed")


if __name__ == "__main__":
    main()
