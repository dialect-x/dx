#!/usr/bin/env bash
# Checks the HTML manual and Markdown section commands through stdin.
set -euo pipefail
cd -- "$(dirname -- "$0")/../.."
python3 -I - <<'PY'
from pathlib import Path
import subprocess
import tempfile

repo = Path.cwd()


def run(tool, data, *args, error=''):
    result = subprocess.run([repo / 'dx', 'run', repo / 'support' / f'{tool}.dx', *args],
                            cwd=directory, input=data, capture_output=True)
    assert result.returncode == int(bool(error)), (tool, args, result)
    assert result.stderr == error.encode(), result.stderr
    if error:
        assert not result.stdout, result.stdout
    return result.stdout


def section(data, *args, error=''):
    return run('section', data, *args, error=error)


with tempfile.TemporaryDirectory(prefix='dx docs ') as directory:
    overview = b'''; @module
; Arithmetic.
; @example
; ```dx
; (test "header" (= (twice 1) 2))
; ```

; @example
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
(export/fn twice [(x i32/T)] i32/T (+ x x))
(test "ordinary" true)'''.replace(b'\n', b'\r\n')
    page = run('manual', overview, 'sample')
    assert b'<title>sample</title>' in page and b'<h2>twice</h2>' in page
    assert b'detached' not in page and b'(+ x x)' not in page
    run('manual', b'\xff', 'sample', error='manual: cannot read UTF-8 source from stdin\n')

    # Preserve mixed line endings and the missing final newline on extraction.
    first = b'# A\r\n~~~\n# Fake\n~~~\r\n'
    last = b'  ## A\nlast'
    outline = '🙂\r\n'.encode() + first + last
    parent = b'2\t1\t#a\tA\n'
    child = b'6\t2\t#a-1\tA\n'
    assert section(outline) == parent + child
    assert section(outline, 'a') == first + last
    assert section(outline, '#a-1') == last
    for flag in ('--search=', '--contains='):
        assert section(outline, '#a-1', flag) == child
    assert section(b'\xff', '--help').count(b'(default: "")') == 2
    street = '# Straße\n## STRASSE\n# Straße\n'.encode()
    assert section(street, '--search', 'STRASSE') == (
        '1\t1\t#straße\tStraße\n2\t2\t#strasse\tSTRASSE\n3\t1\t#straße-1\tStraße\n'.encode())
    assert section(outline, '--search', 'a', '#a-1') == child
    assert section(outline, '--search', 'fake') == b''
    assert section(outline, '--contains', 'fake') == parent
    assert section(outline, '--search', 'a-1', '--contains', 'LAST', '#a') == child
    missing = 'section: unknown heading #fake\n'
    section(outline, '--search', 'a', '#fake', error=missing)
    section(outline, 'fake', error=missing)
    section(b'\xff', error='section: cannot read UTF-8 from stdin\n')
PY
