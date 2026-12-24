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
const embed = ['component', 'embed', '--world', world, wit, core]
const encode = ['component', 'new', '-']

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
  const input = execFileSync('wasm-tools', embed)
  execFileSync('wasm-tools', [...encode, '-o', component], {input})
  execFileSync('wasm-tools', ['validate', component])
  targets()
} finally {
  rmSync(dir, {recursive: true, force: true})
}
