import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'dx component '))
const wit = 'wit/motion/0.1.0'
const world = 'dx:motion/simulation@0.1.0'
const core = join(dir, 'motion.wasm')
const component = join(dir, 'simulation.wasm')
const embed = (path, name = world) => ['component', 'embed', '--world', name, wit, path]
const encode = ['component', 'new', '-']

function reject(args, pattern, input) {
  const result = spawnSync('wasm-tools', args, {input})
  if (result.error) throw result.error
  assert.equal(result.status, 1)
  assert.equal(result.stdout.length, 0)
  assert.match(result.stderr.toString(), pattern)
}

// Step one unit at a time to check the closed form independently on small inputs.
function walk(start, velocity, ticks, limit) {
  let direction = Math.sign(velocity)
  let position = start
  for (let i = 0; i < Math.abs(velocity) * ticks; i++) {
    if (position === 0) direction = 1
    if (position === limit) direction = -1
    position += direction
  }
  return position
}

function booleans() {
  const cwd = join(dir, 'flags')
  mkdirSync(cwd)
  const run = (...args) => execFileSync(resolve('dx'), args, {cwd})
  const source = join(cwd, 'flag.dx')
  const helper = join(cwd, 'logic.dx')
  const contract = join(cwd, 'flag.wit')
  const output = join(cwd, 'flag.component.wasm')
  writeFileSync(join(cwd, 'dx.lib'), `(library "flags"
    (target flag (component "flag.dx") (world "dx:probe/probe@0.1.0" (path "."))))`, {flag: 'wx'})
  writeFileSync(contract, `package dx:probe@0.1.0;
world probe {
  export signal: func(enabled: bool);
  export invert: func(value: bool) -> bool;
}`, {flag: 'wx'})
  writeFileSync(helper, '(fn flip [(value bool/T)] bool/T (! value))', {flag: 'wx'})
  writeFileSync(source, `(import logic)
(fn/private signal [(enabled bool/T)] unit/T ())
(export/values "signal" signal)
(fn invert [(value bool/T)] bool/T
  (do (apply (ref/values signal) value) (logic/flip value)))`, {flag: 'wx'})
  run('check', '--target', 'flag')
  run('build', '--target', 'flag')
  execFileSync('wasm-tools', ['validate', output])
  const invoke = call => execFileSync('wasmtime', ['run', '--invoke', call, output], {encoding: 'utf8'}).trim()
  assert.equal(invoke('signal(true)'), '()')
  assert.equal(invoke('signal(false)'), '()')
  assert.equal(invoke('invert(true)'), 'false')
  assert.equal(invoke('invert(false)'), 'true')
  // An unused dependency import needs no WIT declaration or grant.
  const pure = readFileSync(output)
  writeFileSync(helper, `(import/fn width "dx:viewport/metrics@0.1.0" "width" [] i32/T)
(fn unused [] i32/T (width))
(fn flip [(value bool/T)] bool/T (! value))`)
  run('build', '--target', 'flag')
  assert.deepEqual(readFileSync(output), pure)
  const core = join(cwd, 'flag.core.wasm')
  run('build', '--module', '--target', 'flag')
  assert.deepEqual(JSON.parse(run('deps', '--json', '--target', 'flag')).imports, [
    {module: 'dx:viewport/metrics@0.1.0', name: 'width', path: 'logic.dx', line: 1, column: 12, retained: false},
  ])
  assert.deepEqual(JSON.parse(run('deps', '--json', '--target', 'flag', '--resolve', 'browser', 'core')).resolution.bindings, [])
  const trimmed = readFileSync(core)
  const module = new WebAssembly.Module(trimmed)
  assert.deepEqual(WebAssembly.Module.imports(module), [])
  assert.equal(new WebAssembly.Instance(module).exports.invert(0), 1)
  run('build', '--module', 'flag.dx')
  const plain = new WebAssembly.Module(readFileSync(join(cwd, 'flag.wasm')))
  assert.deepEqual(WebAssembly.Module.imports(plain), [
    {module: 'dx:viewport/metrics@0.1.0', name: 'width', kind: 'function'},
  ])
  writeFileSync(helper, readFileSync(helper, 'utf8').replace('(! value)', '(= (width) 0)'))
  const required = spawnSync(resolve('dx'), ['build', '--target', 'flag'], {cwd, encoding: 'utf8'})
  assert.equal(required.status, 1, required.stderr)
  assert.ok(required.stderr.includes('dx:viewport/metrics@0.1.0'), required.stderr)
  const badCore = spawnSync(resolve('dx'), ['build', '--module', '--target', 'flag'], {cwd, encoding: 'utf8'})
  assert.equal(badCore.status, 1, badCore.stderr)
  assert.equal(badCore.stderr, required.stderr)
  assert.deepEqual(readFileSync(core), trimmed)
  assert.deepEqual(readFileSync(output), pure)
  writeFileSync(helper, '(fn flip [(value bool/T)] bool/T value)')
  run('build', '--target', 'flag')
  assert.equal(invoke('invert(true)'), 'true')

  // Lowering a WIT import also needs a structural signature when dX takes a typed reference to it.
  writeFileSync(contract, `package dx:probe@0.1.0;
world probe {
  import source: func(enabled: bool) -> bool;
  export answer: func(enabled: bool) -> bool;
}`)
  writeFileSync(source, `(import/fn read "$root" "source" [bool/T] bool/T)
(fn answer [(enabled bool/T)] bool/T (apply (ref/func read) enabled))`)
  run('check', '--target', 'flag')
  run('build', '--module', '--target', 'flag', '-o', core)
  const adapted = new WebAssembly.Module(readFileSync(core))
  assert.deepEqual(WebAssembly.Module.imports(adapted), [{module: '$root', name: 'source', kind: 'function'}])
  const guest = new WebAssembly.Instance(adapted, {$root: {source: x => 1 - x}})
  assert.equal(guest.exports.answer(1), 0)
  assert.equal(guest.exports.answer(0), 1)
}

