#!/usr/bin/env bash
# Checks JSON conversion and tagged tree queries through the launcher.
set -euo pipefail
cd -- "$(dirname -- "$0")/../.."
python3 -I - <<'PY'
import subprocess


def check(source, *args, output='', error=''):
    result = subprocess.run(['./dx', *args], input=source.encode(), capture_output=True)
    assert result.returncode == int(bool(error)), result
    assert result.stderr == error.encode(), result
    assert result.stdout == output.encode(), result
    return result.stdout.decode()


query = ('run', 'tools/sexp-query.dx')
convert = ('run', 'tools/json-sexp.dx')
target = '(target widget\n  (component "widget.dx") (world "demo:ui/widget@1.0.0" (path "ui")))\n'
worlds = check(target * 2, 'select', '--forms', '(form world)', '-',
               output='(world "demo:ui/widget@1.0.0" (path "ui"))\n' * 2)
check(worlds, *query, 'path', output='(path "ui")\n' * 2)

source = '{"x":1.00,"x":[false,null,"(bad)"],"nested":{"x":9007199254740993}}'
tree = check(source, *convert, output=(
    '(object (field "x" (number "1.00")) (field "x" (array (bool "false") (nil) "(bad)")) '
    '(field "nested" (object (field "x" (number "9007199254740993")))))\n'))
check('(bad)\n', 'select', '(form bad)', '-', output='-:1:1: (bad)\n')
check(tree, 'select', '(form number)', '-',
      output='-:1:20: (number "1.00")\n-:1:121: (number "9007199254740993")\n')
check(tree, *query, 'number', output='(number "1.00")\n(number "9007199254740993")\n')

records = (*query, '--records', 'entry')
first = '(entry  "a\\u0062"\r\n  (entry "nested"))'
second = '(entry\t"🙂")'
check(f' "🙂" {first}\n(skip (entry)) {second}\r\n', *records, output=f'{first}\n{second}\n')
check('(entry) bare', *records, error='expected a tagged tree or quoted string at offset 8\n')
check('(entry) (bad', *records, error='expected ) at offset 12\n')
check('(field "x"', *query, 'field', error='expected ) at offset 10\n')
check('[', *convert, error='invalid JSON at UTF-16 offset 1\n')
PY
