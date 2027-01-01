#!/usr/bin/env bash
# Checks the selected launcher and compiler from an external project.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -- "$(dirname -- "$0")/../.."
python3 -I - "$compiler" <<'PY'
from pathlib import Path
import json
import subprocess
import sys
import tempfile

repo = Path.cwd()
compiler = sys.argv[1]


def write(name, source):
    with (root / name).open('xb') as file:
        file.write(source.encode())


def invoke(mode, *args, data=b'stream', status=0, error=''):
    result = subprocess.run([repo / 'dx', mode, '--compiler', compiler, *args],
                            cwd=root, input=data, capture_output=True)
    assert result.returncode == status, result
    assert result.stderr == error.encode(), result
    return result.stdout


def silent(mode, *args, **options):
    output = invoke(mode, *args, **options)
    assert not output, (mode, args, output)


def reject(mode, name, diagnostic):
    silent(mode, name, status=1, error=f'{root}/{diagnostic}\n')


def session(name, *requests):
    output = invoke('check', '--stdio', name, data=('\n'.join(requests) + '\n').encode())
    return [json.loads(line) for line in output.splitlines()]


def validate(name):
    subprocess.run(['wasmtime', 'compile', '-O', 'opt-level=0', '-W', 'gc=y,function-references=y,tail-call=y',
                    name + '.wasm', '-o', name + '.cwasm'], cwd=root, check=True)