// The same import name can occur in distinct declarations, even inside a dependency of a dependency.
function requirements() {
  const root = join(dir, 'local providers')
  const app = join(root, 'app')
  const layout = join(root, 'layout')
  const metrics = join(root, 'metrics')
  for (const path of [app, layout, metrics]) mkdirSync(path, {recursive: true})
  const put = (base, file, value) => writeFileSync(join(base, file), value, {flag: 'wx'})
  put(app, 'dx.lib', `(library "app"
    (depend layout (path "../layout"))
    (target widget (component "widget.dx") (world "dx:viewport/widget@0.1.0" (path ".")))
    (target tool (command "main.dx")))`)
  put(app, 'widget.dx', '(import layout/place) (fn center [(size i32/T)] i32/T (place/center size))')
  put(app, 'main.dx', '(fn main [] unit/T ())')
  put(app, 'widget.wit', readFileSync('wit/viewport/0.1.0/widget.wit'))
  put(layout, 'dx.lib', '(library "layout" (expose place) (depend metrics (path "../metrics")))')
  put(layout, 'place.dx', '(import metrics/screen) (fn center [(size i32/T)] i32/T (- (screen/width) size))')
  put(metrics, 'dx.lib', '(library "metrics" (expose screen))')
  const module = 'dx:viewport/metrics@0.1.0'
  const source = `(import/fn left "${module}" "width" [] i32/T)
(import/fn right "${module}" "width" [] i32/T)
(fn width [] i32/T (right))`
  put(metrics, 'screen.dx', source)
  const dx = resolve('dx')
  const args = ['deps', '--workspace', root]
  const flags = ['--target', 'widget', app]
  const report = () => JSON.parse(execFileSync(dx, [...args, '--json', ...flags]))
  const row = {module, name: 'width', path: 'metrics/screen.dx', column: 12}
  assert.deepEqual(report(), {
    target: 'widget', world: 'dx:viewport/widget@0.1.0', entry: 'app/widget.dx',
    imports: [{...row, line: 1, retained: false}, {...row, line: 2, retained: true}],
  })
  assert.equal(execFileSync(dx, [...args, ...flags], {encoding: 'utf8'}),
    `(component "widget" (world "dx:viewport/widget@0.1.0") (entry "app/widget.dx")
  (import "${module}" "width" (source "metrics/screen.dx" 1 12) (retained false))
  (import "${module}" "width" (source "metrics/screen.dx" 2 12) (retained true)))
`)
  writeFileSync(join(metrics, 'screen.dx'), source.replace('(right)', '(left)'))
  const provider = JSON.parse(execFileSync(dx, [...args, '--json', '--target', 'widget', '--resolve', 'browser', 'core',
    '--feature', 'function-references', '--provider', 'host/viewport-browser.json', '--grant', 'width', app]))
  assert.equal(provider.resolution.ready, true)
  assert.deepEqual(provider.resolution.bindings.map(item => item.selected), ['viewport-browser'])
  const retained = report().imports.filter(x => x.retained)
  assert.deepEqual(retained, [{...row, line: 1, retained: true}])
  execFileSync(dx, ['build', '--workspace', root, '--module', '--target', 'widget'], {cwd: app})
  const core = new WebAssembly.Module(readFileSync(join(app, 'widget.core.wasm')))
  assert.deepEqual(WebAssembly.Module.imports(core), retained.map(({module, name}) => ({module, name, kind: 'function'})))
  const invalid = spawnSync(dx, [...args, '--target', 'tool', app], {encoding: 'utf8'})
  assert.equal(invalid.status, 2)
  assert.match(invalid.stderr, /expects a component target/)
  assert.equal(invalid.stdout, '')
}

