#!/usr/bin/env bash
# Checks directory selection and read-only projections of data and manifests.
set -euo pipefail
cd -- "$(dirname -- "$0")/../.."
python3 -I - <<'PY'
import json
from pathlib import Path
import subprocess
import tempfile


def select(*args, data=b'', error=''):
    result = subprocess.run(['./dx', 'select', *args], input=data, capture_output=True)
    assert result.returncode == (2 if error else 0), result
    assert result.stderr == (error + '\n' if error else '').encode(), result
    if error:
        assert not result.stdout, result
    return result.stdout


def rows(query):
    return [json.loads(line) for line in select('--json', query, root).splitlines()]


with tempfile.TemporaryDirectory(prefix='dx trees ') as directory:
    root = Path(directory)
    nested = root / 'nested'
    nested.mkdir()
    (root / '.hidden').mkdir()
    (root / 'bad.dx').write_bytes(b'(')
    tool = nested / 'tool.dx'
    tool.write_bytes(b'(import std/digraph :as g)')
    (root / '.hidden/tool.dx').write_bytes(b'(')
    (nested / 'loop').symlink_to(root)
    file = nested / 'data.json'
    source = b'{"x":1.00,"x":[false,null,"(bad)"],"nested":{"x":9007199254740993}}'
    file.write_bytes(source)
    assert rows('(file)') == [{'path': str(p)} for p in (root / 'bad.dx', file, tool)]
    assert [r['name'] for r in rows('(inside (file "tool.dx") (form import))')] == ['std/digraph']
    select('--json', '--write', '(replace (form import) 1)', root, error='Cannot write a directory, link or stream')
    assert tool.read_bytes() == b'(import std/digraph :as g)'

    fields = rows('(inside (file "data.json") (form field "x"))')
    assert [r['text'] for r in fields] == [
        '(field "x" (number "1.00"))', '(field "x" (array (bool "false") (nil) "(bad)"))',
        '(field "x" (number "9007199254740993"))']
    assert all(r['path'] == str(file) + '#sexp' for r in fields)
    assert [r['original'] for r in fields] == [
        dict(path=str(file), start=a, end=b) for a, b in [(1, 9), (10, 34), (45, 65)]]
    select('--write', '(replace (form field) 1)', file, error='JSON views are read-only')
    assert file.read_bytes() == source

    manifest = nested / 'lib.dx'
    target = b'(target widget\n  (component "widget.dx") (world "demo:ui/widget@1.0.0" (path "ui")))'
    library = b'(library "ui" ' + target + b')'
    manifest.write_bytes(library)
    targets = select('--forms', '(inside (file "lib.dx") (form target))', root)
    assert targets == target + b'\n'
    enclosing = '(inside (file "lib.dx") (enclosing (form target) (form world)))'
    assert select('--forms', enclosing, root) == targets
    assert select('--forms', '(form component)', '-', data=targets) == b'(component "widget.dx")\n'
    assert select('--forms', '(form target)', nested) == targets
    assert select('--forms', '(file "lib.dx")', root) == (json.dumps(str(manifest), ensure_ascii=False) + '\n').encode()
    assert select('--forms', '(form field "x")', file) == ''.join(r['text'] + '\n' for r in fields).encode()
    select('--json', '--forms', '(file)', root, error='--forms requires a read-only query without --json')
    select('--write', '--forms', '(replace (form target) x)', manifest, error='--forms requires a read-only query')
    assert manifest.read_bytes() == library
PY
