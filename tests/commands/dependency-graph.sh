#!/usr/bin/env bash
# Checks the namespace graph against compiler results and emitted module names.
set -euo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
export DX_COMPILER=$2
if [[ $2 != /* ]]; then export DX_COMPILER=$PWD/$2; fi
cd -- "$(dirname -- "$0")/../.."
python3 -I - <<'PY'
import os
from pathlib import Path
import subprocess
import tempfile

tool = 'compiler/dependency.dx'
runtime = ['wasmtime', 'run', '-W', 'gc=y,function-references=y,tail-call=y']


def run(*args, status=0, error=b'', data=b''):
    result = subprocess.run(args, input=data, capture_output=True)
    assert result.returncode == status, result
    assert result.stderr == error, result
    if status:
        assert not result.stdout, result
    return result.stdout


def graph(root, *args, **expect):
    return run(*runtime, '--dir', f'{root}::.', wasm, *args, **expect)


def report(args, expected, directory=None):
    output = graph(directory or root, *args.split())
    assert output == ''.join(row + '\n' for row in expected.split()).encode(), (args, output)


def module(source):
    fixture.write_text(source)
    data = run('./dx', 'build', '--module', fixture, '-o', '-')
    run('wasm-tools', 'validate', '-', data=data)
    return data


def names(data, *args):
    return run('./dx', 'run', 'tests/fixtures/module-names.dx', *args, data=data)


with tempfile.TemporaryDirectory(prefix='dx trees ') as directory:
    work = Path(directory).resolve()
    fixture = work / 'fixture.dx'
    help_text = run('./dx', 'run', tool, '-h')
    assert help_text == run('./dx', 'run', tool, '--help')
    assert b'-r, --reverse' in help_text and b'-c, --component' in help_text
    for prefix, option in [('--comp', b'--component\0'), ('--rev', b'--reverse\0')]:
        assert run('./dx', 'run', tool, '--dx-complete', prefix) == option
    wasm = work / 'deps.wasm'
    run('./dx', 'build', tool, '-o', wasm)
    affected = graph('std', '--prefix', 'std', '--reverse', 'std/json').splitlines()
    assert affected[0] == b'std/json' and {b'std/jsonrpc', b'std/sexp'} <= set(affected)
    assert len(affected) == len(set(affected))
    deps = graph('std', '--prefix', 'std', 'std/digraph').splitlines()
    assert {b'std/iter', b'std/queue'} <= set(deps) and len(deps) == len(set(deps))

    root = work / 'source'
    root.mkdir()
    entry = root / 'app.dx'
    valid = ('(import std/text :as t) (import std/text :as t) '
             '(namespace view :as v (import model) (import std/json :as t)) (namespace model)')
    module(valid + ' (export/fn ok [] i32/T 1)')
    entry.write_text(valid)
    (root / 'alone.dx').write_text('(export/fn f [] unit/T (import ignored))')
    (root / '.hidden.dx').write_text('(')
    (work / 'bad.dx').write_text('(')
    (root / 'link.dx').symlink_to(work / 'bad.dx')
    report('-d app', 'std/text view model')
    report('-d view', 'model std/json')
    report('-r std/json', 'std/json view app')
    report('alone', 'alone')
    report('-c alone', 'alone')
    report('--prefix src --component src/alone', 'src/alone')
    report('--reverse --component std/json', 'std/json')
    report('view app view alone', 'view app alone model std/json std/text')
    report('--direct app view app', 'std/text view model std/json')
    report('-r std/json model', 'std/json model view app')
    report('-r -d std/json model', 'view app')
    graph(root, status=2, error=b"dependency: missing argument <namespace>\nTry 'dependency --help' for usage.\n")
    for args in ['app missing alone', '--direct --reverse view missing', '--component app missing']:
        graph(root, *args.split(), status=1, error=b'unknown namespace missing\n')

    # Quoted data and module imports remain distinct before the data file exists.
    resources = work / 'data files'
    resources.mkdir()
    consumer = resources / 'main.dx'
    consumer.write_text('(import "site.json" :as a) (import site.json :as b) (import "site.json" :as c) '
                        '(fn main [] unit/T (if (= (a/port) (b/port)) () (trap)))')
    (resources / 'site.json.dx').write_text('(export/fn port [] i32/T 42)')
    report('-d main', '"site.json" site.json', resources)
    report('-r "site.json"', '"site.json" main', resources)
    report('-r site.json', 'site.json main', resources)
    (resources / 'site.json').write_text('{"port":42}')
    signatures = run(*runtime, '--dir', f'{resources}::.', '--dir', f'{Path.cwd()}/std::std',
                     os.environ['DX_COMPILER'], '--std-preopen', '--entry', 'main.dx', 'check')
    assert signatures == b'main/main (-> unit/T)\n"site.json"/port (-> i32/T)\nsite.json/port (-> i32/T)\n'
    output = resources / 'out.wasm'
    run('./dx', 'build', '--source-map', consumer, '-o', output)
    data = output.read_bytes()
    run('wasm-tools', 'validate', '-', data=data)
    labels = names(data)
    assert b'"site.json"/port' in labels and b'site.json/port' in labels

    named = ('(module/name "entry") (namespace n (module/name "inner") '
             '(module/exports explicit) (import std/text)) (export/fn ok [] i32/T 1)')
    data = module(named)
    assert names(data, 'ok').startswith(b'\x00\x06\x05entry')
    entry.write_text(named)
    report('app', 'app n std/text')
    entry.write_text('(import sub/b)')
    (root / 'sub').mkdir()
    (root / 'sub/b.dx').write_text('(import app)')
    report('app', 'app sub/b')
    report('sub/b alone app sub/b', 'sub/b alone app')
    report('-r -d sub/b app sub/b', 'app sub/b')

    # A one-way bridge between the two selected components stays outside both.
    entry.write_text('(namespace a (import b) (import bridge)) (namespace b (import c)) (namespace c (import a)) '
                     '(namespace bridge (import e)) (namespace e (import f)) (namespace f (import e))')
    assert run('./dx', 'run', '--read-dir', root, tool, '--component', 'a') == b'a\nb\nc\n'
    report('-c -r a', 'a c b')
    report('-c -d a', 'b')
    report('-c -r -d a', 'c')
    report('-c a e a', 'a e b f c')
    report('-c -d a bridge', 'b bridge')

    for source, diagnostic in [
        ('(module/name "")', '1:1: invalid module name'),
        ('(module/name "x") (module/name 1)', '1:19: invalid module name'),
        ('(module/name "x") (module/name "x")', '1:19: duplicate module name'),
        ('(namespace lib\n  (module/name false))', '2:3: invalid module name'),
        ('(module/exports private)', '1:1: invalid module exports'),
        ('(module/exports explicit) (module/exports explicit)', '1:27: invalid module exports'),
        ('(namespace lib (module/exports))', '1:16: invalid module exports'),
        ('(import x//y)', '1:1: invalid import'),
        ('(import std/text :as a/b)', '1:1: invalid import'),
        ('(import std/text :as)', '1:1: invalid import'),
        ('(namespace std/x)', '1:1: invalid import'),
        ('(namespace a) (namespace a)', '1:15: duplicate name a'),
        ('(namespace a (namespace b))', '1:14: invalid import'),
        ('(import std/text :as t)\n(import std/json :as t)', '2:1: duplicate name t'),
    ]:
        fixture.write_text(source + ' (export/fn ok [] i32/T 1)')
        run('./dx', 'build', '--module', fixture, '-o', '-', status=1,
            error=f'{fixture}:{diagnostic}\n'.encode())
        entry.write_text(source)
        graph(root, 'app', status=1, error=f'app.dx:{diagnostic}\n'.encode())
    entry.write_text('(import std/text)\n(')
    graph(root, 'app', status=1, error=b'app.dx:2:1: unclosed delimiter, expected )\n')
PY