// A compatible patch release cannot replace an exact version chosen by the core module.
function exactVersions() {
  const cwd = join(dir, 'versions')
  const dx = resolve('dx')
  mkdirSync(cwd)
  const owner = version => 'dx:viewport/metrics@' + version
  const older = '0.1.0'
  const newer = '0.1.1'
  for (const version of [older, newer]) {
    mkdirSync(join(cwd, version))
    writeFileSync(join(cwd, version, 'viewport.wit'),
      'package dx:viewport@' + version + '; interface metrics { width: func() -> s32; }', {flag: 'wx'})
  }
  writeFileSync(join(cwd, 'dx.lib'), `(library "screen"
    (target sum (component "screen.dx")
      (world "dx:screen/reader@1.0.0" (path ".")
        (depend (path "${older}"))
        (depend (path "${newer}")))))`, {flag: 'wx'})
  writeFileSync(join(cwd, 'screen.wit'), `package dx:screen@1.0.0;
    world reader { import ${owner(older)}; import ${owner(newer)}; export sum: func() -> s32; }`, {flag: 'wx'})
  const source = `(import/fn left "${owner(older)}" "width" [] i32/T)
(import/fn right "${owner(newer)}" "width" [] i32/T)`
  for (const [body, expected] of [['(left)', [older]], ['(+ (left) (right))', [older, newer]], ['(right)', [newer]]]) {
    writeFileSync(join(cwd, 'screen.dx'), source + '\n(fn sum [] i32/T ' + body + ')')
    execFileSync(dx, ['build', '--target', 'sum'], {cwd})
    const graph = JSON.parse(execFileSync('wasm-tools', ['component', 'wit', '--json', 'screen.component.wasm'], {cwd}))
    const imports = Object.values(graph.worlds[0].imports).map(item => {
      const iface = graph.interfaces[item.interface.id]
      assert.equal(iface.name, 'metrics')
      return graph.packages[iface.package].name
    })
    assert.deepEqual(imports.sort(), expected.map(v => 'dx:viewport@' + v))
  }
  // With only the older interface in the world, encoding used to rewrite the newer core import.
  const component = join(cwd, 'screen.component.wasm')
  const before = readFileSync(component)
  const path = join(cwd, 'screen.wit')
  writeFileSync(path, readFileSync(path, 'utf8').replace('import ' + owner(newer) + ';', ''))
  const flags = ['--target', 'sum']
  for (const command of [['check'], ['build'], ['build', '--module'], ['deps'], ['deps', '--json']]) {
    const result = spawnSync(dx, [...command, ...flags], {cwd, encoding: 'utf8'})
    assert.equal(result.status, 1, result.stderr)
    assert.equal(result.stdout, '')
    assert.ok(result.stderr.includes('screen.dx:2:12: no exact WIT interface'), result.stderr)
    assert.ok(result.stderr.includes(owner(newer) + '#width'), result.stderr)
    assert.ok(result.stderr.includes(owner(older)), result.stderr)
    assert.deepEqual(readFileSync(component), before)
    assert.equal(existsSync(join(cwd, 'screen.core.wasm')), false)
  }
  execFileSync(dx, ['build', '--module', 'screen.dx'], {cwd})
  const module = new WebAssembly.Module(readFileSync(join(cwd, 'screen.wasm')))
  assert.deepEqual(WebAssembly.Module.imports(module).map(i => i.module), [owner(older), owner(newer)])
}

