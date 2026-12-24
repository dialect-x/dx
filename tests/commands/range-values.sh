#!/usr/bin/env bash
# Checks written offsets, expanded forms and diagnostics from the standalone reader.
set -euo pipefail
cd -- "$(dirname -- "$0")/../.."
python3 -I - <<'PY'
import json
from pathlib import Path
import subprocess
import tempfile


def run(source, *args, error=''):
    result = subprocess.run(['wasmtime', 'run', '-W', 'gc=y,function-references=y,tail-call=y',
                             module, *args], input=source.encode(), capture_output=True)
    assert result.returncode == int(bool(error)), (source, result)
    assert result.stderr == error.encode(), (source, result.stderr)
    if error:
        assert not result.stdout, (source, result.stdout)
    else:
        return json.loads(result.stdout)


with tempfile.TemporaryDirectory(prefix='dx ranges ') as directory:
    module = Path(directory) / 'ranges.wasm'
    subprocess.run(['./dx', 'build', 'compiler/range.dx', '-o', module], check=True)
    nested = '; ]\r\n(😀 ["a\\"b" -0])'
    assert run(nested) == [[6, 8], [10, 16], [17, 19], [9, 20], [5, 21]]
    assert run(nested, '--values') == [
        [5, 21, 'group', 40, 2], [6, 8, 'symbol', '😀'],
        [9, 20, 'group', 91, 3], [9, 10, 'symbol', 'list'],
        [10, 16, 'text', 'a"b'], [17, 19, 'number', '-0', '-9223372036854775808'],
    ]
    assert run('[😀 😀]', '--values') == [
        [0, 7, 'group', 91, 3], [0, 1, 'symbol', 'list'],
        [1, 3, 'symbol', '😀'], [4, 6, 'symbol', '😀'],
    ]
    assert run('(new {:x})', '--values') == [
        [0, 10, 'group', 40, 2], [1, 4, 'symbol', 'new'], [5, 9, 'group', 123, 3],
        [5, 6, 'keyword', 'fields'], [6, 8, 'symbol', 'x'], [6, 8, 'symbol', 'x'],
    ]
    for source, diagnostic in json.loads(Path('tests/fixtures/range-errors.json').read_bytes()):
        run(source, error=f'<stdin>:{diagnostic}\n')
PY
