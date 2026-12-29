#!/usr/bin/env bash
# Checks local inference, binding locations and mapped callback traps from an external project.
set -euo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -- "$(dirname -- "$0")/../.."
python3 -I - "$compiler" <<'PY'
from pathlib import Path
import json
import re
import subprocess
import sys
import tempfile

repo = Path.cwd()


def invoke(mode, *args, status=0, data=b'stream'):
    result = subprocess.run([repo / 'dx', mode, '--compiler', sys.argv[1], *args],
                            cwd=root, input=data, capture_output=True)
    assert result.returncode == status, result
    if status == 0:
        assert not result.stderr, result
        return result.stdout.decode()
    assert not result.stdout, result
    return result.stderr.decode()


def write(name, source):
    with (root / name).open('xb') as file:
        file.write(source.encode())


with tempfile.TemporaryDirectory(prefix='dx external script ') as directory:
    root = Path(directory).resolve()
    suite = 'step-inference.test.dx'
    source = (repo / 'tests' / suite).read_bytes().decode()
    write(suite, source)
    names = re.findall(r'^\(test "([^"]+)"', source, re.M)
    assert len(names) == 6, names
    expected = ''.join(f'ok {suite} · {name}\n' for name in names)
    assert invoke('test', suite) == expected + '6 passed, 0 failed, 0 file errors\n'

    # Query the captured and returned locals in the sources that just ran.
    lines = source.splitlines()
    direct, = [i for i, line in enumerate(lines, 1) if '(variant Step Next (lambda' in line]
    partial, = [i for i, line in enumerate(lines, 1) if '(Flip _ _)' in line]
    requests = [
        f'type {direct} 54', f'definition {direct} 56', f'definition {direct + 1} 9',
        f'type {partial} 19', f'type {partial} 21', f'type {partial} 47',
        f'definition {partial} 55', f'definition {partial + 1} 9',
    ]
    output = invoke('check', '--stdio', suite, data=('\n'.join(requests) + '\n').encode())

    def binding(line, column):
        return {'ok': True, 'definition': f'{root / suite}:{line}:{column}'}

    assert [json.loads(line) for line in output.splitlines()] == [
        {'ok': True, 'type': 'bool/T'}, binding(direct - 1, 10), binding(direct, 10),
        {'ok': True, 'type': 'bool/T'}, {'ok': True, 'type': 'i32/T'}, {'ok': True, 'type': 'i32/T'},
        binding(partial - 1, 10), binding(partial, 11),
    ], output

    pending = '(keep ' * 24 + '(next (lambda [x] x))' + ')' * 24
    write('pending.dx', f'''(enum (Step A B) (Next (-> A B)))
(fn (keep T) [(x T)] T x)
(fn (next A B) [(f (-> A B))] (Step A B) (variant _ Next f))
(fn (choose T) [(a T) (b T)] T a)
(fn answer [] i32/T
  (let step (choose {pending} (next (lambda [y] y))) 0))''')
    assert invoke('check', 'pending.dx', status=1) == (
        f"{root}/pending.dx:6:180: cannot infer the type of lambda parameter 'x'. "
        "Add an annotation such as '(x i32/T)'\n")

    # The callback needs an inferred result type even though one branch traps.
    write('choose.dx', '''(import std/cli)
(fn (invoke A) [(step (-> A A)) (x A)] A
  (step x))
(fn main [] unit/T
  (let/* [
    (ok (match (cli/args) ((:array) true) (_ false)))
    (step (if ok (lambda [x] (+ x 1)) (lambda [(n i32/T)] (trap))))
    (alias step)]
    (cli/println (if (= (invoke alias 41) 42) "ok" "wrong"))))''')
    assert invoke('run', 'choose.dx') == 'ok\n'
    error = invoke('run', '--source-map', 'choose.dx', 'fail', status=134)
    assert 'unreachable' in error and re.search(r'choose\.dx:7:59\b', error), error

    # CLI columns count Unicode scalars, including the emoji before the imported call.
    write('local.dx', '(export/fn code [] i32/T 17)')
    call = '(fn use [] i32/T (let _ "🙂" (m/code)))'
    shadow = '(fn shadow [(use (-> i32/T))] i32/T (use))'
    pair = '(fn pair [] (p/T i32/T bool/T) (p/make 1 true))'
    write('query.dx', '\r\n'.join(['(import local :as m)', '(import std/pair :as p)', call, shadow, pair]))
    library = repo / 'std/pair.dx'
    declaration, = [i for i, line in enumerate(library.read_text().splitlines(), 1) if line.startswith('(export/fn (make ')]
    for line, text, name, signature, definition in [
        (3, call, 'm/code', '(-> i32/T)', f'{root}/local.dx:1:12'),
        (4, shadow, 'use', '(-> i32/T)', f'{root}/query.dx:4:14'),
        (5, pair, 'p/make', '(-> i32/T bool/T (p/T i32/T bool/T))', f'{library}:{declaration}:13'),
    ]:
        at = ('query.dx', str(line), str(text.rindex(name) + 1))
        assert invoke('definition', *at) == definition + '\n'
        assert invoke('type', *at) == signature + '\n'
    assert invoke('definition', 'query.dx', '3', '1', status=1) == 'query.dx:3:1: no definition at this position\n'
    assert invoke('type', 'query.dx', '0', '1', status=2).startswith('Usage: dx type ')
PY