function targets() {
  const root = join(dir, 'workspace')
  const app = join(root, 'app')
  const api = join(root, 'local wit')
  const manifest = join(app, 'dx.lib')
  const source = join(app, 'motion.dx')
  const contract = join(api, 'simulation.wit')
  const output = join(app, 'motion.component.wasm')
  const dx = resolve('dx')
  const flags = ['--workspace', '..', '--target', 'motion']
  const launcher = env => (status, ...args) => {
    const result = spawnSync(dx, args, {cwd: app, encoding: 'utf8', env})
    assert.equal(result.status, status, result.stdout + result.stderr)
    assert.equal(status ? result.stdout : result.stderr, '')
    return status ? result.stderr : result.stdout
  }
  const run = launcher(process.env)
  // Keep target discovery and WIT validation live while forbidding a second dX compilation.
  const bin = join(dir, 'warm')
  mkdirSync(bin)
  writeFileSync(join(bin, 'wasmtime'), `#!/bin/sh
for arg do
  if [ "$arg" = component-inputs ]; then
    echo "Unexpected component compilation" >&2
    exit 1
  fi
done
PATH=$DX_ORIGINAL_PATH exec wasmtime "$@"
`, {flag: 'wx', mode: 0o755})
  const hit = launcher({...process.env, PATH: bin + ':' + process.env.PATH, DX_ORIGINAL_PATH: process.env.PATH})
  mkdirSync(app, {recursive: true})
  mkdirSync(api)
  const config = readFileSync('app/motion/dx.lib', 'utf8').replace('../../' + wit, '../local wit')
  writeFileSync(manifest, config, {flag: 'wx'})
  const libraries = JSON.parse(run(0, 'deps', '--workspace', '..', '--json')).libraries
  assert.deepEqual(libraries[0].targets, [{name: 'motion', component: 'motion.dx', world, path: '../local wit'}])
  assert.ok(run(0, 'deps', '--workspace', '..').includes(
    '(target "motion" (component "motion.dx") (world "' + world + '" (path "../local wit")))'))
  const program = readFileSync('app/motion/motion.dx', 'utf8')
  const definition = readFileSync(join(wit, 'simulation.wit'), 'utf8')
  writeFileSync(source, program, {flag: 'wx'})
  writeFileSync(contract, definition, {flag: 'wx'})
  assert.match(run(1, 'check', '--target', 'motion'), /outside the granted workspace/)
  run(0, 'check', ...flags)
  assert.deepEqual(JSON.parse(hit(0, 'deps', '--workspace', '..', '--json', '--target', 'motion')),
    {target: 'motion', world, entry: 'app/motion.dx', imports: []})
  assert.equal(existsSync(output), false)
  hit(0, 'build', ...flags)
  const good = readFileSync(component)
  assert.deepEqual(readFileSync(output), good)
  assert.match(run(2, 'run', ...flags), /component host/)
  for (const extra of [['--format', 'native'], ['--format', 'wat'], ['--source-map']]) {
    assert.match(run(2, 'build', ...flags, ...extra), /Component targets/)
  }
  for (const path of [manifest, source, contract]) {
    const alias = join(app, 'alias.wasm')
    linkSync(path, alias)
    // The launcher checks the entry before the component builder checks the other inputs.
    assert.match(hit(path === source ? 2 : 1, 'build', ...flags, '-o', alias), /Invalid output path/)
    rmSync(alias)
  }
  writeFileSync(contract, definition.replace('ticks: s32', 'ticks: s64'))
  for (const mode of ['check', 'build', 'deps']) assert.match(hit(1, mode, ...flags), /type mismatch.*position/)
  assert.deepEqual(readFileSync(output), good)
  writeFileSync(contract, definition)
  writeFileSync(source, '(fn position [] i32/T 0)')
  assert.match(run(1, 'build', ...flags), /type mismatch.*position/)
  writeFileSync(source, program)
  writeFileSync(manifest, config.replace('@0.1.0', '@0.2.0'))
  assert.match(run(1, 'build', ...flags), /dx:motion@0\.2\.0/)
  writeFileSync(manifest, config)
  rmSync(contract)
  symlinkSync(join(dir, 'outside.wit'), contract)
  assert.match(run(1, 'build', ...flags), /regular WIT file/)
  assert.deepEqual(readFileSync(output), good)
  rmSync(contract)
  writeFileSync(contract, definition)
  run(0, 'build', ...flags, '-o', 'repaired.wasm')
  assert.deepEqual(readFileSync(join(app, 'repaired.wasm')), good)

  // Resolve a transitive include using only the directories listed by this target.
  const view = join(root, 'view')
  const middle = join(root, 'middle')
  mkdirSync(view)
  mkdirSync(middle)
  const put = (dir, text) => writeFileSync(join(dir, 'api.wit'), text, {flag: 'wx'})
  put(view, 'package dx:view@0.1.0;\nworld preview { include dx:step/move@1.0.0; }\n')
  put(middle, 'package dx:step@1.0.0;\nworld move { include dx:motion/simulation@0.1.0; }\n')
  const target = 'dx:view/preview@0.1.0'
  const declared = `(library "motion"
    (target motion (component "motion.dx")
      (world "dx:view/preview@0.1.0" (path "../view")
        (depend (path "../middle"))
        (depend (path "../local wit")))))`
  writeFileSync(manifest, declared)
  const graph = JSON.parse(run(0, 'deps', '--workspace', '..', '--json'))
  assert.deepEqual(graph.libraries[0].targets, [{
    name: 'motion', component: 'motion.dx', world: target, path: '../view', witDependencies: ['../middle', '../local wit'],
  }])
  assert.ok(run(0, 'deps', '--workspace', '..').includes(
    '(world "' + target + '" (path "../view") (depend (path "../middle")) (depend (path "../local wit")))'))
  run(0, 'check', ...flags)
  hit(0, 'build', ...flags)
  const composed = readFileSync(output)
  assert.deepEqual(composed, good)
  const call = ['run', '--invoke', 'position(3, -5, 3, 10)', output]
  assert.equal(execFileSync('wasmtime', call, {encoding: 'utf8'}).trim(), '8')

  // Revalidate every WIT input on a core cache hit and preserve the working component.
  writeFileSync(contract, definition.replace('ticks: s32', 'ticks: s64'))
  for (const mode of ['check', 'build', 'deps']) assert.match(hit(1, mode, ...flags), /type mismatch.*position/)
  writeFileSync(contract, definition.replace('dx:motion@0.1.0', 'dx:motion@0.1.1'))
  const missing = /dx:motion(?:\/simulation)?@0\.1\.0/
  assert.match(hit(1, 'check', ...flags), missing)
  writeFileSync(contract, 'invalid')
  const error = hit(1, 'check', ...flags)
  assert.ok(error.includes(contract), error)
  assert.ok(!error.includes(join(tmpdir(), 'dx-wit-')), error)
  assert.ok(!error.includes(join(view, 'deps')), error)
  // A missing package header can yield only a directory diagnostic.
  writeFileSync(contract, 'world simulation {}')
  const noHeader = hit(1, 'check', ...flags)
  assert.ok(noHeader.includes(api), noHeader)
  assert.ok(!noHeader.includes(join(view, 'deps')), noHeader)
  rmSync(contract)
  symlinkSync(join(middle, 'api.wit'), contract)
  assert.match(hit(1, 'check', ...flags), /regular WIT file/)
  rmSync(contract)
  writeFileSync(contract, definition, {flag: 'wx'})
  const alias = join(app, 'linked.wasm')
  linkSync(contract, alias)
  assert.match(hit(1, 'build', ...flags, '-o', alias), /Invalid output path/)
  mkdirSync(join(api, 'deps'))
  assert.match(hit(1, 'check', ...flags), /Declare WIT dependencies in dx.lib/)
  rmSync(join(api, 'deps'), {recursive: true})
  symlinkSync(api, join(root, 'link'))
  const copy = join(root, 'copy')
  mkdirSync(copy)
  put(copy, definition)
  for (const [config, pattern] of [
    [declared.replace('../middle', '../copy'), /defined in two different locations|duplicate package/],
    [declared.replace('../local wit', '../link'), /without symlinks/],
    [declared.replace('../local wit', '../..'), /outside the granted workspace/],
    [declared.replace(target, world), /Expected WIT package dx:motion@0\.1\.0/],
    [declared.replace('(depend (path "../local wit"))', ''), missing],
  ]) {
    writeFileSync(manifest, config)
    assert.match(run(1, 'build', ...flags), pattern)
  }
  assert.deepEqual(readFileSync(output), composed)
  const aliasPaths = declared.replace('../middle', 'api').replace('../local wit', '../app/api')
  writeFileSync(manifest, aliasPaths)
  assert.match(run(1, 'deps'), /^dx\.lib:\d+:\d+: duplicate WIT directory/)
  assert.match(run(1, 'deps', '--workspace', '..', '--json'), /^app\/dx\.lib:\d+:\d+: duplicate WIT directory/)
  assert.match(run(1, 'check', ...flags), /duplicate WIT directory/)
  writeFileSync(manifest, declared)
  run(0, 'build', ...flags)
  assert.deepEqual(readFileSync(output), composed)
}

