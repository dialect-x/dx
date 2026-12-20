import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'

const dx = resolve(process.argv[2] || 'dx')
const root = mkdtempSync(join(tmpdir(), 'dx providers '))
const native = 'host/viewport-native.json'
const browser = 'host/viewport-browser.json'
const viewport = join(root, 'app/viewport')
const command = ['deps', '--workspace', root, '--json', '--target', 'widget', '--resolve']
const features = (...items) => items.flatMap(name => ['--feature', name])
const linux = ['linux-x86-64', 'component', ...features('wasmtime-48', 'component-model')]
const web = ['browser', 'core', ...features('function-references')]
const providers = ['--provider', native, '--provider', browser]
const grant = ['--grant', 'width']

function run(status, args, invalid = false) {
  const {stdout, stderr, status: actual} = spawnSync(dx, args, {encoding: 'utf8'})
  assert.equal(actual, status, args.join(' ') + '\n' + stdout + stderr)
  assert.equal(invalid ? stdout : stderr, '')
  return invalid ? stderr : stdout
}

function widget(status, ...options) {
  const report = JSON.parse(run(status === 'ready' ? 0 : 1, [...command, ...options, viewport]))
  const {ready, bindings} = report.resolution
  assert.equal(bindings.length, 1)
  assert.equal(ready, status === 'ready')
  assert.equal(bindings[0].status, status)
  assert.equal(bindings[0].module, report.imports.find(item => item.retained).module)
  return bindings[0]
}

try {
  // Exercise the public command and compare the complete table, including row order.
  const matrix = run(0, ['run', '--read-dir', 'host', 'tools/provider-matrix.dx',
    'viewport-browser.json', 'viewport-native.json', 'solver/provider.json'])
  const section = readFileSync('host/README.md', 'utf8').split('### Provider support matrix\n\n')[1]
  assert.equal(matrix, section.split('\n\n')[0] + '\n')
  cpSync('app/viewport', viewport, {recursive: true})
  cpSync('wit/viewport', join(root, 'wit/viewport'), {recursive: true})
  const pure = JSON.parse(run(0, ['deps', '--workspace', '.', '--json', '--target', 'motion',
    '--resolve', ...web, 'app/motion']))
  assert.deepEqual(pure.resolution.bindings, [])
  assert.equal(pure.resolution.ready, true)
  assert.equal(widget('missing', ...web, ...grant).selected, null)
  const denied = widget('ungranted', ...web, ...providers)
  assert.equal(denied.selected, 'viewport-browser')
  assert.deepEqual(denied.candidates[0].ungranted, ['width'])
  assert.equal(widget('ready', ...web, ...providers, ...grant).selected, denied.selected)
  assert.equal(widget('ready', ...linux, ...providers, ...grant).selected, 'viewport-wasmtime')
  const absent = widget('incompatible', 'linux-arm64', 'component', ...features('wasmtime-48', 'component-model'),
    '--provider', native, ...grant)
  assert.deepEqual(absent.candidates[0].reasons, ['platform linux-x86-64 does not match linux-arm64'])
  const wrong = widget('incompatible', 'browser', 'component', '--provider', browser, ...grant)
  assert.deepEqual(wrong.candidates[0].reasons,
    ['ABI core does not match component', 'missing feature function-references'])
  const shown = run(1, [...command.filter(arg => arg !== '--json'), ...web, '--provider', browser, viewport])
  assert.ok(shown.includes('(interface "dx:viewport/metrics@0.1.0" ungranted'))
  assert.ok(shown.includes('(provider "viewport-browser" (ungranted "width"))'))

  // An edited manifest takes effect even on a core cache hit.
  const second = join(root, 'alternative.json')
  const manifest = {...JSON.parse(readFileSync(browser)), id: 'another'}
  const extra = ['--provider', second]
  writeFileSync(second, JSON.stringify(manifest), {flag: 'wx'})
  const ambiguous = widget('ambiguous', ...web, ...providers, ...extra, ...grant)
  assert.deepEqual(widget('ambiguous', ...web, ...extra, ...providers, ...grant), ambiguous)
  manifest.module = 'dx:viewport/metrics@0.1.1'
  writeFileSync(second, JSON.stringify(manifest))
  assert.match(widget('incompatible', ...web, ...extra).candidates[0].reasons[0], /0\.1\.1.*0\.1\.0/)
  writeFileSync(second, '{}')
  assert.match(run(1, [...command, ...web, ...extra, viewport], true), /alternative\.json: .*missing field/)
  const alias = join(root, 'alias.json')
  symlinkSync(second, alias)
  assert.match(run(1, [...command, ...web, '--provider', alias, viewport], true), /regular provider file/)
  run(2, [...command, 'browser'], true)

  // WIT signedness changes without a core type change.
  const wit = join(root, 'wit/viewport/0.1.0/widget.wit')
  writeFileSync(wit, readFileSync(wit, 'utf8').replace('width: func() -> s32', 'width: func() -> u32'))
  const mismatch = widget('incompatible', ...web, '--provider', browser, ...grant)
  assert.match(mismatch.candidates[0].reasons[0], /signature of width .*s32.*u32/)

  // A compatible version can be substituted when only one interface version exists in the world.
  // Check the actual public WIT against the declaration before reporting either ABI ready.
  const entry = join(viewport, 'widget.dx')
  const program = readFileSync(entry, 'utf8')
  writeFileSync(entry, program.replace('metrics@0.1.0', 'metrics@0.1.1'))
  for (const target of [web, linux]) {
    assert.match(run(1, [...command, ...target, ...providers, ...grant, viewport], true),
      /no exact WIT interface for retained core import dx:viewport\/metrics@0\.1\.1#width/)
  }

  // An imported resource can require host behavior without listing a freestanding function.
  writeFileSync(wit, `package dx:viewport@0.1.0;
    interface metrics { resource window; }
    world widget { import metrics; export center: func(x: s32) -> s32; }`)
  writeFileSync(entry, `(import/fn drop "dx:viewport/metrics@0.1.0" "[resource-drop]window" [i32/T] unit/T)
(fn center [(x i32/T)] i32/T (do (drop x) x))`)
  assert.match(run(1, [...command, ...linux, viewport], true), /no exact WIT function.*resource-drop/)

  // Type-only world imports do not require a second provider or permission.
  const solver = ['deps', '--workspace', '.', '--json', '--target', 'verify', '--resolve', ...linux,
    ...features('gc', 'tail-call', 'function-references', 'z3'), '--provider', 'host/solver/provider.json']
  const plan = JSON.parse(run(0, [...solver, '--grant', 'solver', 'verify/integer'])).resolution
  assert.deepEqual(plan.bindings.map(item => item.selected), ['solver-z3'])
  assert.equal(JSON.parse(run(1, [...solver, 'verify/integer'])).resolution.bindings[0].status, 'ungranted')
} finally {
  rmSync(root, {recursive: true, force: true})
}
