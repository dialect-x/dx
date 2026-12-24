#!/usr/bin/env bash
# Checks example discovery and compares the runner's locations with std/comment.
set -euo pipefail
cd -- "$(dirname -- "$0")/../.."
python3 -I - <<'PY'
import json
from pathlib import Path
import subprocess
import tempfile

dx = Path.cwd() / 'dx'
module = 'guide/example.dx'
annotated = '''; @example
; ```dx
; (test "detached" false)
; ```

; Doubles a number.
; ```dx
; (test "unmarked" false)
; ```
; @example
; ~~~dx
; (test "double" (= (twice 21) 42))
; ~~~
; @example
; ```dx
; (test "zero" (= (twice 0) 0))
; ```
(fn twice [(x i32/T)] i32/T (+ x x))
(test "ordinary" true)'''
overview = '''; @module
; Arithmetic.
; @example
; ```dx
; (test "header" (= (twice 1) 2))
; ```

''' + annotated


def run(*args, path=module, status=0):
    result = subprocess.run([dx, 'test', *args, path], cwd=root, input=b'', capture_output=True)
    assert result.returncode == status, result
    if status:
        assert b'guide/example.dx:12:18: FAIL double' in result.stderr, result
    return result.stdout.decode()


def compare_locations(source, listing):
    lines = [int(row.split(':')[1]) for row in listing.splitlines()
             if row.endswith((' header', ' double', ' zero'))]
    assert len(lines) == 3, lines
    checks = '\n      '.join(f'(= (get (array/get ranges {i}) start) {line})'
                             for i, line in enumerate(lines))
    consumer = 'consumer/location.test.dx'
    (root / consumer).write_text(f'''(import std/comment)
(test "example locations agree with the runner"
  (let ranges (comment/examples {json.dumps(source)})
    (and (= (array/length ranges) {len(lines)})
      {checks})))''')
    assert '1 passed' in run(path=consumer)


with tempfile.TemporaryDirectory(prefix='dx docs ') as directory:
    root = Path(directory)
    path = root / module
    path.parent.mkdir()
    (root / 'consumer').mkdir()
    (root / 'consumer/dx.lib').write_text('(library "reader")')
    source = annotated.replace('\n', '\r\n')
    path.write_bytes(source.encode())
    assert run('--list') == (f'{module}:12:18 double\n{module}:16:16 zero\n'
                             f'{module}:19:18 ordinary\n')
    assert '3 passed' in run()
    path.write_bytes(source.replace('21)', '22)').encode())
    run(status=1)
    assert '1 passed' in run('--filter', 'zero')

    for newline in ('\r\n', '\n', '\r'):
        source = overview.replace('\n', newline)
        path.write_bytes(source.encode())
        listing = run('--list')
        assert listing == (f'{module}:5:18 header\n{module}:19:18 double\n'
                           f'{module}:23:16 zero\n{module}:26:18 ordinary\n'), listing
        if newline == '\r\n':
            assert '4 passed' in run()
        compare_locations(source, listing)
PY
