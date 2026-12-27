# Paired indicators

[Documentation](../docs/index.md) · [Verification](README.md) · [Glossary](../docs/glossary.md)

The [optional Python check](indicator.py) compiles the [technical analysis package](https://github.com/dialect-x/pkg/tree/main/stable/finance/technical-analysis) and invokes its exported Wasm functions through Wasmtime.
It compares each lane separately with TA-Lib using the default initialization settings.
The pinned reference version returns 50 for a flat RSI window.
Older versions can differ on this case.

Run from the repository root with Python 3.14 and the self-hosted compiler.
The temporary environment keeps the comparison libraries outside the project.

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -r -- "$work"' EXIT
  python3 -m venv "$work/env"
  "$work/env/bin/python" -m pip install --only-binary=:all: numpy==2.5.5 TA-Lib==0.8.4 wasmtime==51.0.0
  "$work/env/bin/python" verify/indicator.py --timings
)
```

The script checks output counts, invalid requests, unchanged suffixes, memory growth and 2,249,518 individual values.
It covers trends, flat histories, isolated moves, step changes, alternating series and seeded random walks.
It allows absolute error of 1e-12 plus 5e-14 times the magnitude of the reference value.
The [ordinary dX tests](../support/vendor/technical-analysis/indicator.test.dx) require no Python dependencies.
