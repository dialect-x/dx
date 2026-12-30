#!/usr/bin/env bash
# Compares retained declarations, core imports and the encoded component's WIT.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
cd "$repo"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx component XXXXXX")
trap 'rm -rf -- "$work"' EXIT
work=$(cd "$work" && pwd -P)
./dx build tests/fixtures/function-imports.dx -o "$work/imports.wasm"
python3 -I - "$work" <<'PY'
import json
from pathlib import Path
import subprocess
import sys

work = Path(sys.argv[1])
dx = Path.cwd() / 'dx'


def run(*args, cwd=None, status=0, data=b''):
    result = subprocess.run(args, cwd=cwd, input=data, capture_output=True)
    assert result.returncode == status, (args, result.stdout, result.stderr)
    if status:
        assert not result.stdout, result.stdout
        return result.stderr.decode()
    return result.stdout


def imports(path):
    run('wasm-tools', 'validate', path)
    rows = run('wasmtime', 'run', work / 'imports.wasm', data=path.read_bytes())
    return [json.loads(row) for row in rows.splitlines()]


def retained(report):
    return [[row['module'], row['name']] for row in report['imports'] if row['retained']]


def interface_names(path):
    graph = json.loads(run('wasm-tools', 'component', 'wit', '--json', path.name, cwd=path.parent))
    names = []
    for item in graph['worlds'][0]['imports'].values():
        interface = graph['interfaces'][item['interface']['id']]
        assert interface['name'] == 'metrics'
        package = graph['packages'][interface['package']]['name']
        name, version = package.split('@')
        names.append(f'{name}/metrics@{version}')
    return sorted(names)


def requirements():
    root = work / 'local providers'
    app, layout, metrics = [root / name for name in ('app', 'layout', 'metrics')]
    for folder in (app, layout, metrics):
        folder.mkdir(parents=True)
    (app / 'lib.dx').write_text('''(library "app"
    (depend layout (path "../layout"))
    (target widget (component "widget.dx") (world "dx:viewport/widget@0.1.0" (path ".")))
    (target tool (command "main.dx")))''')
    (app / 'widget.dx').write_text('(import layout/place) (export/fn center [(size i32/T)] i32/T (place/center size))')
    (app / 'main.dx').write_text('(fn main [] unit/T ())')
    for contract in Path('tests/fixtures/component/viewport/wit').glob('*.wit'):
        with (app / contract.name).open('xb') as target:
            target.write(contract.read_bytes())
    (layout / 'lib.dx').write_text('(library "layout" (expose place) (depend metrics (path "../metrics")))')
    (layout / 'place.dx').write_text('(import metrics/screen) (export/fn center [(size i32/T)] i32/T (- (screen/width) size))')
    (metrics / 'lib.dx').write_text('(library "metrics" (expose screen))')
    module = 'dx:viewport/metrics@0.1.0'
    source = f'''(import/fn left "{module}" "width" [] i32/T)
(import/fn right "{module}" "width" [] i32/T)
(export/fn width [] i32/T (right))'''
    file = metrics / 'screen.dx'
    file.write_text(source)
    deps = [dx, 'deps', '--workspace', root]
    flags = ['--target', 'widget', app]
    row = dict(module=module, name='width', path='metrics/screen.dx', column=12)
    expected = dict(target='widget', world='dx:viewport/widget@0.1.0', entry='app/widget.dx')
    expected['imports'] = [dict(row, line=1, retained=False), dict(row, line=2, retained=True)]
    assert json.loads(run(*deps, '--json', *flags)) == expected
    assert run(*deps, *flags).decode() == f'''(component "widget" (world "dx:viewport/widget@0.1.0") (entry "app/widget.dx")
  (import "{module}" "width" (source "metrics/screen.dx" 1 12) (retained false))
  (import "{module}" "width" (source "metrics/screen.dx" 2 12) (retained true)))
'''

    # Two declarations share a host name but only the referenced declaration survives.
    file.write_text(source.replace('(right)', '(left)'))
    provider = json.loads(run(*deps, '--json', '--target', 'widget', '--resolve', 'browser', 'core',
                              '--feature', 'function-references', '--provider', 'host/viewport-browser.json',
                              '--grant', 'width', app))
    assert provider['resolution']['ready'] is True
    assert [item['selected'] for item in provider['resolution']['bindings']] == ['viewport-browser']
    report = json.loads(run(*deps, '--json', *flags))
    expected['imports'] = [dict(row, line=1, retained=True), dict(row, line=2, retained=False)]
    assert report == expected
    run(dx, 'build', '--workspace', root, '--module', '--target', 'widget', cwd=app)
    assert imports(app / 'widget.core.wasm') == retained(report)
    assert 'expects a component target' in run(*deps, '--target', 'tool', app, status=2)


def exact_versions():
    folder = work / 'versions'
    folder.mkdir()
    older, newer = '0.1.0', '0.1.1'
    for version in (older, newer):
        (folder / version).mkdir()
        (folder / version / 'viewport.wit').write_text(
            f'package dx:viewport@{version}; interface metrics {{ width: func() -> s32; }}')
    (folder / 'lib.dx').write_text('''(library "screen"
    (target sum (component "screen.dx")
      (world "dx:screen/reader@1.0.0" (path ".")
        (depend (path "0.1.0"))
        (depend (path "0.1.1")))))''')
    left, right = [f'dx:viewport/metrics@{v}' for v in (older, newer)]
    contract = folder / 'screen.wit'
    contract.write_text(f'''package dx:screen@1.0.0;
    world reader {{ import {left}; import {right}; export sum: func() -> s32; }}''')
    source = f'''(import/fn left "{left}" "width" [] i32/T)
(import/fn right "{right}" "width" [] i32/T)'''
    component = folder / 'screen.component.wasm'
    flags = ['--target', 'sum']
    for body, expected in [('(left)', [left]), ('(+ (left) (right))', [left, right]), ('(right)', [right])]:
        (folder / 'screen.dx').write_text(f'{source}\n(export/fn sum [] i32/T {body})')
        run(dx, 'build', *flags, cwd=folder)
        actual = interface_names(component)
        assert actual == expected, (body, actual, expected)
        report = json.loads(run(dx, 'deps', '--json', *flags, cwd=folder))
        core = work / 'selected.wasm'
        run(dx, 'build', '--module', *flags, '-o', core, cwd=folder)
        actual = imports(core)
        assert retained(report) == actual == [[owner, 'width'] for owner in expected], (body, actual, report)

    # A compatible patch version cannot replace the exact retained interface.
    before = component.read_bytes()
    contract.write_text(contract.read_text().replace(f'import {right};', ''))
    for command in (['check'], ['build'], ['build', '--module'], ['deps'], ['deps', '--json']):
        error = run(dx, *command, *flags, cwd=folder, status=1)
        assert 'screen.dx:2:12: no exact WIT interface' in error, error
        assert right + '#width' in error and left in error, error
        assert component.read_bytes() == before
        assert not (folder / 'screen.core.wasm').exists()
    run(dx, 'build', '--module', 'screen.dx', cwd=folder)
    assert imports(folder / 'screen.wasm') == [[left, 'width'], [right, 'width']]


requirements()
exact_versions()
PY
