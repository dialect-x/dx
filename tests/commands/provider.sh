#!/usr/bin/env bash
# Checks provider selection and host requirements through the public commands.
set -euo pipefail
exec python3 -I - "${1:-dx}" <<'PY'
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

dx = os.path.abspath(sys.argv[1])
native = 'host/viewport-native.json'
browser = 'host/viewport-browser.json'


def features(*names):
    return [arg for name in names for arg in ('--feature', name)]


def run(status, *args, invalid=False, cwd=None, env=None):
    result = subprocess.run([dx, *args], input=b'', capture_output=True, cwd=cwd, env=env)
    assert result.returncode == status, (args, result.returncode, result.stdout, result.stderr)
    if invalid:
        assert not result.stdout, (args, result.stdout)
        return result.stderr.decode('utf-8', errors='replace')
    assert not result.stderr, (args, result.stderr)
    return result.stdout.decode('utf-8', errors='replace')


def check_providers(root):
    viewport = root / 'app/viewport'
    command = ['deps', '--workspace', root, '--json', '--target', 'widget', '--resolve']
    linux = ['linux-x86-64', 'component', *features('wasmtime-48', 'component-model')]
    web = ['browser', 'core', *features('function-references')]
    providers = ['--provider', native, '--provider', browser]
    grant = ['--grant', 'width']

    package = root / 'standalone'
    (package / 'wit').mkdir(parents=True)
    interface = package / 'wit/metrics.wit'
    contract = 'package dx:viewport@0.1.0; interface metrics { width: func() -> s32; }'
    interface.write_text(contract + ' interface unrelated { resource window; }')
    alternate = package / 'second implementation.json'
    data = json.loads(Path(native).read_text())
    data['id'] = 'alternate'
    alternate.write_text(json.dumps(data))
    index = ['deps', '--json', '--wit', *providers, '--provider', alternate]
    report = json.loads(run(0, *index, package))
    assert report['worlds'] == []
    assert report['providers'] == ['alternate', 'viewport-browser', 'viewport-wasmtime']
    assert run(0, 'deps', '--wit', '--provider', alternate, package).endswith('(providers "alternate"))\n')
    assert 'duplicate provider' in run(1, *index, '--provider', native, package, invalid=True)
    discover = ['deps', '--json', '--wit', '--discover-providers']
    host = package / 'host'
    assert 'local host directory' in run(1, *discover, package, invalid=True)
    host.mkdir()
    (host / 'README.md').write_text('Implementations')
    assert 'at least one' in run(1, *discover, package, invalid=True)
    for path in [native, browser, alternate]:
        folder = host / json.loads(Path(path).read_text())['id']
        folder.mkdir()
        shutil.copyfile(path, folder / 'provider.json')
    assert json.loads(run(0, *discover, package)) == report
    assert 'Usage:' in run(2, *discover, '--provider', native, package, invalid=True)
    folder.rename(host / 'wrong')
    assert 'directory must match provider ID alternate' in run(1, *discover, package, invalid=True)
    (host / 'wrong').rename(folder)
    (folder / 'provider.json').unlink()
    assert 'regular provider file' in run(1, *discover, package, invalid=True)
    (folder / 'provider.json').symlink_to(alternate)
    assert 'regular provider file' in run(1, *discover, package, invalid=True)
    assert 'providers' not in json.loads(run(0, 'deps', '--json', '--wit', package))
    for changed, reason in [
        (contract.replace('0.1.0', '0.1.1'), 'no interface dx:viewport/metrics@0.1.0'),
        (contract.replace('s32', 'u32'), 'signature of width must be () -> u32'),
        (contract.replace('}', 'height: func() -> s32; }'), 'missing function height'),
        (contract.replace('width: func() -> s32;', ''), 'unexpected function width'),
    ]:
        interface.write_text(changed)
        assert 'alternate: ' + reason in run(1, *index, package, invalid=True)

    # Plan destinations before creating any guest sources or artifacts.
    (package / 'wit/widget.wit').write_text('world widget {}')
    interface.write_text(contract)
    (package / 'lib.dx').write_text(
        '(library "fixture" (target widget (component "widget.dx") '
        '(world "dx:viewport/widget@0.1.0" (path "wit"))))')
    (folder / 'provider.json').unlink()
    shutil.copyfile(alternate, folder / 'provider.json')
    plan = ['deps', '--json', '--wit', '--target', 'widget', '--plan-providers']
    triple = 'x86_64-unknown-linux-gnu'
    report = json.loads(run(0, *plan, triple, 'release', package))
    assert report == {
        'target': 'widget', 'triple': triple, 'profile': 'release',
        'providers': [
            {'id': id, 'directory': f'out/widget/{triple}/release/{id}',
             'inventory': f'out/widget/{triple}/release/{id}/artifacts.json'}
            for id in ['alternate', 'viewport-browser', 'viewport-wasmtime']
        ],
    }
    assert not (package / 'out').exists()
    assert 'Invalid provider build target triple' in run(1, *plan, '../linux', 'release', package, invalid=True)
    assert 'Invalid provider build profile' in run(1, *plan, triple, '../../other', package, invalid=True)

    stage = root / 'stage with spaces'
    stage.mkdir()
    builder_plan = ['deps', '--json', '--wit', '--target', 'widget', '--plan-provider-build', triple, 'release']
    declarations = {}
    for id, flag in [('alternate', 'minimal runtime'), ('viewport-wasmtime', 'full runtime')]:
        path = host / id / 'build.json'
        row = {'triple': triple, 'program': 'cargo', 'args': ['build', '--features', flag, '', '$literal']}
        data = {'targets': [row, {'triple': 'wasm32-unknown-unknown', 'program': './build-wasm.sh', 'args': []}]}
        path.write_text(json.dumps(data))
        declarations[id] = (path, data)
        actual = json.loads(run(0, *builder_plan, id, package))
        directory = f'out/widget/{triple}/release/{id}'
        assert actual == {
            'target': 'widget', 'triple': triple, 'profile': 'release', 'id': id, 'cwd': f'host/{id}',
            'program': row['program'], 'args': row['args'], 'stage-parent': directory,
            'stage-inventory': 'artifacts.json', 'inventory': f'{directory}/artifacts.json',
        }

    assert not (package / 'out').exists()
    check_build = [*builder_plan, 'alternate', package]
    path, data = declarations['alternate']
    row = data['targets'][0]
    for rows, message in [
        ([row, row], 'Duplicate builder triple'),
        ([data['targets'][1]], 'No builder declared'),
        ([{**row, 'program': '../outside'}], 'Expected a builder program name or a local ./path'),
        ([{**row, 'args': ['bad\0arg']}], 'Builder argument contains a NUL byte'),
        ([{**row, 'triple': '../../bad'}], 'Invalid builder triple'),
        ([{**row, 'extra': []}], 'Expected one or more triple, program and args declarations'),
    ]:
        path.write_text(json.dumps({'targets': rows}))
        assert message in run(1, *check_build, invalid=True)
    path.write_text(json.dumps(data))
    wasm = [*builder_plan[:6], 'wasm32-unknown-unknown', 'release', 'alternate', package]
    assert json.loads(run(0, *wasm))['program'] == './build-wasm.sh'
    assert 'Unknown planned provider' in run(1, *builder_plan, 'unknown', package, invalid=True)
    assert 'regular provider build declaration' in run(1, *builder_plan, 'viewport-browser', package, invalid=True)

    inventory = stage / 'candidate.json'
    core = stage / 'runtime.wasm'
    core.write_bytes(b'\x00asm\x01\x00\x00\x00')
    lib = stage / 'lib'
    lib.mkdir()
    component = lib / 'math.wasm'
    component.write_bytes(b'\x00asm\x01\x00\x00\x00')
    (stage / 'config.json').write_text('{}')
    check = ['deps', '--json', '--wit', '--target', 'widget', '--check-provider-artifacts',
             triple, 'release', 'alternate', inventory, package]
    identity = {'target': 'widget', 'triple': triple, 'profile': 'release', 'id': 'alternate'}
    files = [{'role': 'core', 'path': 'runtime.wasm'}, {'role': 'core', 'path': 'lib/math.wasm'}]

    def write_inventory(rows, owner=identity, format='dx-artifacts-v1'):
        data = {'format': format, 'provider': owner, 'files': rows}
        inventory.write_text(json.dumps(data))
        return data

    for rows in (files[:1], files, [*files, {'role': 'config', 'path': 'config.json'}]):
        expected = write_inventory(rows)
        assert json.loads(run(0, *check)) == expected
    assert not (package / 'out').exists()
    write_inventory(files)
    write_inventory([{'role': 'config', 'path': inventory.name}])
    assert 'Expected a readable regular provider artifact' in run(1, *check, invalid=True)
    write_inventory(files)
    saved = component.read_bytes()
    component.unlink()
    assert 'Expected a readable regular provider artifact' in run(1, *check, invalid=True)
    component.symlink_to(core)
    assert 'Expected a readable regular provider artifact' in run(1, *check, invalid=True)
    component.unlink()
    component.write_bytes(b'(module)')
    assert 'Expected a binary Wasm artifact' in run(1, *check, invalid=True)
    component.write_bytes(saved + b'\xff')
    assert 'Invalid Wasm artifact' in run(1, *check, invalid=True)
    component.write_bytes(saved)
    actual_lib = root / 'separate lib'
    lib.rename(actual_lib)
    lib.symlink_to(actual_lib, target_is_directory=True)
    assert 'Expected a local provider artifact directory' in run(1, *check, invalid=True)
    lib.unlink()
    actual_lib.rename(lib)
    assert json.loads(run(0, *check))['files'] == files
    unknown = [*check[:8], 'unknown', *check[9:]]
    assert 'Unknown planned provider' in run(1, *unknown, invalid=True)
    write_inventory(files, {**identity, 'id': 'viewport-browser'})
    assert 'does not match the planned destination' in run(1, *check, invalid=True)
    write_inventory(files, format='future')
    assert 'Expected provider inventory format' in run(1, *check, invalid=True)
    for path, reason in [
        ('../math.wasm', 'Invalid provider artifact path'),
        ('lib//math.wasm', 'Invalid provider artifact path'),
        ('/math.wasm', 'Invalid provider artifact path'),
        ('lib/./math.wasm', 'Invalid provider artifact path'),
        ('runtime.wasm', 'Duplicate provider artifact path'),
        ('runtime.wasm/part.wasm', 'Provider artifact path has a file ancestor'),
        ('artifacts.json/part.wasm', 'Provider artifact path has a file ancestor'),
    ]:
        write_inventory([files[0], {'role': 'core', 'path': path}])
        assert reason in run(1, *check, invalid=True)
    write_inventory([])
    assert 'Expected one or more' in run(1, *check, invalid=True)
    inventory.write_text(json.dumps(write_inventory(files)).replace('"format":', '"format":"ignored","format":', 1))
    error = run(1, *check, invalid=True)
    assert 'Expected exactly format, provider and files' in error, error

    publish = ['build', '--target', 'widget', '--publish-provider', triple, 'release', 'alternate', inventory]
    output = package / f'out/widget/{triple}/release/alternate'
    published = output / 'artifacts.json'
    write_inventory([*files, {'role': 'config', 'path': 'config.json'}])

    def read_publication():
        data = json.loads(published.read_bytes())
        assert data['provider'] == identity and data['format'] == 'dx-artifacts-v1'
        paths = [Path(f['path']) for f in data['files']]
        prefix = paths[0].parts[:2]
        assert prefix[0] == 'builds' and all(p.parts[:2] == prefix for p in paths)
        assert [str(Path(*p.parts[2:])) for p in paths] == ['runtime.wasm', 'lib/math.wasm', 'config.json']
        return paths

    assert run(0, *publish, cwd=package) == ''
    older = read_publication()
    stage_config = stage / 'config.json'
    stage_config.write_text('{"reply": 2}')
    assert run(0, *publish, cwd=package) == ''
    newer = read_publication()
    assert newer != older
    assert (output / older[2]).read_text() == '{}'
    assert (output / newer[2]).read_text() == '{"reply": 2}'
    assert all((output / p).is_file() for p in [*older, *newer])
    previous = published.read_bytes()
    component.write_text('(component)')
    assert 'Expected a binary Wasm artifact' in run(1, *publish, invalid=True, cwd=package)
    assert published.read_bytes() == previous
    assert len(list((output / 'builds').iterdir())) == 2
    component.write_bytes(saved)

    # Independent successful publishers may finish in either order.
    writers = [subprocess.Popen([dx, *publish], cwd=package, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
               for _ in range(2)]
    for writer in writers:
        stdout, stderr = writer.communicate()
        assert writer.returncode == 0 and stdout == b'' and stderr == b'', stderr
    assert len(list((output / 'builds').iterdir())) == 4
    assert all((output / p).is_file() for p in [*older, *newer, *read_publication()])

    builder = host / 'alternate' / 'build-stage.sh'
    builder.write_text("""#!/bin/bash
set -euo pipefail
[ "$#" = 4 ]
[ "$1" = "two words" ]
[ -z "$2" ]
[ "$3" = '$literal *' ]
[ "$4" = $'two\\nlines π' ]
[ "${PWD##*/}" = alternate ]
[ "$DX_PROVIDER_TARGET" = widget ]
[ "$DX_PROVIDER_TRIPLE" = x86_64-unknown-linux-gnu ]
[ "$DX_PROVIDER_PROFILE" = release ]
[ "$DX_PROVIDER_ID" = alternate ]
if IFS= read -r input; then exit 27; fi
mkdir "$DX_PROVIDER_STAGE/lib"
printf '\\000asm\\001\\000\\000\\000' > "$DX_PROVIDER_STAGE/runtime.wasm"
printf '\\000asm\\001\\000\\000\\000' > "$DX_PROVIDER_STAGE/lib/math.wasm"
printf '%s' "$DX_PROVIDER_STAGE" > "$DX_PROVIDER_STAGE/config.json"
cat > "$DX_PROVIDER_STAGE/artifacts.json" <<'JSON'
{"format":"dx-artifacts-v1","provider":{"target":"widget","triple":"x86_64-unknown-linux-gnu","profile":"release","id":"alternate"},"files":[{"role":"core","path":"runtime.wasm"},{"role":"core","path":"lib/math.wasm"},{"role":"config","path":"config.json"}]}
JSON
""")
    builder.chmod(0o755)
    path = host / 'alternate' / 'build.json'
    path.write_text(json.dumps({'targets': [
        {'triple': triple, 'program': './build-stage.sh', 'args': ['two words', '', '$literal *', 'two\nlines π']},
    ]}))
    build = ['build', '--target', 'widget', '--build-provider', triple, 'release', 'alternate']
    builder_source = builder.read_text()
    writers = [subprocess.Popen([dx, *build], cwd=package, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
               for _ in range(2)]
    for writer in writers:
        stdout, stderr = writer.communicate()
        assert writer.returncode == 0 and stdout == b'' and stderr == b'', (writer.returncode, stdout, stderr)
    assert len(list((output / 'builds').iterdir())) == 6
    newest = read_publication()
    built_stages = [(p / 'config.json').read_text() for p in (output / 'builds').iterdir()]
    assert len(set(p for p in built_stages if '/.dx-build-' in p)) == 2
    assert not list(output.glob('.dx-build-*'))

    previous = published.read_bytes()
    builder.write_text(builder_source + '\nexit 17\n')
    assert run(17, *build, cwd=package) == ''
    assert published.read_bytes() == previous
    builder.write_text(builder_source + '\nprintf "(module)" > "$DX_PROVIDER_STAGE/runtime.wasm"\n')
    assert 'Expected a binary Wasm artifact' in run(1, *build, cwd=package, invalid=True)
    assert published.read_bytes() == previous
    assert all((output / p).is_file() for p in newest)
    assert not list(output.glob('.dx-build-*'))
    assert len(list((output / 'builds').iterdir())) == 6

    def widget(status, *options):
        ready = status == 'ready'
        report = json.loads(run(0 if ready else 1, *command, *options, viewport))
        resolution = report['resolution']
        bindings = resolution['bindings']
        assert len(bindings) == 1
        assert resolution['ready'] is ready
        assert bindings[0]['status'] == status
        assert bindings[0]['module'] == next(item['module'] for item in report['imports'] if item['retained'])
        return bindings[0]

    # Compare the complete support table, including row order, against the documentation.
    matrix = run(0, 'run', '--read-dir', 'host', 'tools/provider-matrix.dx',
                 'viewport-browser.json', 'viewport-native.json', 'solver/provider.json')
    section = Path('host/README.md').read_bytes().decode('utf-8').split('### Provider support matrix\n\n')[1]
    assert matrix == section.split('\n\n')[0] + '\n'
    shutil.copytree('tests/fixtures/component/viewport', viewport, ignore=shutil.ignore_patterns('out', '*.wasm'))
    check_package(viewport, root)
    pure = json.loads(run(0, 'deps', '--workspace', '.', '--json', '--target', 'motion',
                          '--resolve', *web, 'tests/fixtures/component/motion'))
    assert pure['resolution']['bindings'] == []
    assert pure['resolution']['ready'] is True
    assert widget('missing', *web, *grant)['selected'] is None
    denied = widget('ungranted', *web, *providers)
    assert denied['selected'] == 'viewport-browser'
    assert denied['candidates'][0]['ungranted'] == ['width']
    assert widget('ready', *web, *providers, *grant)['selected'] == denied['selected']
    assert widget('ready', *linux, *providers, *grant)['selected'] == 'viewport-wasmtime'
    absent = widget('incompatible', 'linux-arm64', 'component', *features('wasmtime-48', 'component-model'),
                    '--provider', native, *grant)
    assert absent['candidates'][0]['reasons'] == ['platform linux-x86-64 does not match linux-arm64']
    wrong = widget('incompatible', 'browser', 'component', '--provider', browser, *grant)
    assert wrong['candidates'][0]['reasons'] == [
        'ABI core does not match component', 'missing feature function-references']
    shown = run(1, *(arg for arg in command if arg != '--json'), *web, '--provider', browser, viewport)
    assert '(interface "dx:viewport/metrics@0.1.0" ungranted' in shown
    assert '(provider "viewport-browser" (ungranted "width"))' in shown

    # An edited manifest takes effect even on a core cache hit.
    second = root / 'alternative.json'
    manifest = json.loads(Path(browser).read_bytes())
    manifest['id'] = 'another'
    extra = ['--provider', second]
    with second.open('x', encoding='utf-8') as file:
        json.dump(manifest, file, separators=(',', ':'), ensure_ascii=False)
    ambiguous = widget('ambiguous', *web, *providers, *extra, *grant)
    assert widget('ambiguous', *web, *extra, *providers, *grant) == ambiguous
    shown = run(1, *(arg for arg in command if arg != '--json'), *web, *providers, *extra, *grant, viewport)
    assert '--select-provider ID' in shown and '(provider "another")' in shown
    for choice in ('another', 'viewport-browser'):
        select = ['--select-provider', choice]
        chosen = widget('ready', *web, *providers, *extra, *select, *grant)
        assert chosen['selected'] == choice and chosen['candidates'] == ambiguous['candidates']
        assert widget('ready', *web, *select, *extra, *providers, *grant) == chosen
        assert widget('ungranted', *web, *providers, *extra, *select)['selected'] == choice
    invalid = widget('incompatible', *web, *providers, '--select-provider', 'viewport-wasmtime', *grant)
    assert invalid['selected'] is None
    error = run(1, *command, *web, *providers, '--select-provider', 'absent', viewport, invalid=True)
    assert 'unknown provider absent' in error, error
    error = run(1, *command, *web, *providers, *extra, '--select-provider', 'another',
                '--select-provider', 'viewport-browser', viewport, invalid=True)
    assert 'conflicting providers another and viewport-browser' in error, error
    shown = run(0, *(arg for arg in command if arg != '--json'), *web, *providers, *extra,
                '--select-provider', 'another', *grant, viewport)
    assert '(select-provider "another")' in shown
    manifest['module'] = 'dx:viewport/metrics@0.1.1'
    second.write_text(json.dumps(manifest, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')
    reason = widget('incompatible', *web, *extra)['candidates'][0]['reasons'][0]
    assert re.search(r'0\.1\.1.*0\.1\.0', reason), reason
    second.write_bytes(b'{}')
    error = run(1, *command, *web, *extra, viewport, invalid=True)
    assert re.search(r'alternative\.json: .*missing field', error), error
    alias = root / 'alias.json'
    alias.symlink_to(second)
    error = run(1, *command, *web, '--provider', alias, viewport, invalid=True)
    assert 'regular provider file' in error, error
    run(2, *command, 'browser', invalid=True)

    # WIT signedness changes without a core type change.
    wit = viewport / 'wit/metrics.wit'
    wit.write_bytes(wit.read_bytes().replace(b'width: func() -> s32', b'width: func() -> u32', 1))
    mismatch = widget('incompatible', *web, '--provider', browser, *grant)
    reason = mismatch['candidates'][0]['reasons'][0]
    assert re.search(r'signature of width .*s32.*u32', reason), reason

    # A compatible version can be substituted when only one interface version exists in the world.
    # Check the actual public WIT against the declaration before reporting either ABI ready.
    entry = viewport / 'widget.dx'
    entry.write_bytes(entry.read_bytes().replace(b'metrics@0.1.0', b'metrics@0.1.1', 1))
    for target in (web, linux):
        error = run(1, *command, *target, *providers, *grant, viewport, invalid=True)
        assert 'no exact WIT interface for retained core import dx:viewport/metrics@0.1.1#width' in error, error

    # An imported resource can require host behavior without listing a freestanding function.
    wit.write_bytes(b'''package dx:viewport@0.1.0;
    interface metrics { resource window; }''')
    entry.write_bytes(b'''(export/import/fn drop "dx:viewport/metrics@0.1.0" "[resource-drop]window" [i32/T] unit/T)
(export/fn center [(x i32/T)] i32/T (do (drop x) x))''')
    error = run(1, *command, *linux, viewport, invalid=True)
    assert re.search(r'no exact WIT function.*resource-drop', error), error

    # A stream operation needs an imported function that carries a stream.
    wit.write_bytes(b'''package dx:viewport@0.1.0;
    interface metrics { width: func() -> s32; }''')
    for operation in ('[stream-drop-readable-0]width', '[async-lower][stream-read-0]width'):
        entry.write_bytes(f'''(export/import/fn drop "dx:viewport/metrics@0.1.0" "{operation}" [i32/T] unit/T)
(export/fn center [(x i32/T)] i32/T (do (drop x) x))'''.encode())
        error = run(1, *command, *linux, viewport, invalid=True)
        assert operation in error, error

    # Type-only world imports do not require a second provider or permission.
    solver = ['deps', '--workspace', '.', '--json', '--target', 'verify', '--resolve', *linux,
              *features('gc', 'tail-call', 'function-references', 'z3'), '--provider', 'host/solver/provider.json']
    plan = json.loads(run(0, *solver, '--grant', 'solver', 'verify/integer'))['resolution']
    assert [item['selected'] for item in plan['bindings']] == ['solver-z3']
    plan = json.loads(run(1, *solver, 'verify/integer'))['resolution']
    assert plan['bindings'][0]['status'] == 'ungranted'


def check_package(package, root):
    dx_path = os.pathsep.join([str(Path(dx).parent), os.environ['PATH']])
    env = dict(os.environ, PATH=dx_path)
    target = ['--target', 'widget']
    triple = 'wasm32-unknown-unknown'
    indexed = json.loads(run(0, 'deps', '--json', '--wit', *target, '--discover-providers', cwd=package))
    assert indexed['providers'] == ['compact', 'wide']
    guest = root / 'widget.component.wasm'
    run(0, 'build', *target, '-o', guest, cwd=package)
    plan = json.loads(run(0, 'deps', '--json', '--wit', *target, '--plan-providers', triple, 'release', cwd=package))
    resolve = ['deps', '--json', *target, '--resolve', 'linux-x86-64', 'component',
               '--feature', 'component-model', '--feature', 'wasmtime-48']

    def binding(status, *flags):
        report = json.loads(run(0 if status == 'ready' else 1, *resolve, *flags, cwd=package))
        result = report['resolution']['bindings'][0]
        assert result['status'] == status, result
        return result

    discover = ['--discover-providers']
    allow = ['--grant', 'width']
    choice = ['--select-provider', 'compact']
    binding('missing', *allow)
    ambiguous = binding('ambiguous', *discover, *allow)
    assert [item['id'] for item in ambiguous['candidates']] == ['compact', 'wide']
    blocked = binding('ungranted', *choice, *discover)
    assert blocked['selected'] == 'compact'
    assert next(item for item in blocked['candidates'] if item['id'] == 'compact')['ungranted'] == ['width']
    run(2, *resolve, *discover, '--provider', 'host/wide/provider.json', cwd=package, invalid=True)
    run(2, *resolve, '--provider', 'host/wide/provider.json', *discover, cwd=package, invalid=True)
    run(2, *resolve, *discover, *discover, cwd=package, invalid=True)
    compact = package / 'host/compact/provider.json'
    original = compact.read_text()
    compact.write_text(original.replace('"compact"', '"unrelated"'))
    assert 'directory must match provider ID unrelated' in run(1, *resolve, *discover, cwd=package, invalid=True)
    compact.write_text(original.replace('metrics@0.1.0', 'metrics@0.1.1'))
    assert 'implements an unused interface' in run(1, *resolve, *discover, *allow, *choice, cwd=package, invalid=True)
    remaining = binding('ready', *discover, *allow)
    assert remaining['selected'] == 'wide'
    assert any('0.1.1' in reason for reason in remaining['candidates'][0]['reasons'])
    compact.write_text(original)
    with_artifacts = [*discover, '--artifacts', triple, 'release']
    assert 'artifacts' not in json.loads(run(1, *resolve, *with_artifacts, *choice, cwd=package))
    assert 'Expected a published provider inventory' in run(1, *resolve, *with_artifacts, *choice, *allow,
                                                           cwd=package, invalid=True)
    assert 'Invalid provider build target triple' in run(1, *resolve, *discover, '--artifacts', '../bad', 'release',
                                                        *choice, *allow, cwd=package, invalid=True)
    for item, id, expected in zip(plan['providers'], ('compact', 'wide'), ((175, -1), (375, 150)), strict=True):
        assert binding('ready', *discover, *allow, '--select-provider', id)['selected'] == id
        assert item['id'] == id
        run(0, 'build', *target, '--build-provider', triple, 'release', id, cwd=package, env=env)
        inventory = package / item['inventory']
        report = json.loads(inventory.read_bytes())
        assert report['provider'] == {'target': 'widget', 'triple': triple, 'profile': 'release', 'id': id}
        deploy = [*resolve, *with_artifacts, *allow, '--select-provider', id]
        published = json.loads(run(0, *deploy, cwd=package))['artifacts']
        assert published == [{'id': id, 'inventory': item['inventory'], 'files': [
            {'role': f['role'], 'path': f"{item['directory']}/{f['path']}"} for f in report['files']
        ]}]
        files = {f['role']: package / f['path'] for f in published[0]['files']}
        assert files.keys() == {'core', 'component'}
        assert all(file.is_file() for file in files.values())
        prepared = root / f'widget-{id}.wasm'
        compose = ['build', *target, '--compose-providers', 'linux-x86-64', triple, 'release',
                   '--feature', 'component-model', '--feature', 'wasmtime-48']
        picked = ['--select-provider', id]
        invoke = ['run', *compose[1:], *picked]
        assert run(0, *invoke, *allow, '--invoke', 'center(50)', cwd=package).strip() == str(expected[0])
        blocked_run = run(1, *invoke, '--invoke', 'center(50)', cwd=package, invalid=True)
        assert 'Guest provider resolution failed.' in blocked_run and '"status":"ungranted"' in blocked_run
        output = ['-o', prepared]
        assert run(0, *compose, *picked, *allow, *output, cwd=package) == ''
        previous_guest = prepared.read_bytes()
        blocked = json.loads(run(1, *compose, *picked, *output, cwd=package))
        assert blocked['resolution']['bindings'][0]['status'] == 'ungranted'
        assert prepared.read_bytes() == previous_guest
        ambiguous = json.loads(run(1, *compose, *allow, *output, cwd=package))
        assert ambiguous['resolution']['bindings'][0]['status'] == 'ambiguous'
        assert prepared.read_bytes() == previous_guest
        if id == 'compact':
            wrong_type = run(1, *invoke, *allow, '--invoke', 'center("50")', cwd=package, invalid=True)
            assert 'Guest invocation failed.' in wrong_type, wrong_type
            previous = inventory.read_bytes()
            inventory.write_text(json.dumps({**report, 'provider': {**report['provider'], 'id': 'wide'}}))
            assert 'does not match the planned destination' in run(1, *deploy, cwd=package, invalid=True)
            inventory.write_bytes(previous)
            core = files['core']
            moved = core.with_suffix('.other')
            core.rename(moved)
            assert 'Expected a readable regular provider artifact' in run(1, *deploy, cwd=package, invalid=True)
            moved.rename(core)
            stage = root / 'bad-exports'
            stage.mkdir()
            candidate = stage / 'artifacts.json'
            candidate.write_text(json.dumps({**report, 'files': [{'role': 'component', 'path': 'provider.wasm'}]}))
            malformed = stage / 'provider.wasm'
            check = ['deps', '--json', '--wit', *target, '--check-provider-artifacts', triple, 'release', id, candidate]
            publish = ['build', *target, '--publish-provider', triple, 'release', id, candidate]
            original_component = files['component'].read_bytes()
            error = run(1, *compose, *picked, *allow, '-o', files['component'], cwd=package, invalid=True)
            assert 'Invalid output path' in error, error
            assert files['component'].read_bytes() == original_component
            text = subprocess.check_output(['wasm-tools', 'print', files['component']])
            for old, new, message in [
                (b'"dx:viewport/metrics@0.1.0" (instance', b'"dx:viewport/metrics@0.1.1" (instance',
                 'no exact exported WIT interface dx:viewport/metrics@0.1.0'),
                (b'"dx:viewport/metrics@0.1.0" (instance', b'"metrics" (instance',
                 'no exact exported WIT interface dx:viewport/metrics@0.1.0'),
                (b'(result s32)', b'(result u32)', 'signature of width must be () -> s32'),
            ]:
                assert old in text
                subprocess.run(['wasm-tools', 'parse', '-', '-o', malformed], input=text.replace(old, new), check=True)
                subprocess.run(['wasm-tools', 'validate', malformed], check=True)
                assert message in run(1, *check, cwd=package, invalid=True)
                assert message in run(1, *publish, cwd=package, invalid=True)
                assert inventory.read_bytes() == previous
                files['component'].write_bytes(malformed.read_bytes())
                assert message in run(1, *deploy, cwd=package, invalid=True)
                files['component'].write_bytes(original_component)
            wit = stage / 'contract.wit'
            wit.write_text('package dx:viewport@0.1.0; interface metrics { width: func() -> s32; } '
                           'world provider { export metrics; }')
            subprocess.run(['wasm-tools', 'component', 'wit', '--wasm', wit, '-o', malformed], check=True)
            assert 'no exact exported WIT interface' in run(1, *check, cwd=package, invalid=True)
            with_import = text.rsplit(b')', 1)[0] + b'\n(type $extra (func)) (import "extra-host" (func (type $extra))))'
            subprocess.run(['wasm-tools', 'parse', '-', '-o', malformed], input=with_import, check=True)
            files['component'].write_bytes(malformed.read_bytes())
            error = run(1, *compose, *picked, *allow, *output, cwd=package, invalid=True)
            assert 'extra-host' in error, error
            assert prepared.read_bytes() == previous_guest
            files['component'].write_bytes(original_component)
            shutil.copyfile(files['core'], malformed)
            assert 'Expected a Wasm component artifact' in run(1, *check, cwd=package, invalid=True)
        for size, offset in zip((50, 500), expected, strict=True):
            guest_result = subprocess.check_output(['wasmtime', 'run', '--invoke', f'center({size})', prepared],
                                                   text=True)
            assert int(guest_result.strip()) == offset, (id, size, guest_result)


def check_dependency_index(root):
    workspace = root / 'dependency ownership'
    workspace.mkdir()
    app = workspace / 'app'
    app.mkdir()
    for name, directory in [('small-package', 'small package'), ('large-package', 'large-package')]:
        package = workspace / directory
        package.mkdir()
        (package / 'lib.dx').write_text(f'(library "{name}")')
        (package / 'wit').mkdir()
        (package / 'wit/metrics.wit').write_text(
            'package dx:viewport@0.1.0; interface metrics { width: func() -> s32; }')
        (package / 'wit/widget.wit').write_text('world widget { import metrics; export center: func(size: s32) -> s32; }')
        host = package / 'host/default'
        host.mkdir(parents=True)
        (host / 'provider.json').write_text(Path(native).read_text().replace('viewport-wasmtime', 'default'))
        # Indexing must leave the local recipe untouched.
        (host / 'build.json').write_text('invalid recipe')
    (app / 'lib.dx').write_text("""(library "consumer"
      (target widget (component "widget.dx") (world "dx:viewport/widget@0.1.0" (from narrow)))
      (depend narrow (path "../small package"))
      (depend linked (path "../linked"))
      (depend wide (path "../large-package"))
      (depend pinned (git "../unused" "0000000000000000000000000000000000000000")))""")
    (workspace / 'linked').symlink_to('small package', target_is_directory=True)
    query = ['deps', '--workspace', workspace, '--json', '--wit', '--provider-dependency']
    for nickname, name, directory in [('narrow', 'small-package', 'small package'),
                                      ('wide', 'large-package', 'large-package')]:
        public = json.loads(run(0, *query, nickname, app))
        assert public == {
            'dependency': {'nickname': nickname, 'library': name, 'directory': directory},
            'package': 'dx:viewport@0.1.0',
            'interfaces': ['dx:viewport/metrics@0.1.0'],
            'worlds': ['dx:viewport/widget@0.1.0'], 'providers': ['default'],
        }
    assert not (workspace / 'app/out').exists()
    assert 'missing dx.lock' in run(1, *query, 'pinned', app, invalid=True)
    assert 'Expected a direct editable dependency' in run(1, *query, 'unknown', app, invalid=True)
    assert 'without symlinks' in run(1, *query, 'linked', app, invalid=True)
    outside = ['deps', '--workspace', app, '--json', '--wit', '--provider-dependency', 'narrow', app]
    assert 'inside the workspace' in run(1, *outside, invalid=True)
    (app / 'lib.dx').write_text("""(library "consumer"
      (target widget (component "widget.dx") (world "dx:viewport/widget@0.1.0" (from narrow)))
      (depend narrow (path "../small package"))
      (depend wide (path "../large-package")))""")
    shutil.copyfile('tests/fixtures/component/viewport/widget.dx', app / 'widget.dx')
    local = app / 'host/default'
    local.mkdir(parents=True)
    shutil.copyfile(workspace / 'small package/host/default/provider.json', local / 'provider.json')
    resolve = ['deps', '--workspace', workspace, '--json', '--target', 'widget', '--resolve',
               'linux-x86-64', 'component', *features('wasmtime-48', 'component-model'),
               '--provider-dependency', 'narrow', '--provider-dependency', 'wide']
    allow = ['--grant', 'width']

    def binding(code, *extra):
        plan = json.loads(run(code, *resolve, *extra, app))
        return plan['resolution']['bindings'][0]

    decision = binding(1, '--discover-providers', *allow)
    assert decision['status'] == 'ambiguous'
    assert [row['id'] for row in decision['candidates']] == ['default', 'narrow/default', 'wide/default']
    decision = binding(1, *allow)
    assert [row['id'] for row in decision['candidates']] == ['narrow/default', 'wide/default']
    withheld = binding(1, '--select-provider', 'wide/default')
    assert withheld['status'] == 'ungranted' and withheld['selected'] == 'wide/default'
    assert withheld['candidates'][1]['ungranted'] == ['width']
    ready = binding(0, '--discover-providers', *allow, '--select-provider', 'narrow/default')
    assert ready['status'] == 'ready' and ready['selected'] == 'narrow/default'
    triple = 'wasm32-unknown-unknown'
    artifacts = ['--artifacts', triple, 'release']
    picked = ['--select-provider', 'narrow/default', *allow]
    build_target = ['--provider-target', 'narrow', 'metrics']
    assert 'Specify --provider-target narrow TARGET' in run(
        1, *resolve, '--discover-providers', *allow, '--select-provider', 'narrow/default',
        *artifacts, app, invalid=True)
    assert 'requires --provider-dependency unknown' in run(
        2, *resolve, *artifacts, '--provider-target', 'unknown', 'metrics', app, invalid=True)
    lookup = [*resolve, *picked, *artifacts, *build_target]
    assert 'Expected a published provider inventory' in run(1, *lookup, app, invalid=True)
    assert 'Invalid provider build target name' in run(
        1, *resolve, *picked, *artifacts, '--provider-target', 'narrow', '../metrics', app, invalid=True)
    owner = workspace / 'small package'
    (owner / 'lib.dx').write_text('(library "small-package" (target metrics (component "metrics.dx") '
                                  '(world "dx:viewport/widget@0.1.0" (path "wit"))))')
    (owner / 'wit/widget.wit').write_text(
        (owner / 'wit/widget.wit').read_text() + '\nworld provider { export metrics; }')
    stage = workspace / 'stage'
    stage.mkdir()
    core = b'(module (func (export "dx:viewport/metrics@0.1.0#width") (result i32) i32.const 200))'
    embedded = subprocess.check_output(['wasm-tools', 'component', 'embed', '--world',
                                        'provider', owner / 'wit', '-'], input=core)
    subprocess.run(['wasm-tools', 'component', 'new', '-', '-o', stage / 'metrics.wasm'],
                   input=embedded, check=True)
    identity = {'target': 'metrics', 'triple': triple, 'profile': 'release', 'id': 'default'}
    inventory = stage / 'artifacts.json'
    inventory.write_text(json.dumps({'format': 'dx-artifacts-v1', 'provider': identity,
                                     'files': [{'role': 'component', 'path': 'metrics.wasm'}]}))
    run(0, 'build', '--target', 'metrics', '--publish-provider', triple, 'release', 'default', inventory, cwd=owner)
    published = json.loads(run(0, *lookup, '--discover-providers', app))['artifacts']
    assert json.loads(run(0, *lookup, app))['artifacts'] == published
    prefix = f'out/metrics/{triple}/release/default'
    record = owner / prefix / 'artifacts.json'
    data = json.loads(record.read_bytes())
    assert published == [{
        'id': 'narrow/default', 'dependency': {'nickname': 'narrow', 'directory': 'small package'},
        'build': identity, 'inventory': f'{prefix}/artifacts.json',
        'files': [{'role': 'component', 'path': f"{prefix}/{data['files'][0]['path']}"}],
    }]
    component = owner / published[0]['files'][0]['path']
    original = component.read_bytes()
    wide = workspace / 'large-package'
    (wide / 'lib.dx').write_text('(library "large-package" (target render (component "metrics.dx") '
                                 '(world "dx:viewport/widget@0.1.0" (path "wit"))))')
    shutil.copyfile(owner / 'wit/widget.wit', wide / 'wit/widget.wit')
    embedded = subprocess.check_output(['wasm-tools', 'component', 'embed', '--world',
                                        'provider', wide / 'wit', '-'], input=core.replace(b'200', b'600'))
    subprocess.run(['wasm-tools', 'component', 'new', '-', '-o', stage / 'metrics.wasm'],
                   input=embedded, check=True)
    inventory.write_text(inventory.read_text().replace('"target": "metrics"', '"target": "render"'))
    run(0, 'build', '--target', 'render', '--publish-provider', triple, 'release', 'default', inventory, cwd=wide)

    compose = ['--workspace', workspace, '--target', 'widget', '--compose-providers',
               'linux-x86-64', triple, 'release', *features('wasmtime-48', 'component-model'),
               '--provider-dependency', 'narrow', *build_target,
               '--provider-dependency', 'wide', '--provider-target', 'wide', 'render']
    output = app / 'composed.wasm'
    for id, expected in [('narrow/default', '75'), ('wide/default', '275')]:
        selected = ['--select-provider', id]
        run(0, 'build', *compose, *selected, *allow, '-o', output, cwd=app)
        result = subprocess.check_output(['wasmtime', 'run', '--invoke', 'center(50)', output], text=True)
        assert result.strip() == expected
        assert run(0, 'run', *compose, *selected, *allow, '--invoke', 'center(50)', cwd=app).strip() == expected
    previous = output.read_bytes()
    narrow = ['--select-provider', 'narrow/default']
    denied = run(1, 'run', *compose, *narrow, '--invoke', 'center(50)', cwd=app, invalid=True)
    assert '"status":"ungranted","selected":"narrow/default"' in denied
    manifest = owner / 'host/default/provider.json'
    assert 'Invalid output path' in run(
        1, 'build', *compose, *narrow, *allow, '-o', manifest, cwd=app, invalid=True)
    component.unlink()
    component.symlink_to(stage / 'metrics.wasm')
    assert 'Expected a readable regular provider artifact' in run(1, *lookup, app, invalid=True)
    assert 'Expected a readable regular provider artifact' in run(
        1, 'build', *compose, *narrow, *allow, '-o', output, cwd=app, invalid=True)
    assert output.read_bytes() == previous
    component.unlink()
    component.write_bytes(original)
    data['provider']['id'] = 'narrow/default'
    record.write_text(json.dumps(data))
    assert 'Provider inventory does not match the planned destination' in run(1, *lookup, app, invalid=True)
    assert 'Provider inventory does not match the planned destination' in run(
        1, 'build', *compose, *narrow, *allow, '-o', output, cwd=app, invalid=True)
    assert output.read_bytes() == previous
    unresolved = [*resolve, '--select-provider', 'narrow/default', *artifacts, *build_target]
    assert 'artifacts' not in json.loads(run(1, *unresolved, app))
    assert 'Duplicate provider dependency: narrow' in run(
        2, *resolve, '--provider-dependency', 'narrow', app, invalid=True)
    manifest = workspace / 'small package/host/default/provider.json'
    manifest.write_text(manifest.read_text().replace('viewport/metrics@0.1.0', 'viewport/metrics@0.1.1'))
    assert 'no interface dx:viewport/metrics@0.1.1' in run(1, *query, 'narrow', app, invalid=True)
    assert json.loads(run(0, *query, 'wide', app))['providers'] == ['default']
    remaining = binding(0, *allow)
    assert remaining['selected'] == 'wide/default'
    assert any('metrics@0.1.1' in reason for reason in remaining['candidates'][0]['reasons'])


def check_inventory_batches(workspace, peer, inputs, pick, report):
    # Select the last file at and just beyond the batch boundary.
    extra = workspace / 'line\nbreak λ.json'
    body = (peer / inputs[2]).read_bytes()
    with extra.open('xb') as inventory:
        inventory.write(b'\xef\xbb\xbf\r\n' + body + b'\n')
    for count in (31, 32, 64):
        assert json.loads(run(0, *pick, *([extra] * count), inputs[1], cwd=peer)) == report
    # Reject a failed final read even when it returned all the requested bytes.
    tools = workspace / 'inventory tools'
    tools.mkdir()
    reader = tools / 'cat'
    with reader.open('x') as script:
        script.write("""#!/bin/sh
"$REAL_CAT" "$@" || exit 1
if [ "${1-}" = "$FAILED_READ" ]; then
  echo 'inventory read failed' >&2
  exit 1
fi
""")
    reader.chmod(0o755)
    env = {**os.environ, 'PATH': str(tools) + os.pathsep + os.environ['PATH'],
           'REAL_CAT': shutil.which('cat'), 'FAILED_READ': str(extra)}
    assert run(1, *pick, inputs[1], *([inputs[2]] * 31), extra,
               cwd=peer, env=env, invalid=True) == 'inventory read failed\n'
    extra.write_bytes(body + b'\0')
    assert run(1, *pick, extra, inputs[1], cwd=peer, invalid=True) == 'Invalid provider inventory JSON with a NUL byte\n'
    assert run(1, *pick, inputs[1], extra, cwd=peer, invalid=True) == 'Invalid provider inventory JSON with a NUL byte\n'
    extra.write_bytes(b'\xff')
    assert 'not valid for encoding utf-8' in run(1, *pick, inputs[1], extra, cwd=peer, invalid=True)
    extra.write_bytes(b'')
    assert run(1, *pick, inputs[1], extra, cwd=peer, invalid=True) == f'{extra}: Invalid provider inventory JSON\n'


def check_pinned_resolution(root):
    workspace = root / 'pinned providers'
    workspace.mkdir()
    guest = workspace / 'guest'
    guest.mkdir()
    shutil.copyfile('tests/fixtures/component/viewport/widget.dx', guest / 'widget.dx')
    shutil.copytree('tests/fixtures/component/viewport/wit', guest / 'wit')
    declarations = []
    manifest = Path(native).read_text().replace('viewport-wasmtime', 'default')
    for nickname in ('pinned', 'old'):
        repo = workspace / f'{nickname} implementation'
        host = repo / 'host/default'
        host.mkdir(parents=True)
        (repo / 'lib.dx').write_text(f'(library "{nickname}-implementation")')
        shutil.copytree(guest / 'wit', repo / 'wit')
        source = manifest if nickname == 'pinned' else manifest.replace('metrics@0.1.0', 'metrics@0.1.1')
        (host / 'provider.json').write_text(source)
        subprocess.run(['git', 'init', '-q', '--template=', repo], check=True)
        subprocess.run(['git', '-C', repo, 'add', '.'], check=True)
        subprocess.run(['git', '-C', repo, '-c', 'user.name=Tests', '-c', 'user.email=tests@example.invalid',
                        '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null',
                        'commit', '-qm', 'provider'], check=True)
        commit = subprocess.check_output(['git', '-C', repo, 'rev-parse', 'HEAD'], text=True).strip()
        declarations.append(f'(depend {nickname} (git "../{repo.name}" "{commit}"))')
    for package in (guest, workspace / 'editable'):
        host = package / 'host/default'
        host.mkdir(parents=True)
        (host / 'provider.json').write_text(manifest)
    (workspace / 'editable/lib.dx').write_text('(library "editable")')
    (guest / 'lib.dx').write_text(
        '(library "guest" (target widget (component "widget.dx") (world "dx:viewport/widget@0.1.0" (from pinned))) '
        '(depend editable (path "../editable")) ' + ' '.join(declarations) + ')')
    run(0, 'fetch', '--workspace', workspace, guest)
    for nickname in ('pinned', 'old'):
        (workspace / f'{nickname} implementation').rename(workspace / f'{nickname} offline')
    command = ['deps', '--workspace', workspace, '--json', '--target', 'widget', '--resolve',
               'linux-x86-64', 'component', *features('wasmtime-48', 'component-model'),
               '--provider-dependency', 'pinned', '--provider-dependency', 'editable', '--provider-dependency', 'old',
               '--discover-providers']
    grant = ['--grant', 'width']
    picked = ['--select-provider', 'pinned/default']
    report = json.loads(run(1, *command, *grant, guest))['resolution']['bindings'][0]
    assert report['status'] == 'ambiguous'
    assert [row['id'] for row in report['candidates']] == ['default', 'editable/default', 'old/default', 'pinned/default']
    assert any('metrics@0.1.1' in reason for reason in report['candidates'][2]['reasons'])
    denied = json.loads(run(1, *command, *picked, guest))['resolution']['bindings'][0]
    assert denied['status'] == 'ungranted'
    assert denied['candidates'][3]['ungranted'] == ['width']
    ready = json.loads(run(0, *command, *picked, *grant, guest))['resolution']['bindings'][0]
    assert ready['status'] == 'ready' and ready['selected'] == 'pinned/default'
    triple = 'wasm32-unknown-unknown'
    assert 'Specify --provider-target pinned TARGET' in run(
        1, *command, *picked, *grant, '--artifacts', 'wasm32-unknown-unknown', 'release', guest, invalid=True)
    target = ['--provider-target', 'pinned', 'metrics']
    lookup = [*command, *picked, *grant, *target, '--artifacts', triple, 'release', guest]
    assert 'Expected a published provider inventory' in run(1, *lookup, invalid=True)
    stage = workspace / 'stage'
    stage.mkdir()
    core = b'(module (func (export "dx:viewport/metrics@0.1.0#width") (result i32) i32.const 200))'
    subprocess.run(['wasm-tools', 'parse', '-', '-o', stage / 'core.wasm'], input=core, check=True)
    embedded = subprocess.check_output(['wasm-tools', 'component', 'embed', '--world',
                                        'provider', guest / 'wit', '-'], input=core)
    subprocess.run(['wasm-tools', 'component', 'new', '-', '-o', stage / 'metrics.wasm'],
                   input=embedded, check=True)
    (stage / 'build.txt').write_text('provider metadata\n')
    identity = {'id': 'default', 'target': 'metrics', 'triple': triple, 'profile': 'release'}
    candidate = stage / 'artifacts.json'
    inventory = {'format': 'dx-artifacts-v1', 'provider': identity,
                 'files': [{'role': 'core', 'path': 'core.wasm'}, {'role': 'component', 'path': 'metrics.wasm'},
                           {'role': 'metadata', 'path': 'build.txt'}]}
    candidate.write_text(json.dumps(inventory))
    publish = ['build', '--workspace', workspace, '--publish-pinned-provider',
               'pinned', 'metrics', triple, 'release', 'default', candidate]
    run(0, *publish, cwd=guest)
    lock = json.loads((guest / 'dx.lock').read_bytes())
    pin = {key: lock['libraries']['pinned-implementation'][key] for key in ('repository', 'commit', 'digest')}
    key = hashlib.sha256('\0'.join(pin.values()).encode()).hexdigest()
    relative = Path(f'_build/dx-provider-artifacts/{key}/out/metrics/{triple}/release/default/artifacts.json')
    result = json.loads(run(0, *lookup))['artifacts']
    published = guest / relative
    data = json.loads(published.read_bytes())
    assert data['format'] == 'dx-pinned-artifacts-v1' and data['git'] == pin
    for written, staged in zip(data['files'], inventory['files'], strict=True):
        assert written['role'] == staged['role']
        digest = hashlib.sha256((stage / staged['path']).read_bytes()).hexdigest()
        assert written['sha256'] == digest
        assert hashlib.sha256((published.parent / written['path']).read_bytes()).hexdigest() == digest
    assert result == [{
        'id': 'pinned/default', 'git': pin, 'build': identity, 'inventory': str(relative),
        'files': [{**item, 'path': str(relative.parent / item['path'])} for item in data['files']],
    }]
    assert not (guest / f"_build/dx-deps/{pin['digest']}/out").exists()
    # Vary each build coordinate while holding the runtime request and Git pin fixed.
    lock_bytes = (guest / 'dx.lock').read_bytes()
    variants = []
    for machine, profile in [('aarch64-unknown-linux-gnu', 'release'), (triple, 'debug')]:
        variant = {**identity, 'triple': machine, 'profile': profile}
        marker = f'{machine} {profile}\n'.encode()
        (stage / 'build.txt').write_bytes(marker)
        candidate.write_text(json.dumps({**inventory, 'provider': variant}))
        run(0, 'build', '--workspace', workspace, '--publish-pinned-provider',
            'pinned', 'metrics', machine, profile, 'default', candidate, cwd=guest)
        variants.append((variant, marker))
    candidate.write_text(json.dumps(inventory))
    (stage / 'build.txt').write_text('provider metadata\n')
    assert (guest / 'dx.lock').read_bytes() == lock_bytes
    assert 'Expected a published provider inventory' in run(
        1, *command, *picked, *grant, *target, '--artifacts', 'aarch64-unknown-linux-musl', 'release', guest, invalid=True)
    compose = ['--workspace', workspace, '--target', 'widget', '--compose-providers', 'linux-x86-64',
               triple, 'release', *features('wasmtime-48', 'component-model'), '--provider-dependency', 'pinned',
               *target, *picked, *grant]
    output = guest / 'widget.wasm'
    run(0, 'build', *compose, '-o', output, cwd=guest)
    assert subprocess.check_output(['wasmtime', 'run', '--invoke', 'center(50)', output], text=True).strip() == '75'
    assert run(0, 'run', *compose, '--invoke', 'center(50)', cwd=guest).strip() == '75'
    composed_bytes = output.read_bytes()
    previous = published.read_bytes()
    # Export only the selected generation and keep its relative paths and exact inventory.
    send = ['build', '--workspace', workspace, '--export-pinned-provider',
            'pinned', 'metrics', triple, 'release', 'default']
    delivery = workspace / 'reviewed build'
    stray = published.parent / data['files'][0]['path']
    stray.with_name('local.txt').write_text('ignore me')
    old = published.parent / 'builds/older'
    old.mkdir()
    (old / 'unused.wasm').write_text('unrelated')
    assert run(0, *send, delivery, cwd=guest) == ''
    selected = {'artifacts.json', *(f['path'] for f in data['files'])}
    assert {str(file.relative_to(delivery)) for file in delivery.rglob('*') if file.is_file()} == selected
    for name in selected:
        original = published.parent / name
        assert (delivery / name).read_bytes() == original.read_bytes()
        assert not (delivery / name).samefile(original)
    assert (guest / 'dx.lock').read_bytes() == lock_bytes
    assert 'Expected a new provider directory' in run(1, *send, delivery, cwd=guest, invalid=True)
    assert 'Expected a published provider inventory' in run(
        1, *send[:-3], 'aarch64-unknown-linux-musl', 'release', 'default', workspace / 'musl', cwd=guest, invalid=True)
    assert not (workspace / 'musl').exists()
    # Restore only the locked sources before importing a selected build into a second consumer.
    peer = workspace / 'second guest'
    shutil.copytree(guest, peer, ignore=shutil.ignore_patterns('_build', 'widget.wasm'))
    run(0, 'fetch', '--workspace', workspace, '--locked', '--from', guest / '_build/dx-deps', peer)
    peer_lookup = [*lookup[:-1], peer]
    assert 'Expected a published provider inventory' in run(1, *peer_lookup, invalid=True)
    # Compare the exported inventory with two metadata files before copying any artifacts.
    review = ['deps', '--workspace', workspace, '--json', '--provider-variants', 'pinned', 'metrics', 'default']
    inputs = []
    for build, _ in variants:
        item = guest / f"_build/dx-provider-artifacts/{key}/out/metrics/{build['triple']}/{build['profile']}"
        source = item / 'default/artifacts.json'
        directory = Path('..') / f"{build['profile']} metadata"
        assert run(0, *send[:-3], build['triple'], build['profile'], 'default', directory,
                   '--inventory-only', cwd=guest) == ''
        assert [p.name for p in (peer / directory).iterdir()] == ['artifacts.json']
        inputs.append(directory / 'artifacts.json')
        assert (peer / inputs[-1]).read_bytes() == source.read_bytes()
        assert not (peer / inputs[-1]).samefile(source)
    inputs.insert(1, delivery / 'artifacts.json')
    rows = []
    for path in inputs:
        item = json.loads((peer / path).read_bytes())
        rows.append({'inventory': str(path), 'triple': item['provider']['triple'],
                     'profile': item['provider']['profile'], 'files': item['files']})
    expected = {'format': 'dx-provider-variants-v1', 'git': pin, 'target': 'metrics', 'id': 'default', 'variants': rows}
    assert json.loads(run(0, *review, *inputs, cwd=peer)) == expected
    pick = [*review, '--select', triple, 'release']
    report = json.loads(run(0, *pick, *inputs, cwd=peer))
    assert report == {**expected, 'variants': [rows[1]]}
    check_inventory_batches(workspace, peer, inputs, pick, report)
    both = [*pick, '--select', triple, 'debug']
    assert json.loads(run(0, *both, *reversed(inputs), cwd=peer)) == {**expected, 'variants': rows[1:]}
    assert 'No provider inventory for' in run(1, *both, *inputs[:2], cwd=peer, invalid=True)
    problems = run(1, *both, inputs[0], inputs[1], inputs[1], cwd=peer, invalid=True)
    assert problems.splitlines() == [f'Multiple provider inventories for {triple} release',
                                     f'No provider inventory for {triple} debug'], problems
    assert 'Multiple provider inventories for' in run(1, *both, *inputs, inputs[2], cwd=peer, invalid=True)
    assert 'Duplicate provider selection for' in run(
        1, *pick, '--select', triple, 'release', *inputs, cwd=peer, invalid=True)
    assert 'No provider inventory for' in run(1, *pick, *inputs[::2], cwd=peer, invalid=True)
    assert 'Multiple provider inventories for' in run(1, *pick, *inputs, published, cwd=peer, invalid=True)
    assert 'Expected exactly format, provider, git and files' in run(1, *pick, *inputs, candidate, cwd=peer, invalid=True)
    linked = workspace / 'inventory-link'
    linked.symlink_to(inputs[1])
    assert 'Expected a regular provider inventory' in run(1, *review, linked, cwd=peer, invalid=True)
    for args in [[], ['--select', triple, 'release'], [published, '--select'], ['--select', '', 'release', published],
                 ['--select', triple, 'release', '--select', triple, 'debug'],
                 ['--select', triple, 'release', '--select', triple, '--select', published]]:
        run(2, *review, *args, cwd=peer, invalid=True)
    assert (peer / 'dx.lock').read_bytes() == lock_bytes and not (peer / '_build/dx-provider-artifacts').exists()
    receive = ['build', '--workspace', workspace, '--import-pinned-provider',
               'pinned', 'metrics', triple, 'release', 'default', published]
    assert 'Expected exactly format, provider, git and files' in run(1, *receive[:-1], candidate, cwd=peer, invalid=True)
    # Compare an independent review copy before importing any of the build files.
    reviewed = Path('../reviewed inventory.json')
    shutil.copyfile(report['variants'][0]['inventory'], peer / reviewed)
    verify = ['--verify-inventory', reviewed]
    same = 'Expected a separate copy of the reviewed provider inventory'
    alias = workspace / 'linked review.json'
    os.link(published, alias)
    checked = workspace / 'selected build'
    for path in [published, alias]:
        assert same in run(1, *receive, '--verify-inventory', path, cwd=peer, invalid=True)
        assert same in run(1, *send, checked, '--verify-inventory', path, cwd=guest, invalid=True)
        assert not checked.exists()
    assert run(0, *send, checked, *verify, cwd=guest) == ''
    assert {str(p.relative_to(checked)) for p in checked.rglob('*') if p.is_file()} == selected
    for name in selected:
        assert (delivery / name).read_bytes() == (checked / name).read_bytes()
    mismatch = 'Provider delivery differs from the reviewed inventory'
    assert mismatch in run(1, *receive, '--verify-inventory', inputs[0], cwd=peer, invalid=True)
    assert 'Expected a regular reviewed provider inventory' in run(
        1, *receive, '--verify-inventory', linked, cwd=peer, invalid=True)
    for invalid in [[*receive, '--verify-inventory'], [*receive, *verify, 'extra'], [*send, linked, *verify, '--inventory-only'],
                    [*send, linked, '--inventory-only', *verify], [*send, linked, '--verify-inventory', ''],
                    [*receive, '--verify-inventory', ''], [*receive, '--verify-inventory', '--inventory-only'],
                    [*receive, '--inventory-only'], [*send, linked, '--inventory-only', 'extra'],
                    [*send, linked, '--verify-inventory'], [*send, '--inventory-only']]:
        run(2, *invalid, cwd=peer, invalid=True)
    assert not (peer / '_build/dx-provider-artifacts').exists()
    run(0, *receive[:-1], report['variants'][0]['inventory'], *verify, cwd=peer)
    shutil.rmtree(delivery)
    received = peer / relative
    # A second import from the same destination must replace just the generation prefix.
    run(0, *receive[:-1], received, cwd=peer)
    saved = received.read_bytes()
    # Even a valid local replacement with the same content has different generation paths.
    before = set(received.parent.rglob('*'))
    assert mismatch in run(1, *receive[:-1], received, *verify, cwd=peer, invalid=True)
    assert received.read_bytes() == saved and set(received.parent.rglob('*')) == before
    imported, = json.loads(run(0, *peer_lookup))['artifacts']
    assert imported['git'] == pin and imported['build'] == identity
    assert [f['sha256'] for f in imported['files']] == [f['sha256'] for f in data['files']]
    assert [Path(f['path']).parts[2:] for f in json.loads(saved)['files']] == [
        Path(f['path']).parts for f in inventory['files']]
    assert 'Expected a published provider inventory' in run(
        1, *command, *picked, *grant, *target, '--artifacts', triple, 'debug', peer, invalid=True)
    assert published.read_bytes() == previous
    component = published.parent / data['files'][1]['path']
    valid_component = component.read_bytes()
    other = subprocess.check_output(['wasm-tools', 'component', 'embed', '--world', 'provider', guest / 'wit', '-'],
                                    input=core.replace(b'200', b'600'))
    subprocess.run(['wasm-tools', 'component', 'new', '-', '-o', component], input=other, check=True)
    assert 'Published provider artifact digest mismatch' in run(1, *lookup, invalid=True)
    assert 'Published provider artifact digest mismatch' in run(
        1, 'build', *compose, '-o', output, cwd=guest, invalid=True)
    assert output.read_bytes() == composed_bytes
    assert 'Published provider artifact digest mismatch' in run(1, *receive, cwd=peer, invalid=True)
    assert received.read_bytes() == saved
    component.write_bytes(valid_component)
    metadata = published.parent / data['files'][2]['path']
    metadata.write_text('different provider metadata\n')
    # Reject a superseded offer before trying to copy the damaged metadata.
    assert mismatch in run(1, *send, delivery, '--verify-inventory', inputs[0], cwd=guest, invalid=True)
    for options in [[], ['--inventory-only'], verify]:
        assert 'Published provider artifact digest mismatch' in run(1, *send, delivery, *options, cwd=guest, invalid=True)
        assert not delivery.exists() and not list(workspace.glob('.dx-export-*'))
    assert 'Published provider artifact digest mismatch' in run(1, *lookup, invalid=True)
    assert 'Published provider artifact digest mismatch' in run(1, *receive, *verify, cwd=peer, invalid=True)
    # A replacement file and its new digest can agree while the reviewed inventory stays unchanged.
    changed = json.loads(previous)
    changed['files'][2]['sha256'] = hashlib.sha256(metadata.read_bytes()).hexdigest()
    published.write_bytes(json.dumps(changed).encode())
    assert mismatch in run(1, *send, delivery, *verify, cwd=guest, invalid=True)
    assert not delivery.exists() and not list(workspace.glob('.dx-export-*'))
    assert mismatch in run(1, *receive, *verify, cwd=peer, invalid=True)
    assert received.read_bytes() == saved and set(received.parent.rglob('*')) == before
    published.write_bytes(previous)
    for variant, marker in variants:
        alternate, = json.loads(run(0, *command, *picked, *grant, *target, '--artifacts',
                                    variant['triple'], variant['profile'], guest))['artifacts']
        assert alternate['git'] == pin and alternate['build'] == variant
        record, = [item for item in alternate['files'] if item['role'] == 'metadata']
        assert record['sha256'] == hashlib.sha256(marker).hexdigest()
        assert (guest / record['path']).read_bytes() == marker
    metadata.write_bytes((stage / 'build.txt').read_bytes())
    unhashed = {**data, 'files': [{key: item[key] for key in ('role', 'path')} for item in data['files']]}
    published.write_text(json.dumps(unhashed, separators=(',', ':')))
    assert 'Expected role, path and sha256' in run(1, *lookup, invalid=True)
    run(0, *publish, cwd=guest)
    assert json.loads(run(0, *lookup))['artifacts'][0]['files'][1]['sha256'] == data['files'][1]['sha256']
    previous = published.read_bytes()
    data = json.loads(previous)
    (stage / 'metrics.wasm').write_bytes(core)
    assert 'Expected a binary Wasm artifact' in run(1, *publish, cwd=guest, invalid=True)
    assert published.read_bytes() == previous
    data['git']['commit'] = '0' * len(pin['commit'])
    published.write_text(json.dumps(data))
    assert 'Provider inventory does not match the verified Git pin' in run(1, *lookup, invalid=True)
    assert 'Provider inventory does not match the verified Git pin' in run(1, *review, published, cwd=peer, invalid=True)
    assert 'Provider inventory does not match the verified Git pin' in run(1, *receive, cwd=peer, invalid=True)
    assert 'Provider inventory does not match the verified Git pin' in run(1, *send, delivery, cwd=guest, invalid=True)
    assert not delivery.exists() and not list(workspace.glob('.dx-export-*'))
    assert received.read_bytes() == saved
    # The imported build still composes with the same bytes after the producer has changed.
    rebuilt = peer / 'widget.wasm'
    run(0, 'build', *compose, '-o', rebuilt, cwd=peer)
    assert rebuilt.read_bytes() == composed_bytes and (peer / 'dx.lock').read_bytes() == lock_bytes
    published.write_bytes(previous)
    digest = lock['libraries']['old-implementation']['digest']
    (guest / f'_build/dx-deps/{digest}/host/default/provider.json').write_text(manifest)
    assert 'differs from dx.lock' in run(1, *review, published, cwd=guest, invalid=True)
    assert 'differs from dx.lock' in run(1, *command, *picked, *grant, guest, invalid=True)


def check_pinned_target_publication(root):
    workspace = root / 'target publication'
    repo = workspace / 'provider'
    app = workspace / 'app'
    app.mkdir(parents=True)
    for path in ('wit', 'contracts/api', 'contracts/types', 'host/main', 'host/standby', 'host/types'):
        (repo / path).mkdir(parents=True)
    (repo / 'lib.dx').write_text('''(library "target-provider"
      (target deliver (component "deliver.dx")
        (world "demo:render/deliver@1.1.0" (path "contracts/api") (depend (path "contracts/types"))))
      (target absent (component "deliver.dx")
        (world "demo:render/absent@1.1.0" (path "contracts/api") (depend (path "contracts/types"))))
      (target types (component "types.dx")
        (world "demo:shared/owner@1.0.0" (path "contracts/types")))
      (target command (command "deliver.dx")))''')
    (repo / 'wit/root.wit').write_text('package demo:default@1.0.0; interface idle { ping: func() -> s32; }')
    contract = '''package demo:render@1.1.0;
interface display {
  use demo:shared/types@1.0.0.{state};
  read: func() -> state;
}
world deliver { use demo:shared/types@1.0.0.{state as publication-state}; export display; }
world consume { import display; import demo:shared/types@1.0.0; export answer: func() -> s32; }
'''
    types = '''package demo:shared@1.0.0;
interface types { variant state { idle, ready } }
world owner { export types; }
'''
    (repo / 'contracts/api/world.wit').write_text(contract)
    (repo / 'contracts/types/world.wit').write_text(types)
    declaration = json.loads(Path(native).read_bytes())
    (repo / 'host/main/provider.json').write_text(json.dumps({
        **declaration, 'id': 'main', 'module': 'demo:render/display@1.1.0',
        'functions': [{'name': 'read', 'grant': 'read',
                       'signature': '() -> type state = variant demo:shared/types@1.0.0#state { idle, ready }'}],
    }))
    (repo / 'host/standby/provider.json').write_text(json.dumps({
        **declaration, 'id': 'standby', 'module': 'demo:default/idle@1.0.0',
        'functions': [{'name': 'ping', 'grant': 'ping', 'signature': '() -> s32'}],
    }))
    (repo / 'host/types/provider.json').write_text(json.dumps({
        **declaration, 'id': 'types', 'module': 'demo:shared/types@1.0.0',
        'functions': [],
    }))
    stage = workspace / 'stage'
    (stage / 'wit/deps').mkdir(parents=True)
    (stage / 'wit/deps/types.wit').write_text(types)
    wit = stage / 'wit/world.wit'
    component = stage / 'display.wasm'

    def artifact(version):
        wit.write_text(contract.replace('demo:render@1.1.0', f'demo:render@{version}'))
        wat = f'(module (func (export "demo:render/display@{version}#read") (result i32) i32.const 1))'
        encoded = subprocess.check_output(['wasm-tools', 'component', 'embed', '--world', 'deliver', wit.parent, '-'],
                                          input=wat.encode())
        return subprocess.check_output(['wasm-tools', 'component', 'new', '-'], input=encoded)

    good = artifact('1.1.0')
    component.write_bytes(good)
    triple = 'wasm32-unknown-unknown'
    candidate = stage / 'artifacts.json'
    candidate.write_text(json.dumps({
        'format': 'dx-artifacts-v1',
        'provider': {'target': 'deliver', 'triple': triple, 'profile': 'release', 'id': 'main'},
        'files': [{'role': 'component', 'path': 'display.wasm'}],
    }))
    type_file = stage / 'types.wasm'
    type_inventory = stage / 'types.json'
    type_inventory.write_text(json.dumps({
        'format': 'dx-artifacts-v1',
        'provider': {'target': 'types', 'triple': triple, 'profile': 'release', 'id': 'types'},
        'files': [{'role': 'component', 'path': 'types.wasm'}],
    }))

    def type_artifact(states):
        source = stage / 'type-artifact.wit'
        source.write_text(types.replace('idle, ready', states).replace(
            'export types;', 'export types; export unrelated: func();'))
        encoded = subprocess.check_output(['wasm-tools', 'component', 'embed', '--world', 'owner', source, '-'],
                                          input=b'(module (func (export "unrelated")))')
        return subprocess.check_output(['wasm-tools', 'component', 'new', '-'], input=encoded)

    original_types = type_artifact('idle, ready')
    type_file.write_bytes(original_types)
    editable = ['build', '--target', 'types', '--publish-provider', triple, 'release', 'types', type_inventory]
    run(0, *editable, cwd=repo)
    local_types = repo / 'out/types' / triple / 'release/types/artifacts.json'
    local_baseline = local_types.read_bytes()
    local_binary = local_types.parent / json.loads(local_baseline)['files'][0]['path']
    local_generations = set((local_types.parent / 'builds').iterdir())
    type_file.write_bytes(type_artifact('ready, idle'))
    mismatch = 'demo:shared/types@1.0.0#state: type shape differs'
    assert mismatch in run(1, *editable, cwd=repo, invalid=True)
    assert mismatch in run(1, 'deps', '--json', '--wit', '--target', 'types', '--check-provider-artifacts',
                           triple, 'release', 'types', type_inventory, cwd=repo, invalid=True)
    assert local_types.read_bytes() == local_baseline and local_binary.read_bytes() == original_types
    assert set((local_types.parent / 'builds').iterdir()) == local_generations
    type_file.write_bytes(original_types)
    run(0, 'build', '--target', 'deliver', '--publish-provider', triple, 'release', 'main', candidate, cwd=repo)
    subprocess.run(['git', 'init', '-q', '--template=', repo], check=True)
    subprocess.run(['git', '-C', repo, 'add', 'lib.dx', 'wit', 'contracts', 'host'], check=True)
    subprocess.run(['git', '-C', repo, '-c', 'user.name=Tests', '-c', 'user.email=tests@example.invalid',
                    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null',
                    'commit', '-qm', 'Separate target contract'], check=True)
    revision = subprocess.check_output(['git', '-C', repo, 'rev-parse', 'HEAD'], text=True).strip()
    (app / 'lib.dx').write_text(f'''(library "app" (depend screen (git "../provider" "{revision}"))
      (depend types (git "../provider" "{revision}"))
      (target demo (component "app.dx")
        (world "demo:render/consume@1.1.0" (from screen (path "contracts/api"))
          (depend screen (path "contracts/types")))))''')
    (app / 'app.dx').write_text('''(export/import/fn read "demo:render/display@1.1.0" "read" [] i32/T)
(export/fn answer [] i32/T (+ 41 (read)))''')
    run(0, 'fetch', cwd=app)
    repo.rename(workspace / 'offline')
    publish = ['build', '--publish-pinned-provider', 'screen', 'deliver', triple, 'release', 'main', candidate]
    run(0, *publish, cwd=app)
    pin = json.loads((app / 'dx.lock').read_bytes())['libraries']['target-provider']
    key = hashlib.sha256('\0'.join(pin[name] for name in ('repository', 'commit', 'digest')).encode()).hexdigest()
    published = app / '_build/dx-provider-artifacts' / key / 'out/deliver' / triple / 'release/main/artifacts.json'
    baseline = published.read_bytes()
    published_component = published.parent / json.loads(baseline)['files'][0]['path']
    assert published_component.read_bytes() == good
    assert 'Expected WIT world demo:render/absent@1.1.0' in run(
        1, *publish[:3], 'absent', *publish[4:], cwd=app, invalid=True)
    assert 'must declare a component world' in run(1, *publish[:3], 'command', *publish[4:], cwd=app, invalid=True)
    component.write_bytes(artifact('1.1.1'))
    assert 'no exact exported WIT interface demo:render/display@1.1.0' in run(1, *publish, cwd=app, invalid=True)
    assert published.read_bytes() == baseline and published_component.read_bytes() == good
    pinned_types = ['build', '--publish-pinned-provider', 'types', 'types', triple, 'release', 'types', type_inventory]
    run(0, *pinned_types, cwd=app)
    published_types = app / '_build/dx-provider-artifacts' / key / 'out/types' / triple / 'release/types/artifacts.json'
    types_baseline = published_types.read_bytes()
    published_binary = published_types.parent / json.loads(types_baseline)['files'][0]['path']
    generations = set((published_types.parent / 'builds').iterdir())
    type_file.write_bytes(type_artifact('idle, failed'))
    assert mismatch in run(1, *pinned_types, cwd=app, invalid=True)
    assert published_types.read_bytes() == types_baseline and published_binary.read_bytes() == original_types
    assert set((published_types.parent / 'builds').iterdir()) == generations
    providers = ['--provider-dependency', 'screen', '--provider-target', 'screen', 'deliver',
                 '--provider-dependency', 'types', '--provider-target', 'types', 'types',
                 '--select-provider', 'screen/main', '--select-provider', 'types/types',
                 *features('wasmtime-48', 'component-model'), '--grant', 'read']
    inspect = ['deps', '--json', '--target', 'demo', '--resolve', 'linux-x86-64', 'component']
    missing = json.loads(run(1, *inspect, '--provider', workspace / 'offline/host/main/provider.json',
                             *features('wasmtime-48', 'component-model'), '--grant', 'read', cwd=app))
    binding = next(row for row in missing['resolution']['bindings'] if row['module'] == 'demo:shared/types@1.0.0')
    assert binding['status'] == 'missing' and binding['functions'] == []
    inspection = [*inspect, '--artifacts', triple, 'release', '--composition-plan', *providers]
    report = json.loads(run(0, *inspection, cwd=app))
    binding = next(row for row in report['resolution']['bindings'] if row['selected'] == 'types/types')
    assert binding['status'] == 'ready' and binding['functions'] == []
    edges = [(edge['consumer'], edge['provider']) for edge in report['composition']['edges']
             if edge['interface'] == 'demo:shared/types@1.0.0']
    assert len(edges) == 2 and set(edges) == {(None, 'types/types'), ('screen/main', 'types/types')}
    alias, = report['composition']['typeBindings']
    assert {key: value for key, value in alias.items() if key != 'artifact'} == {
        'consumer': 'screen/main', 'alias': 'publication-state', 'interface': 'demo:shared/types@1.0.0',
        'typeName': 'state', 'provider': 'types/types',
    }, alias
    compose = ['run', '--target', 'demo', '--compose-providers', 'linux-x86-64', triple, 'release', *providers]
    assert run(0, *compose, '--invoke', 'answer()', cwd=app).strip() == '42'

    # A new generation moves the shared type provider in both imports and in the world alias.
    old_plan, new_plan = workspace / 'old.json', workspace / 'new.json'
    old_plan.write_text(json.dumps(report))
    destination = workspace / 'type provider'
    variant = pinned_types[2:-1]
    run(0, 'build', '--export-pinned-provider', *variant, destination, cwd=app)
    run(0, 'build', '--import-pinned-provider', *variant, destination / 'artifacts.json', cwd=app)
    new_plan.write_text(run(0, *inspection, cwd=app))
    changes = json.loads(run(0, 'deps', '--json', '--compare-plan', old_plan, new_plan, cwd=workspace))['changes']
    previous = alias['artifact']
    current = json.loads(new_plan.read_text())['composition']['typeBindings'][0]['artifact']
    assert current != previous and (app / current).read_bytes() == original_types
    pointers = [f'/artifacts/{i}/files/0/path' for i, entry in enumerate(report['artifacts']) if entry['id'] == 'types/types']
    pointers += [f'/composition/edges/{i}/artifact' for i, edge in enumerate(report['composition']['edges'])
                 if edge['provider'] == 'types/types']
    pointers.append('/composition/typeBindings/0/artifact')
    assert len(pointers) == 4
    assert changes == [{'kind': 'path', 'pointer': pointer, 'before': previous, 'after': current}
                       for pointer in pointers], changes
    verify = [*compose, '--verify-plan']
    assert 'Composition plan differs from the verified deployment' in run(
        1, *verify, old_plan, '--invoke', 'answer()', cwd=app, invalid=True)
    assert run(0, *verify, new_plan, '--invoke', 'answer()', cwd=app).strip() == '42'


def check_package_index(root):
    workspace = root / 'package index'
    app = workspace / 'consumer'
    package = workspace / 'editable display'
    contract = package / 'wit'
    providers = package / 'host'
    contract.mkdir(parents=True)
    (package / 'lib.dx').write_text('''(library "display"
      (target extra (component "main.dx")
        (world "demo:extra/guest@1.0.0" (path "contracts/extra")))
      (target mirror (component "main.dx")
        (world "demo:extra/guest@1.0.0" (path "contracts/mirror"))))''')
    shutil.copytree('tests/fixtures/component/viewport/wit', contract, dirs_exist_ok=True)
    extra = 'package demo:extra@1.0.0; interface meter { read: func() -> u32; } world guest { export meter; }'
    for name in ('extra', 'mirror'):
        target = package / 'contracts' / name
        target.mkdir(parents=True)
        (target / 'extra.wit').write_text(extra)
    declarations = []
    for name, source in [('browser', browser), ('native', native)]:
        data = json.loads(Path(source).read_bytes())
        data['id'] = name
        declarations.append(data)
        host = providers / name
        host.mkdir(parents=True)
        (host / 'provider.json').write_text(json.dumps(data))
        (host / 'build.json').write_text('invalid recipe')
    target_provider = {**declarations[-1], 'id': 'extra', 'module': 'demo:extra/meter@1.0.0',
                       'functions': [{'name': 'read', 'signature': '() -> u32', 'grant': 'read'}]}
    (providers / 'extra').mkdir()
    target_file = providers / 'extra/provider.json'
    target_file.write_text(json.dumps(target_provider))
    declarations.insert(1, target_provider)
    app.mkdir()
    (app / 'wit').mkdir()
    (app / 'wit/consumer.wit').write_text('package test:consumer@1.0.0; world consumer {}')
    manifest = app / 'lib.dx'
    manifest.write_text('(library "consumer" (depend screen (path "../editable display")))')
    graph = ['deps', '--workspace', workspace, '--json']
    index = [*graph, '--package-index']
    explicit = [*graph, '--wit', '--provider-dependency', 'screen']
    editable = json.loads(run(0, *index, app))
    target = {'world': 'demo:extra/guest@1.0.0',
              'contract': {'package': 'demo:extra@1.0.0', 'interfaces': ['demo:extra/meter@1.0.0'],
                           'worlds': ['demo:extra/guest@1.0.0']}}
    assert editable['format'] == 'dx-package-index-v1'
    assert editable['graph'] == json.loads(run(0, *graph, app))
    assert editable['packages'] == {
        'consumer': {'package': 'test:consumer@1.0.0', 'interfaces': [], 'worlds': ['test:consumer/consumer@1.0.0'],
                     'providers': []},
        'display': {'package': 'dx:viewport@0.1.0', 'interfaces': ['dx:viewport/metrics@0.1.0'],
                    'worlds': ['dx:viewport/provider@0.1.0', 'dx:viewport/widget@0.1.0'],
                    'providers': [{**data, 'features': sorted(data['features'])} for data in declarations],
                    'targets': {'extra': target, 'mirror': target}},
    }
    assert editable == json.loads(run(0, *index, cwd=app))
    # A custom encoder can wrap lines or fail after writing a complete manifest.
    tools = root / 'wrapped encoder'
    tools.mkdir()
    encoder = tools / 'base64'
    with encoder.open('x') as script:
        script.write("""#!/bin/bash
set -eo pipefail
"$TEST_BASE64" | while IFS= read -r -n 40 part || [[ -n $part ]]; do
  printf '%s\\n' "$part"
done
if [[ -n ${FAIL_MANIFEST-} && -f /dev/stdin ]]; then
  echo 'manifest encoding failed' >&2
  exit 1
fi
""")
    encoder.chmod(0o755)
    wrapped = {**os.environ, 'PATH': str(tools) + os.pathsep + os.environ['PATH'],
               'TEST_BASE64': shutil.which('base64'), 'FAIL_MANIFEST': ''}
    assert json.loads(run(0, *index, app, env=wrapped)) == editable
    assert run(1, *index, app, env={**wrapped, 'FAIL_MANIFEST': '1'}, invalid=True) == 'manifest encoding failed\n'
    indexed = json.loads(run(0, *explicit, app))
    assert indexed['dependency'] == {'nickname': 'screen', 'library': 'display', 'directory': 'editable display'}
    summary = {**editable['packages']['display'], 'providers': ['browser', 'extra', 'native']}
    assert {key: value for key, value in indexed.items() if key != 'dependency'} == summary
    mirror = package / 'contracts/mirror/extra.wit'
    mirror.write_text(extra.replace('-> u32', '-> s32'))
    for command in (index, explicit):
        diagnostic = run(1, *command, app, invalid=True)
        assert 'extra:' in diagnostic and 'u32' in diagnostic and 's32' in diagnostic, diagnostic
    mirror.write_text(extra)
    target_file.write_text(json.dumps({**target_provider, 'module': 'demo:extra/meter@1.0.1'}))
    assert 'no interface demo:extra/meter@1.0.1' in run(1, *index, app, invalid=True)
    target_file.write_text(json.dumps(target_provider))
    candidate = providers / 'native/provider.json'
    original = candidate.read_bytes()
    candidate.write_bytes(original.replace(b'width', b'height'))
    assert 'width' in run(1, *index, app, invalid=True)
    candidate.write_bytes(original)
    (app / 'wit/consumer.wit').rename(app / 'consumer.wit')
    assert 'No .wit files' in run(1, *index, app, invalid=True)
    (app / 'consumer.wit').rename(app / 'wit/consumer.wit')
    subprocess.run(['git', 'init', '-q', '--template=', package], check=True)
    subprocess.run(['git', '-C', package, 'add', '.'], check=True)
    subprocess.run(['git', '-C', package, '-c', 'user.name=Tests', '-c', 'user.email=tests@example.invalid',
                    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null',
                    'commit', '-qm', 'display package'], check=True)
    commit = subprocess.check_output(['git', '-C', package, 'rev-parse', 'HEAD'], text=True).strip()
    manifest.write_text(f'(library "consumer" (depend screen (git "../editable display" "{commit}")))')
    run(0, 'fetch', '--workspace', workspace, app)
    package.rename(workspace / 'display offline')
    pinned_output = run(0, *index, app)
    pinned = json.loads(pinned_output)
    assert pinned['packages'] == editable['packages']
    assert pinned['graph'] == json.loads(run(0, *graph, app))
    identity = next(item['git'] for item in pinned['graph']['libraries'] if item['name'] == 'display')
    assert identity['commit'] == commit
    indexed = json.loads(run(0, *explicit, app))
    assert indexed['git'] == identity
    assert {key: value for key, value in indexed.items() if key not in ('dependency', 'git')} == summary
    assert run(0, *index, app) == pinned_output
    snapshot = app / '_build/dx-deps' / identity['digest']
    untracked = snapshot / 'host/outside-lock'
    untracked.mkdir()
    (untracked / 'provider.json').write_text('outside the lock')
    (snapshot / 'wit/extra.wit').write_text('outside the lock')
    assert run(0, *index, app) == pinned_output
    target_snapshot = snapshot / 'contracts/extra/extra.wit'
    target_snapshot.write_text(extra.replace('-> u32', '-> s32'))
    assert 'differs from dx.lock' in run(1, *explicit, app, invalid=True)
    target_snapshot.write_text(extra)
    (snapshot / 'host/native/provider.json').write_bytes(original + b' ')
    assert 'differs from dx.lock' in run(1, *index, app, invalid=True)


def check_type_alias_publication(root):
    app = root / 'type alias publication'
    wit = app / 'wit'
    dependency = app / 'base'
    host = app / 'host/alias'
    stage = app / 'stage'
    for folder in (wit, dependency, host, stage / 'wit/deps'):
        folder.mkdir(parents=True)
    (app / 'lib.dx').write_text('''(library "alias"
      (target alias (component "alias.dx")
        (world "demo:alias/owner@1.0.0" (depend (path "base")))))''')
    contract = '''package demo:alias@1.0.0;
interface types { use demo:base/values@1.0.0.{value}; type alias = value; }
world owner { export types; }
'''
    original = 'package demo:base@1.0.0; interface values { record value { count: u32 } }'
    (wit / 'alias.wit').write_text(contract)
    (dependency / 'base.wit').write_text(original)
    (stage / 'wit/alias.wit').write_text(contract)
    (host / 'provider.json').write_text(json.dumps({
        **json.loads(Path(native).read_bytes()), 'id': 'alias', 'module': 'demo:alias/types@1.0.0',
        'functions': [],
    }))
    triple = 'wasm32-unknown-unknown'
    inventory = stage / 'artifacts.json'
    inventory.write_text(json.dumps({
        'format': 'dx-artifacts-v1',
        'provider': {'target': 'alias', 'triple': triple, 'profile': 'release', 'id': 'alias'},
        'files': [{'role': 'component', 'path': 'code.wasm'}],
    }))
    check = ['deps', '--json', '--wit', '--target', 'alias', '--check-provider-artifacts',
             triple, 'release', 'alias', inventory]

    def stage_artifact(base):
        (stage / 'wit/deps/base.wit').write_text(base)
        embedded = subprocess.check_output(['wasm-tools', 'component', 'embed', '--world', 'owner', stage / 'wit', '-'],
                                          input=b'(module)')
        subprocess.run(['wasm-tools', 'component', 'new', '-', '-o', stage / 'code.wasm'], input=embedded, check=True)

    stage_artifact(original)
    run(0, *check, cwd=app)
    stage_artifact(original.replace('count: u32', 'count: s32'))
    assert 'demo:alias/types@1.0.0#value: type shape differs' in run(1, *check, cwd=app, invalid=True)


def check_two_bindings(root):
    package = root / 'two providers'
    wit = package / 'wit'
    wit.mkdir(parents=True)
    (wit / 'contract.wit').write_text("""package dx:pair@1.0.0;
interface left { value: func() -> s32; }
interface right { value: func() -> s32; }
world left-provider { export left; }
world right-provider { export right; }
world guest {
  import left;
  import right;
  export difference: func() -> s32;
  export right-value: func() -> s32;
}
""")
    (package / 'lib.dx').write_text('(library "pair" (target pair (component "pair.dx") '
                                     '(world "dx:pair/guest@1.0.0" (path "wit"))))')
    (package / 'pair.dx').write_text("""(export/import/fn left "dx:pair/left@1.0.0" "value" [] i32/T)
(export/import/fn right "dx:pair/right@1.0.0" "value" [] i32/T)
(export/fn difference [] i32/T (- (left) (right)))
(export/fn right-value [] i32/T (right))
""")
    triple = 'wasm32-unknown-unknown'
    # The implementation IDs sort in the opposite order from the two interfaces.
    for interface, id, value in [('right', 'first', 2), ('left', 'second', 9)]:
        module = f'dx:pair/{interface}@1.0.0'
        host = package / 'host' / id
        host.mkdir(parents=True)
        manifest = {'id': id, 'module': module, 'platform': 'linux-x86-64', 'abi': 'component',
                    'features': [], 'functions': [{'name': 'value', 'signature': '() -> s32', 'grant': interface}]}
        (host / 'provider.json').write_text(json.dumps(manifest))
        stage = root / id
        stage.mkdir()
        core = f'(module (func (export "{module}#value") (result i32) i32.const {value}))'.encode()
        embedded = subprocess.check_output(['wasm-tools', 'component', 'embed', '--world',
                                            f'{interface}-provider', wit, '-'], input=core)
        subprocess.run(['wasm-tools', 'component', 'new', '-', '-o', stage / 'metrics.wasm'],
                       input=embedded, check=True)
        inventory = stage / 'artifacts.json'
        inventory.write_text(json.dumps({
            'format': 'dx-artifacts-v1', 'provider': {'target': 'pair', 'triple': triple, 'profile': 'release', 'id': id},
            'files': [{'role': 'component', 'path': 'metrics.wasm'}],
        }))
        run(0, 'build', '--target', 'pair', '--publish-provider', triple, 'release', id, inventory, cwd=package)
    composed = root / 'two-bindings.wasm'
    run(0, 'build', '--target', 'pair', '--compose-providers', 'linux-x86-64', triple, 'release',
        '--grant', 'left', '--grant', 'right', '-o', composed, cwd=package)
    for call, expected in [('difference()', 7), ('right-value()', 2)]:
        result = subprocess.check_output(['wasmtime', 'run', '--invoke', call, composed], text=True)
        assert result.strip() == str(expected), (call, result)
    dependency = root / 'remote-pair'
    (dependency / 'host').mkdir(parents=True)
    (dependency / 'lib.dx').write_text('(library "remote-pair")')
    (package / 'host/first').rename(dependency / 'host/first')
    relative = Path(f'out/pair/{triple}/release/first')
    (dependency / relative.parent).mkdir(parents=True)
    (package / relative).rename(dependency / relative)
    manifest = package / 'lib.dx'
    manifest.write_text(manifest.read_text()[:-1] + ' (depend remote (path "../remote-pair")))')
    report = json.loads(run(0, 'deps', '--workspace', root, '--json', '--target', 'pair', '--resolve',
                            'linux-x86-64', 'component', '--discover-providers', '--provider-dependency', 'remote',
                            '--provider-target', 'remote', 'pair', '--artifacts', triple, 'release',
                            '--grant', 'left', '--grant', 'right', package))
    assert [row['id'] for row in report['artifacts']] == ['second', 'remote/first']
    assert report['artifacts'][1]['dependency']['directory'] == 'remote-pair'
    run(0, 'build', '--workspace', root, '--target', 'pair', '--compose-providers', 'linux-x86-64',
        triple, 'release', '--discover-providers', '--provider-dependency', 'remote', '--provider-target',
        'remote', 'pair', '--grant', 'left', '--grant', 'right', '-o', composed, cwd=package)
    result = subprocess.check_output(['wasmtime', 'run', '--invoke', 'difference()', composed], text=True)
    assert result.strip() == '7'


def check_transitive_composition(root):
    workspace = root / 'transitive providers'
    app = workspace / 'app'
    remote = workspace / 'remote'
    wit = app / 'wit'
    workspace.mkdir()
    generator = workspace / 'prepare.wasm'
    run(0, 'build', 'tests/fixtures/provider-chain.dx', '-o', generator)
    subprocess.run(['wasmtime', 'run', '-W', 'gc=y,function-references=y,tail-call=y,exceptions=y',
                    '--dir', '.', 'prepare.wasm', 'mixed'], cwd=workspace, check=True)

    def module(name):
        return f'demo:chain/{name}@1.0.0'

    subprocess.run(['git', 'init', '-q', '--template=', remote], check=True)
    subprocess.run(['git', '-C', remote, 'add', '.'], check=True)
    subprocess.run(['git', '-C', remote, '-c', 'user.name=Tests', '-c', 'user.email=tests@example.invalid',
                    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null',
                    'commit', '-qm', 'leaf provider'], check=True)
    commit = subprocess.check_output(['git', '-C', remote, 'rev-parse', 'HEAD'], text=True).strip()
    (app / 'lib.dx').write_text(
        f'(library "chain" (target chain (component "src/answer.dx") (world "{module("guest")}")) '
        f'(depend remote (git "../remote" "{commit}")))')
    run(0, 'fetch', '--workspace', workspace, app)
    lock = json.loads((app / 'dx.lock').read_bytes())['libraries']['leaf-library']
    remote.rename(workspace / 'offline')
    triple = 'wasm32-unknown-unknown'

    def stage(world):
        directory = workspace / world
        core = subprocess.check_output(['wasm-tools', 'parse', directory / 'code.wat'])
        embedded = subprocess.check_output(['wasm-tools', 'component', 'embed', '--world', world, wit, '-'], input=core)
        subprocess.run(['wasm-tools', 'component', 'new', '-', '-o', directory / 'code.wasm'], input=embedded, check=True)
        return directory / 'artifacts.json'

    def publish(id, world):
        run(0, 'build', '--target', 'chain', '--publish-provider', triple, 'release', id, stage(world), cwd=app)

    leaf = stage('leaf-provider')
    scope = ['--workspace', workspace]
    run(0, 'build', *scope, '--publish-pinned-provider', 'remote', 'chain', triple, 'release', 'leaf', leaf, cwd=app)
    publish('types', 'type-provider')
    publish('top', 'top-provider')
    publish('other', 'other-provider')

    compose = [*scope, '--target', 'chain', '--compose-providers', 'linux-x86-64', triple, 'release',
               '--feature', 'component-model', '--discover-providers', '--provider-dependency', 'remote',
               '--provider-target', 'remote', 'chain', '--grant', 'top', '--grant', 'other']
    pick = ['--select-provider', 'remote/leaf']
    inspection = ['deps', *scope, '--json', '--target', 'chain', '--resolve', 'linux-x86-64', 'component',
                  '--artifacts', triple, 'release', '--composition-plan', '--feature', 'component-model',
                  '--discover-providers', '--provider-dependency', 'remote', '--provider-target', 'remote', 'chain',
                  '--grant', 'top', '--grant', 'other']
    output = app / 'composed.wasm'
    path = ['-o', output]
    output.write_bytes(b'older output')
    denial = json.loads(run(1, 'build', *compose, *pick, *path, cwd=app))
    binding = next(row for row in denial['resolution']['bindings'] if row['module'] == module('leaf'))
    assert binding['status'] == 'ungranted' and binding['selected'] == 'remote/leaf'
    assert json.loads(run(1, *inspection, *pick, cwd=app)) == denial
    assert 'composition' not in denial
    assert output.read_bytes() == b'older output'
    compose += ['--grant', 'leaf']
    inspection += ['--grant', 'leaf']
    ambiguity = json.loads(run(1, 'build', *compose, *path, cwd=app))
    binding = next(row for row in ambiguity['resolution']['bindings'] if row['module'] == module('leaf'))
    assert binding['status'] == 'ambiguous'
    assert [item['id'] for item in binding['candidates']] == ['alternative', 'remote/leaf']
    assert output.read_bytes() == b'older output'

    inspected = run(0, *inspection, *pick, cwd=app)
    report = json.loads(inspected)
    assert report['entry'] == 'app/src/answer.dx'
    assert report['resolution']['ready']
    plan = report['composition']
    assert plan['format'] == 'dx-composition-plan-v3'
    assert plan['instantiationOrder'][:2] == ['types', 'remote/leaf']
    assert len(plan['instantiationOrder']) == 4 and set(plan['instantiationOrder'][2:]) == {'top', 'other'}
    artifacts = {item['id']: item for item in report['artifacts']}
    assert set(artifacts) == {'remote/leaf', 'top', 'other', 'types'}
    assert plan['providerSha256'] == {
        name: hashlib.sha256((app / artifact['files'][0]['path']).read_bytes()).hexdigest()
        for name, artifact in artifacts.items()
    }
    guest = workspace / 'guest.wasm'
    run(0, 'build', *scope, '--target', 'chain', '-o', guest, cwd=app)
    assert plan['guestSha256'] == hashlib.sha256(guest.read_bytes()).hexdigest()
    assert artifacts['remote/leaf']['git']['commit'] == commit
    assert artifacts['remote/leaf']['files'][0]['sha256'] == hashlib.sha256(
        (leaf.parent / 'code.wasm').read_bytes()).hexdigest()
    edges = {(edge['consumer'], edge['interface'], edge['provider'], edge['artifact']) for edge in plan['edges']}
    expected = [(None, 'top', 'top'), (None, 'other', 'other'),
                ('top', 'leaf', 'remote/leaf'), ('other', 'leaf', 'remote/leaf'),
                ('top', 'types', 'types'), ('other', 'types', 'types'), ('remote/leaf', 'types', 'types')]
    assert len(plan['edges']) == len(edges) == len(expected)
    assert edges == {(consumer, module(interface), provider, artifacts[provider]['files'][0]['path'])
                     for consumer, interface, provider in expected}
    assert run(0, *inspection, *pick, cwd=app) == inspected
    assert output.read_bytes() == b'older output'
    run(0, 'build', *compose, *pick, *path, cwd=app)
    binary = output.read_bytes()
    assert plan['composedSha256'] == hashlib.sha256(binary).hexdigest()
    files = []
    for binding in report['resolution']['bindings']:
        files.extend(['--with', artifacts[binding['selected']]['files'][0]['path']])
    direct = workspace / 'explicit files.wasm'
    run(0, 'compose', guest, *files, '-o', direct, cwd=app)
    assert direct.read_bytes() == binary
    assert subprocess.check_output(['wasmtime', 'run', '--invoke', 'answer()', output], text=True).strip() == '85'
    assert run(0, 'run', *compose, *pick, '--invoke', 'answer()', cwd=app).strip() == '85'
    recorded = workspace / 'recorded plan.json'
    recorded.write_text(json.dumps(report, indent=2, sort_keys=True))
    verify = ['--verify-plan', recorded]
    bundle = app / 'composed bundle'
    bundle_args = ['--out-dir', bundle]
    manifest = bundle / 'artifacts.json'
    run(0, 'build', *compose, *pick, *bundle_args, cwd=app)
    inventory = manifest.read_bytes()
    published = json.loads(inventory)
    assert published['format'] == 'dx-artifacts-v1'
    assert [item['role'] for item in published['files']] == ['component', 'composition-plan']
    bundle_component, bundle_plan = [bundle / item['path'] for item in published['files']]
    assert bundle_component.read_bytes() == binary
    assert json.loads(bundle_plan.read_bytes()) == report
    for role, artifact in zip(('component', 'composition-plan'), (bundle_component, bundle_plan)):
        assert artifact.stem == role + '-' + hashlib.sha256(artifact.read_bytes()).hexdigest()
    bundle_paths = set(bundle.iterdir())
    invoke_bundle = ['--bundle', bundle, '--invoke', 'answer()']
    inspect_bundle = ['--bundle', bundle, '--json']

    def reject_bundle(message):
        invoked = run(1, 'run', *invoke_bundle, cwd=app, invalid=True)
        inspected = run(1, 'deps', *inspect_bundle, cwd=app, invalid=True)
        wit = run(1, 'deps', '--bundle', bundle, '--wit', cwd=app, invalid=True)
        assert all(message in result for result in (invoked, inspected, wit)), (invoked, inspected, wit)

    assert run(0, 'run', *invoke_bundle, cwd=app).strip() == '85'
    assert run(0, 'deps', *inspect_bundle, cwd=app).encode() == bundle_plan.read_bytes()
    # A checkout can prepare the bundle reader without the Linux compiler cache.
    portable = root / 'bundle tools'
    portable.mkdir()
    for name in ('bash', 'cat', 'cp', 'mkdir', 'mktemp', 'rm', 'wasm-tools', 'wasmtime'):
        (portable / name).symlink_to(shutil.which(name))
    uncached = {**os.environ, 'PATH': str(portable), 'DX_CACHE_DIR': str(root / 'empty cache')}
    assert run(0, 'run', *invoke_bundle, cwd=app, env=uncached).strip() == '85'
    assert run(0, 'deps', *inspect_bundle, cwd=app, env=uncached).encode() == bundle_plan.read_bytes()
    # Reviewing saved plans requires neither the project nor the tools that composed it.
    (portable / 'wasm-tools').unlink()
    for name in ('base64', 'tr'):
        (portable / name).symlink_to(shutil.which(name))
    review = ['--compare-plan', recorded, bundle_plan]
    assert run(0, 'deps', *review, cwd=root, env=uncached) == 'No composition plan changes.\n'
    assert json.loads(run(0, 'deps', '--json', *review, cwd=root)) == {'format': 'dx-composition-diff-v1', 'changes': []}
    copy = root / 'received plan.json'
    received = json.loads(inspected)
    received['entry'] = 'another project/src/answer.dx'
    received['resolution']['target']['grants'].append('storage')
    received['composition']['providerSha256']['remote/leaf'] = 'a' * 64
    copy.write_text(json.dumps(received))
    compare = ['deps', '--json', '--compare-plan', recorded, copy]
    assert json.loads(run(0, *compare, cwd=root))['changes'] == [
        {'kind': 'value', 'pointer': '/composition/providerSha256/remote~1leaf',
         'before': plan['providerSha256']['remote/leaf'], 'after': 'a' * 64},
        {'kind': 'path', 'pointer': '/entry', 'before': report['entry'], 'after': received['entry']},
        {'kind': 'value', 'pointer': '/resolution/target/grants/' + str(len(report['resolution']['target']['grants'])),
         'after': 'storage'}]
    assert 'Composition plan provider digest differs' in run(
        1, 'build', *compose, *pick, '--verify-plan', copy, *path, cwd=app, invalid=True)
    assert output.read_bytes() == binary
    for invalid, error in [
            ('{', 'Invalid composition plan JSON'), (json.dumps(denial), 'Expected a recorded composition plan'),
            (inspected.replace('-plan-v3', '-plan-v2'), 'Expected composition plan format'),
            (inspected.replace(plan['guestSha256'], 'bad'), 'Expected SHA-256 digests'),
            ('{"new":{"id":1,"id":2},' + inspected[1:], 'Duplicate composition plan field')]:
        copy.write_text(invalid)
        assert error in run(1, *compare, cwd=root, invalid=True)
    copy.unlink()
    copy.symlink_to(recorded)
    assert 'Expected a regular composition plan' in run(1, *compare, cwd=root, invalid=True)
    for args in [review[:-1], [*review, root], ['--workspace', root, *review]]:
        run(2, 'deps', *args, cwd=root, invalid=True)
    for role, file in zip(('component', 'composition-plan'), (bundle_component, bundle_plan)):
        original = file.read_bytes()
        file.write_bytes(original + b' ')
        reject_bundle('Bundle artifact digest differs: ' + role)
        file.write_bytes(original)
    saved = bundle_plan.with_suffix('.saved')
    bundle_plan.rename(saved)
    bundle_plan.symlink_to(saved.name)
    reject_bundle('Expected a regular bundle file')
    bundle_plan.unlink()
    saved.rename(bundle_plan)
    run(0, 'build', *compose, *pick, *verify, *bundle_args, cwd=app)
    assert set(bundle.iterdir()) == bundle_paths and manifest.read_bytes() == inventory
    assert run(0, 'run', *compose, *pick, '--verify-plan', bundle_plan, '--invoke', 'answer()', cwd=app).strip() == '85'
    assert json.loads(run(1, 'build', *compose, *bundle_args, cwd=app)) == ambiguity
    assert set(bundle.iterdir()) == bundle_paths and manifest.read_bytes() == inventory
    run(0, 'build', *compose, *pick, *verify, *path, cwd=app)
    assert output.read_bytes() == binary
    assert run(0, 'run', *compose, *pick, *verify, '--invoke', 'answer()', cwd=app).strip() == '85'

    recorded_bytes = recorded.read_bytes()
    assert 'Invalid output path' in run(1, 'build', *compose, *pick, *verify, '-o', recorded, cwd=app, invalid=True)
    assert recorded.read_bytes() == recorded_bytes
    assert 'Composition plan differs from the verified deployment' in run(
        1, 'build', *compose, *pick, *verify, '--grant', 'unused', *path, cwd=app, invalid=True)
    assert output.read_bytes() == binary

    editable = app / artifacts['top']['files'][0]['path']
    editable_bytes = editable.read_bytes()
    text = subprocess.check_output(['wasm-tools', 'print', editable])
    assert b'i32.const 1' in text
    replacement = subprocess.check_output(['wasm-tools', 'parse', '-'], input=text.replace(b'i32.const 1', b'i32.const 2', 1))
    editable.write_bytes(replacement)
    assert run(0, 'run', *compose, *pick, '--invoke', 'answer()', cwd=app).strip() == '86'
    assert 'Composition plan provider digest differs: top' in run(
        1, 'build', *compose, *pick, *verify, *path, cwd=app, invalid=True)
    assert output.read_bytes() == binary
    assert 'Composition plan provider digest differs: top' in run(
        1, 'build', *compose, *pick, *verify, *bundle_args, cwd=app, invalid=True)
    assert set(bundle.iterdir()) == bundle_paths and manifest.read_bytes() == inventory
    updated_report = run(0, *inspection, *pick, cwd=app).encode()
    blocked = bundle / ('composition-plan-' + hashlib.sha256(updated_report).hexdigest() + '.json')
    blocked.write_bytes(b'unrelated file')
    assert 'Cannot publish component output' in run(
        1, 'build', *compose, *pick, *bundle_args, cwd=app, invalid=True)
    assert blocked.read_bytes() == b'unrelated file' and manifest.read_bytes() == inventory
    blocked.unlink()
    run(0, 'build', *compose, *pick, *bundle_args, cwd=app)
    updated = json.loads(manifest.read_bytes())['files']
    assert (bundle / updated[1]['path']).read_bytes() == updated_report
    assert subprocess.check_output(['wasmtime', 'run', '--invoke', 'answer()', bundle / updated[0]['path']],
                                   text=True).strip() == '86'
    updated_inventory = manifest.read_bytes()
    assert run(0, 'run', *invoke_bundle, cwd=app).strip() == '86'
    manifest.write_text(json.dumps({**published, 'files': [updated[0], published['files'][1]]}))
    reject_bundle('Composition plan does not describe the bundled component')
    for candidate, diagnostic in [(guest.read_bytes(), 'Component still imports'),
                                  (binary + b'\x04\x01\x00', 'unexpected end-of-file')]:
        digest = hashlib.sha256(candidate).hexdigest()
        component_file = bundle / f'component-{digest}.wasm'
        component_file.write_bytes(candidate)
        candidate_plan = json.dumps({**report, 'composition': {**plan, 'composedSha256': digest}}).encode()
        plan_file = bundle / f'composition-plan-{hashlib.sha256(candidate_plan).hexdigest()}.json'
        plan_file.write_bytes(candidate_plan)
        manifest.write_text(json.dumps({**published, 'files': [
            {'role': 'component', 'path': component_file.name}, {'role': 'composition-plan', 'path': plan_file.name}]}))
        reject_bundle(diagnostic)
    manifest.write_bytes(updated_inventory)
    assert bundle_component.read_bytes() == binary and json.loads(bundle_plan.read_bytes()) == report
    editable.write_bytes(editable_bytes)

    source = app / 'src' / 'answer.dx'
    guest_source = source.read_bytes()
    source.write_bytes(guest_source.replace(b'(+ (top) (other))', b'(+ (top) (+ (other) 2))'))
    assert run(0, 'run', *compose, *pick, '--invoke', 'answer()', cwd=app).strip() == '87'
    assert 'Composition plan guest digest differs' in run(
        1, 'run', *compose, *pick, *verify, '--invoke', 'answer()', cwd=app, invalid=True)
    source.write_bytes(guest_source)

    recorded.write_bytes(recorded_bytes.replace(b'dx-composition-plan-v3', b'dx-composition-plan-v2'))
    assert 'Expected composition plan format dx-composition-plan-v3' in run(
        1, 'build', *compose, *pick, *verify, *path, cwd=app, invalid=True)
    recorded.write_bytes(recorded_bytes)
    assert output.read_bytes() == binary
    (app / 'host/alternative').rename(workspace / 'alternative')
    run(0, 'build', *compose, *path, cwd=app)
    assert output.read_bytes() == binary

    key = hashlib.sha256('\0'.join(lock[name] for name in ('repository', 'commit', 'digest')).encode()).hexdigest()
    published = app / '_build/dx-provider-artifacts' / key / 'out/chain' / triple / 'release/leaf'
    artifact = published / json.loads((published / 'artifacts.json').read_bytes())['files'][0]['path']
    original = artifact.read_bytes()
    artifact.write_bytes(original + b' ')
    assert 'Published provider artifact digest mismatch' in run(1, *inspection, *pick, cwd=app, invalid=True)
    assert 'Published provider artifact digest mismatch' in run(1, 'build', *compose, *pick, *path, cwd=app, invalid=True)
    assert output.read_bytes() == binary
    artifact.write_bytes(original)

    publish('top', 'cycle-top')
    publish('other', 'cycle-other')
    assert 'implements an unused interface' in run(1, 'build', *compose, *pick, *path, cwd=app, invalid=True)
    assert 'Component provider cycle' in run(1, *inspection, cwd=app, invalid=True)
    assert 'Component provider cycle' in run(1, 'build', *compose, *path, cwd=app, invalid=True)
    assert output.read_bytes() == binary

    detached = bundle.rename(root / 'detached bundle')
    app.rename(root / 'retired package')
    assert run(0, 'run', '--bundle', detached, '--invoke', 'answer()', cwd=root).strip() == '86'
    assert run(0, 'deps', '--bundle', detached, '--json', cwd=root).encode() == updated_report
    assert run(0, 'deps', '--json', '--bundle', detached, cwd=root).encode() == updated_report

    pure = workspace / 'pure'
    (pure / 'wit').mkdir(parents=True)
    (pure / 'lib.dx').write_text(
        '(library "pure" (target pure (component "answer.dx") (world "demo:pure/guest@1.0.0")))')
    (pure / 'answer.dx').write_text('''(module/exports explicit)
(export/fn answer [] i32/T 9)
(export/fn twice [(value i32/T)] i32/T (* 2 value))
(export "answer" answer)
(export "demo:pure/metrics@1.0.0#twice" twice)
''')
    (pure / 'wit/answer.wit').write_text('''package demo:pure@1.0.0;
interface metrics { twice: func(value: s32) -> s32; }
world guest { export answer: func() -> s32; export metrics; }
''')
    target = ['--target', 'pure']
    plan_text = run(0, 'deps', '--json', *target, '--resolve', 'linux-x86-64', 'component',
                    '--artifacts', triple, 'release', '--composition-plan', cwd=pure)
    assert json.loads(plan_text)['composition']['providerSha256'] == {}
    recorded.write_text(plan_text)
    pure_compose = [*target, '--compose-providers', 'linux-x86-64', triple, 'release', *verify]
    assert run(0, 'run', *pure_compose, '--invoke', 'answer()', cwd=pure).strip() == '9'
    pure_bundle = root / 'bundle with an exported interface'
    run(0, 'build', *pure_compose, '--out-dir', pure_bundle, cwd=pure)
    pure.rename(root / 'retired pure package')
    bundle_wit = run(0, 'deps', '--bundle', pure_bundle, '--wit', cwd=root)
    assert 'export answer: func() -> s32;' in bundle_wit
    assert 'export demo:pure/metrics@1.0.0;' in bundle_wit
    assert 'twice: func(value: s32) -> s32;' in bundle_wit
    assert run(0, 'deps', '--wit', '--bundle', pure_bundle, cwd=root) == bundle_wit
    graph = json.loads(run(0, 'deps', '--bundle', pure_bundle, '--wit', '--json', cwd=root))
    assert json.loads(run(0, 'deps', '--json', '--wit', '--bundle', pure_bundle, cwd=root)) == graph
    world, = graph['worlds']
    assert world['exports']['answer']['function']['result'] == 's32'
    interface_id, = [item['interface']['id'] for item in world['exports'].values() if 'interface' in item]
    metrics = graph['interfaces'][interface_id]
    assert metrics['name'] == 'metrics'
    twice = metrics['functions']['twice']
    assert twice['params'] == [{'name': 'value', 'type': 's32'}] and twice['result'] == 's32'
    assert run(0, 'run', '--bundle', pure_bundle, '--invoke', 'answer()', cwd=root).strip() == '9'


with tempfile.TemporaryDirectory(prefix='dx providers ') as directory:
    root = Path(directory)
    check_providers(root)
    check_two_bindings(root)
    check_dependency_index(root)
    check_pinned_resolution(root)
    check_pinned_target_publication(root)
    check_package_index(root)
    check_type_alias_publication(root)
    check_transitive_composition(root)
PY