try {
  execFileSync('./dx', ['build', '--module', 'app/motion/motion.dx', '-o', core])
  const module = new WebAssembly.Module(readFileSync(core))
  assert.deepEqual(WebAssembly.Module.imports(module), [])
  const {position} = new WebAssembly.Instance(module).exports
  for (let limit = 1; limit <= 8; limit++) {
    for (let start = 0; start <= limit; start++) {
      for (let velocity = -12; velocity <= 12; velocity++) {
        for (let ticks = 0; ticks <= 10; ticks++) {
          assert.equal(position(start, velocity, ticks, limit), walk(start, velocity, ticks, limit))
        }
      }
    }
  }

  const input = execFileSync('wasm-tools', embed(core))
  execFileSync('wasm-tools', [...encode, '-o', component], {input})
  execFileSync('wasm-tools', ['validate', component])
  targets()
  requirements()
  exactVersions()
  booleans()
  const min = -2147483648
  const max = 2147483647
  for (const [expected, ...args] of [
    [8, 3, -5, 3, 10],
    [10, 4, 3, 2, 10],
    [0, 0, -7, 6, 7],
    [4, 4, min, 0, 7],
    [max, max, min, max, max],
    [max, 0, max, max, max],
    [-1, -1, 1, 2, 5],
    [-1, 6, 1, 2, 5],
    [-1, 1, 1, -1, 5],
    [-1, 0, 0, 0, 0],
  ]) {
    const call = 'position(' + args.join(', ') + ')'
    assert.equal(position(...args), expected, call)
    const output = execFileSync('wasmtime', ['run', '--invoke', call, component], {encoding: 'utf8'})
    assert.equal(output.trim(), String(expected), call)
  }

  reject(embed(core, 'dx:motion/simulation@0.2.0'), /dx:motion@0\.2\.0/)
  reject(embed(core, 'dx:motion/unknown@0.1.0'), /unknown.*dx:motion@0\.1\.0/)
  const bad = join(dir, 'bad.dx')
  const wrong = join(dir, 'wrong.wasm')
  writeFileSync(bad, '(fn position [(x i32/T)] i32/T x)', {flag: 'wx'})
  execFileSync('./dx', ['build', '--module', bad, '-o', wrong])
  reject(encode, /type mismatch.*position/, execFileSync('wasm-tools', embed(wrong)))
} finally {
  rmSync(dir, {recursive: true, force: true})
}
