#!/usr/bin/env bash
# Checks saved Markdown fence selection, replay, import edits and formatting.
set -euo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -- "$(dirname -- "$0")/../.."
python3 -I - "$compiler" <<'PY'
import json
from pathlib import Path
import subprocess
import sys
import tempfile

dx = Path.cwd() / 'dx'
page = 'guide/notes.md'
source = '\r\n'.join(json.loads(Path('tests/fixtures/markdown-fences.json').read_bytes()))


def run(status, *args):
    result = subprocess.run([dx, *args], cwd=root, input=b'', capture_output=True)
    assert result.returncode == status, result
    return result.stdout.decode(), result.stderr.decode()


with tempfile.TemporaryDirectory(prefix='dx docs ') as directory:
    root = Path(directory)
    entry = root / page
    entry.parent.mkdir()
    helper = entry.with_name('helper.dx')
    helper.write_bytes(b'(export/fn n [] i32/T 42)')
    entry.write_bytes(source.encode())
    assert run(1, 'test', 'guide') == ('', 'No tests found\n')
    assert run(0, 'test', '--jobs', '2', '--list', page) == (
        f'{page}:19:3 same\n{page}:25:3 same\n', '')

    out, failure = run(1, 'test', page, '--cases', '3')
    assert '1 passed, 1 failed, 0 file errors' in out, out
    assert f'{page}:25:3: FAIL same' in failure, failure
    assert 'case 2 of 3, replay with --seed 1 --cases 1' in failure, failure
    replay = run(1, 'test', '--seed', '1', '--cases', '1', page)
    assert replay == (out, failure.replace('case 2 of 3', 'case 1 of 1')), replay

    fixed = source.replace('(+ 4 seed)', '4')
    entry.write_bytes(fixed.encode())
    assert '2 passed' in run(0, 'test', page)[0]
    helper.write_bytes(b'(export/fn n [] i32/T 41)')
    out, error = run(1, 'test', page)
    assert f'{page}:19:3: FAIL same' in error, error
    assert '1 passed, 1 failed, 0 file errors' in out, out

    entry.write_bytes(('\n' + fixed.replace('(= (value) 42)', '42')).encode())
    out, error = run(1, 'test', '--jobs', '2', page)
    assert f'{page}:20:3: test expects bool/T, got i32/T' in error, error
    assert '1 passed, 0 failed, 1 file error' in out, out
    entry.write_bytes(b'intro\n```dx\n(test "unfinished" true\n```')
    assert f'{page}:3:1:' in run(1, 'test', page)[1]

    example = b'````text\r\n```dx\r\n (ignored)\r\n```\r\n````\r\n~~~dx\r\n(test "x"\r\ntrue)\r\n~~~'
    entry.write_bytes(example)
    run(0, 'fmt', '--compiler', sys.argv[1], page)
    assert entry.read_bytes() == example.replace(b'true)', b'  true)')
PY
