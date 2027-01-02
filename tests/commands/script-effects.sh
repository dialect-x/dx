#!/usr/bin/env bash
# Checks effect queries and rejected annotations from an external project.
set -euo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -- "$(dirname -- "$0")/../.."
python3 -I - "$compiler" <<'PY'
from pathlib import Path
import subprocess
import sys
import tempfile

dx = Path.cwd() / 'dx'


def check(mode, *args, output='', status=0, error=''):
    result = subprocess.run([dx, mode, '--compiler', sys.argv[1], *args], cwd=root,
                            input=b'stream', capture_output=True)
    assert result.returncode == status, result
    assert result.stdout == output.encode(), result
    assert result.stderr == error.encode(), result


with tempfile.TemporaryDirectory(prefix='dx external script ') as directory:
    root = Path(directory).resolve()
    (root / 'transform.dx').write_text('''(import std/text)
(import std/cli)
(fn edit [(input text/T)] text/T :effects []
  (text/replace input "a" "b"))
(fn main [] unit/T (cli/print (edit "abc")))''')
    check('run', 'transform.dx', output='bbc')
    check('effects', 'transform.dx', 'edit', output='(effects)\n')
    check('effects', 'transform.dx', 'missing', status=1, error='unknown function missing\n')
    check('effects', 'transform.dx', status=2,
          error='Usage: dx effects [--compiler FILE.wasm] [--workspace DIR] [--find-library |\n'
                '    --as-module] [--candidate DIR] (FILE | --stdin-file FILE.dx | -) {NAME [NAME\n'
                '    ...] | --select QUERY}\n')

    access = '''(import/fn read "env" "read" [] i32/T)
(fn helper [] i32/T (read))
(fn run [] i32/T (helper))'''
    (root / 'access.dx').write_text(access)
    check('effects', 'access.dx', 'run',
          output='(effects\n  (import/fn "env" "read" (path "run" "helper" "read")))\n')
    (root / 'bounded.dx').write_text(access.replace('(helper)', ':effects [] (helper)'))
    check('check', 'bounded.dx', status=1,
          error=f'{root}/bounded.dx:3:18: cannot verify :effects []: run -> helper -> read -> env.read\n')

    (root / 'host.dx').write_text('''(import std/cli)
(fn helper [] text/T
  (match (cli/read-file-text "input") ((Ok s) s) (_ "")))
(fn edit [] text/T :effects [] (helper))
(fn main [] unit/T ())''')
    for mode in ('check', 'build'):
        check(mode, 'host.dx', status=1,
              error=(f'{root}/host.dx:4:20: cannot verify :effects []: edit -> helper -> cli/read-file-text'
                     ' -> cli/read-file-text-at -> cli/open-file -> cli/path-open -> wasi_snapshot_preview1.path_open\n'))

    mapped = '''(import std/array)
(import std/text)
(import std/cli)
(export/enum Mode (Change bool/T) (Keep))
(fn clean [(s text/T)] text/T (text/replace s "a" "b"))
(fn keep [(s text/T)] text/T s)
(fn edit [(items (array/T text/T)) (mode Mode) (flag bool/T)] (array/T text/T) :effects []
  (let transform (match mode
    ((Change active) :when active (let choose (if flag clean keep) choose))
    ((Change _) (do () keep))
    ((Keep) keep))
    (array/map items transform)))
(fn main [] unit/T
  (let items (array/literal _ "abc")
    (cli/print (text/format
      (array/get (edit items (variant _ Change true) true) 0)
      (array/get (edit items (variant _ Change true) false) 0)
      (array/get (edit items (variant _ Change false) true) 0)
      (array/get (edit items (variant _ Keep) true) 0)))))'''
    (root / 'mapped.dx').write_text(mapped)
    (root / 'plain-map.dx').write_text(mapped.replace(' :effects []', '', 1))
    check('run', 'mapped.dx', output='bbcabcabcabc')
    for name in ('mapped.dx', 'plain-map.dx'):
        check('build', name)
    assert (root / 'mapped.wasm').read_bytes() == (root / 'plain-map.wasm').read_bytes()
PY
