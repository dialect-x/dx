"""Compare the actual paired Wasm exports against independent scalar TA-Lib calls."""

from argparse import ArgumentParser
from pathlib import Path
from statistics import median
from subprocess import run
from tempfile import TemporaryDirectory
from time import perf_counter_ns

import numpy as np
import talib
import wasmtime

ROOT = Path(__file__).resolve().parents[1]


def instantiate(path):
    config = wasmtime.Config()
    config.wasm_gc = True
    config.wasm_function_references = True
    config.wasm_tail_call = True
    engine = wasmtime.Engine(config)
    store = wasmtime.Store(engine)
    module = wasmtime.Module.from_file(engine, str(path))
    assert not module.imports
    return store, wasmtime.Instance(store, module, []).exports(store)


def fixtures():
    rng = np.random.default_rng(425)
    for n in (0, 1, 2, 3, 14, 15, 255, 4096, 4097, 65536):
        yield 100 + rng.normal(size=(n, 2)).cumsum(axis=0)
    t = np.arange(300, dtype=float)
    yield np.column_stack((t, -t))
    yield np.column_stack((np.ones_like(t), t % 2))
    yield np.column_stack((t == 150, t >= 150)).astype(float)
    yield np.column_stack((t % 7, 1e6 + (t % 13) / 128))


def check(store, exports):
    memory = exports["memory"]
    errors = {}
    for name in ("sma", "ema", "rsi"):
        f = exports[name]
        memory.write(store, bytes(range(64)))
        for count, period in ((-1, 2), (4097, 2), (4, -1), (4, 0), (4, 1)):
            assert f(store, count, period) == -1
            assert memory.read(store, 0, 64) == bytes(range(64))
        errors[name] = 0.0

    checked = 0
    for rows in fixtures():
        n = len(rows)
        raw = rows.astype("<f8").tobytes()
        pages = (n + 4095) // 4096
        if pages > memory.size(store):
            memory.grow(store, pages - memory.size(store))
        for period in sorted({2, 3, 14, 20, 99, max(2, n - 1), max(2, n), n + 2}):
            for name, reference in (("sma", talib.SMA), ("ema", talib.EMA), ("rsi", talib.RSI)):
                skip = period if name == "rsi" else period - 1
                memory.write(store, raw)
                count = exports[name](store, n, period)
                assert count == max(0, n - skip), (name, n, period, count)
                assert memory.read(store, count * 16, n * 16) == raw[count * 16:]
                if count == 0:
                    continue
                values = np.frombuffer(memory.read(store, 0, count * 16), dtype="<f8").reshape(-1, 2)
                for lane in range(2):
                    expected = reference(rows[:, lane], timeperiod=period)[skip:]
                    assert np.isfinite(expected).all()
                    np.testing.assert_allclose(values[:, lane], expected, rtol=5e-14, atol=1e-12,
                                               err_msg=f"{name} rows={n} period={period} lane={lane}")
                    errors[name] = max(errors[name], float(np.max(np.abs(values[:, lane] - expected))))
                    checked += count
    print(f"Checked {checked:,} values against TA-Lib {talib.__version__}")
    print("Maximum absolute errors", errors)


def measure(store, exports):
    """Time one host call including both staging copies and the WasmGC allocation."""
    n = 65536
    raw = np.random.default_rng(425).normal(size=(n, 2)).cumsum(axis=0).astype("<f8").tobytes()
    memory = exports["memory"]
    if memory.size(store) < n // 4096:
        memory.grow(store, n // 4096 - memory.size(store))
    for name in ("sma", "ema", "rsi"):
        samples = []
        fn = exports[name]
        for _ in range(23):
            memory.write(store, raw)
            start = perf_counter_ns()
            count = fn(store, n, 20)
            samples.append(perf_counter_ns() - start)
            assert count == n - 20 + int(name != "rsi")
        print(f"{name} {n:,} rows, median host call {median(samples[4:]) / 1e6:.3f} ms")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--timings", action="store_true", help="also measure a resident Wasm instance")
    args = parser.parse_args()
    with TemporaryDirectory() as tmp:
        for module in ("indicator", "kernel"):
            path = Path(tmp) / (module + ".wasm")
            run(["./dx", "build", "--module", f"support/vendor/technical-analysis/{module}.dx", "-o", path],
                cwd=ROOT, check=True)
            print(f"{module}.wasm {path.stat().st_size} bytes")
            if module == "kernel":
                store, exports = instantiate(path)
                check(store, exports)
                if args.timings:
                    measure(store, exports)