with tempfile.TemporaryDirectory(prefix='dx external script ') as directory:
    root = Path(directory).resolve()
    write('local.dx', '(export/fn code [] i32/T 17)')
    write('main.dx', '''(import local)
(import std/cli)
(fn main [] unit/T
  (do
    (match (cli/read-file-text "local.dx")
      ((Ok _) (trap))
      ((Err _) ()))
    (match (cli/args)
      ((:array arg) (cli/println arg))
      (_ (trap)))
    (match (cli/read-stdin-text)
      ((Ok input) (cli/println input))
      ((Err _) (trap)))
    (cli/exit (local/code))))''')
    write('expression.dx', '(import local) (+ (local/code) 25)')
    silent('check', 'expression.dx')
    write('math.dx', '(export/fn + [(x i32/T) (y i32/T)] i32/T (i32/+ x y)) (export/fn get [] i32/T 40)')
    write('operator.dx', '(import math :as m) (m/+ (m/get) 2)')
    silent('check', 'operator.dx')
    write('bad-type.dx', '(export/struct (a/S A) [(value A)])')
    write('uses-type.dx', '(import bad-type)')
    reject('check', 'uses-type.dx', "bad-type.dx:1:17: invalid declaration name 'a/S'")
    write('reserved.dx', '(fn main [] unit/T ())\n(fn (if A) [(x A)] A x)')
    for mode in ('check', 'build'):
        reject(mode, 'reserved.dx', "reserved.dx:2:6: 'if' is reserved for a built-in form")
    write('mixed.dx', '(fn main [] unit/T ()) 42')
    reject('check', 'mixed.dx', 'mixed.dx:1:24: expected a declaration')
    write('marked.dx', '\ufeff(fn main [] unit/T ())')
    for mode in ('check', 'build', 'run'):
        reject(mode, 'marked.dx', 'marked.dx:1:1: unexpected byte order mark (U+FEFF). Save the file as UTF-8 without a BOM.')
    silent('check', 'main.dx')
    silent('build', 'main.dx')
    validate('main')
    assert invoke('run', 'main.dx', '--two words', status=17) == b'--two words\nstream\n'

    write('typo.dx', '(export/fn n [] i32/T\r\n  (let amount 42 (do "🙂 amout" amout)))')
    write('consumer.dx', '(import typo) (fn answer [] i32/T (typo/n))')
    reject('check', 'consumer.dx', "typo.dx:2:32: unbound name 'amout'. Did you mean 'amount'?")
    write('shape.dx', '(export/struct (Box A) [(mut count A) (court A)])')
    write('writer.dx', '(import shape :as s)\n(export/fn n [(box (s/Box i32/T))] unit/T\n  (set box coust 42))')
    write('caller.dx', '(import writer) (fn answer [] unit/T (writer/n))')
    reject('check', 'caller.dx', "writer.dx:3:12: record '(s/Box i32/T)' has no field 'coust'. Did you mean 'count'?")

    write('checks.dx', '(fn main [] unit/T ())\n(test "bad" missing)')
    diagnostic = "checks.dx:2:13: unbound name 'missing'"
    reject('check', 'checks.dx', diagnostic)
    assert session('checks.dx', 'check', 'check') == [{'ok': False, 'diagnostic': f'{root}/{diagnostic}'}] * 2
    silent('build', 'checks.dx')
    write('seed.test.dx', '(import checks)\n(fn id [(x i32/T)] i32/T x)\n(test "seed" [n] (= (id n) n))')
    assert session('seed.test.dx', 'check', 'type 3 22', 'definition 3 25') == [
        {'ok': True},
        {'ok': True, 'type': '(-> i32/T i32/T)'},
        {'ok': True, 'definition': f'{root}/seed.test.dx:3:15'},
    ]
    for name, source, message in [
        ('wrong-type.dx', '(test "type" 42)', '1:14: test expects bool/T, got i32/T'),
        ('duplicate.dx', '(test "both" true) (test "both" false)', "1:21: duplicate test 'both'"),
        ('bad-seed.dx', '(test "seed" [a b] true)', '1:2: expected (test "name" [seed] boolean-expression)'),
    ]:
        write(name, source)
        reject('check', name, f'{name}:{message}')
    write('bad.dx', '(fn main [] unit/T missing)')
    for mode in ('check', 'build', 'run'):
        reject(mode, 'bad.dx', "bad.dx:1:20: unbound name 'missing'")
    for output in ('main.dx', compiler, '.'):
        silent('build', 'main.dx', '-o', output, status=2, error=f'Invalid output path: {output}\n')
    silent('build', 'main.dx', '--format', 'wat')
    assert (root / 'main.wat').read_bytes().startswith(b'(module')
    assert invoke('run', '--source-map', 'main.dx', 'mapped', status=17) == b'mapped\nstream\n'

    timer = '''(import std/clock :as timer)
(fn main [] unit/T :effects [timer/read-nanoseconds]
  (do (timer/now) ()))'''
    write('timer.dx', timer)
    write('plain-timer.dx', timer.replace(' :effects [timer/read-nanoseconds]', ''))
    assert invoke('type', 'timer.dx', '2', '35') == b'(-> i64/T)\n'
    clock = repo / 'std/clock.dx'
    line, = [i for i, text in enumerate(clock.read_text().splitlines(), 1) if text.startswith('(export/import/fn read-nanoseconds ')]
    assert invoke('definition', 'timer.dx', '2', '35') == f'{clock}:{line}:19\n'.encode()
    silent('run', 'timer.dx', status=1, error='Monotonic clock access requires --allow-clock\n')
    silent('run', '--allow-clock', 'timer.dx')
    for name in ('timer.dx', 'plain-timer.dx'):
        silent('build', name)
    assert (root / 'timer.wasm').read_bytes() == (root / 'plain-timer.wasm').read_bytes()
    validate('timer')

    # An unused allowance must not keep the imported clock in the command.
    write('unused-timer.dx', timer.replace('(do (timer/now) ())', '()'))
    silent('build', 'unused-timer.dx')
    validate('unused-timer')
    subprocess.run([repo / 'dx', 'build', '--compiler', compiler, 'tests/fixtures/function-imports.dx',
                    '-o', root / 'imports.wasm'], check=True)
    imports = subprocess.check_output(['wasmtime', 'run', 'imports.wasm'], cwd=root,
                                      input=(root / 'unused-timer.wasm').read_bytes())
    assert not imports, imports
    write('unlisted.dx', '''(import/fn read "env" "read" [] i32/T)
(import/fn write "env" "write" [] i32/T)
(fn helper [] i32/T (read))
(fn wide [] i32/T :effects [read write] (helper))
(fn main [] unit/T :effects [write] (do (helper) ()))''')
    for mode in ('check', 'build'):
        reject(mode, 'unlisted.dx', 'unlisted.dx:5:20: cannot verify :effects [write]: main -> helper -> read -> env.read')
PY
