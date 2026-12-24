// Exercise real builds without mutating the working compiler or its cache.
import assert from 'node:assert/strict'
import {execFile, execFileSync, spawnSync} from 'node:child_process'
import {constants, copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, utimesSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {promisify} from 'node:util'
import {copyForEdits} from './editable-copy.mjs'

// Exercise the default cache of the disposable checkout.
delete process.env.DX_CACHE_DIR
const root = fileURLToPath(new URL('../', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx search cache '))
const dx = join(work, 'dx')
const compiler = process.env.DX_COMPILER
const cache = join(work, '_build', 'dx-run-v1')
const args = ['search', 'needle', 'tree']
const options = {cwd: work, encoding: 'utf8'}
const expected = 'tree/file:1:needle\n'
const run = () => execFileSync(dx, args, options)

// A hint miss must leave the canonical proof usable without Node.
function checkToolKey() {
  if (process.platform !== 'linux' || spawnSync('bash', ['-c', 'type -P sha256sum']).status !== 0) return
  const env = {...process.env, DX_COMPILER: ''}
  const entry = realpathSync(dx)
  const probe = ['search', 'needle', 'tree/file']
  const search = () => execFileSync(entry, probe, {...options, env})
  assert.equal(search(), expected)
  const hint = join(work, '_build', 'dx-run-v1', 'search.dx.key')
  const saved = readFileSync(hint, 'utf8')
  assert.match(saved, /^[0-9a-f]{64} /)
  const bin = mkdtempSync(join(work, 'no host '))
  writeFileSync(join(bin, 'node'), `#!/bin/sh
exit 91
`, {flag: 'wx', mode: 0o755})
  env.PATH = bin + ':' + env.PATH
  assert.equal(search(), expected)
  const session = ['search', '--stdio', 'tree', '--', 'file']
  assert.equal(execFileSync(entry, session, {...options, env, input: 'needle\nmissing\n'}),
    '{"ok":true,"matches":["tree/file:1:needle"]}\n{"ok":true,"matches":[]}\n')
  writeFileSync(hint, '0'.repeat(64) + saved.slice(64))
  assert.equal(search(), expected)
  // An uppercase key names a different cache file even with nocasematch enabled.
  writeFileSync(hint, saved.slice(0, 64).toUpperCase() + saved.slice(64))
  assert.equal(execFileSync('bash', ['-O', 'nocasematch', entry, ...probe], {...options, env}), expected)
}

async function checkModules(warm) {
  const entry = join(work, 'sample.dx')
  const source = `(module/exports explicit)
(fn a [] i32/T 1)
(fn b [] i32/T 2)
(fn main [] unit/T ())
(export "first" a)
`
  writeFileSync(entry, source, {flag: 'wx'})
  const {compileStandalone, toolModule} = await import(pathToFileURL(join(work, 'tools/standalone.mjs')))
  const verify = () => {
    for (const names of [undefined, ['a', 'b'], ['b', 'a'], ['a']]) {
      const module = toolModule(compiler, entry, names)
      assert.deepEqual(WebAssembly.Module.exports(module).map(item => item.name), names ?? ['first'])
    }
  }
  verify()
  const build = ['build', 'sample.dx']
  execFileSync(dx, build, options)
  const wasm = readFileSync(join(work, 'sample.wasm'))
  assert.ok(WebAssembly.Module.exports(new WebAssembly.Module(wasm)).some(item => item.name === '_start'))
  const path = process.env.PATH
  try {
    process.env.PATH = warm.env.PATH
    verify()
    execFileSync(dx, build, warm)
    assert.deepEqual(readFileSync(join(work, 'sample.wasm')), wasm)
  } finally {
    process.env.PATH = path
  }

  // Exercise the reader module cache independently of the launcher's WASI command cache.
  const reader = file => [join(work, 'tools/select.mjs'), '--compiler', file, '(form fn a)', 'sample.dx']
  const select = reader(compiler)
  assert.equal(execFileSync(process.execPath, select, options), 'sample.dx:2:1: (fn a [] i32/T 1)\n')
  writeFileSync(entry, '(fn a [] i32/T 42)\n')
  const selected = 'sample.dx:1:1: (fn a [] i32/T 42)\n'
  assert.equal(execFileSync(process.execPath, select, warm), selected)

  // An explicit seed can reuse the selected reader when the bundled seed is byte-identical.
  mkdirSync(join(work, 'lib'))
  const seed = join(work, 'lib/dx.wasm')
  const seeded = reader(seed)
  writeFileSync(seed, readFileSync(compiler), {flag: 'wx'})
  checkToolKey()
  assert.equal(execFileSync(process.execPath, seeded, warm), selected)
  // A small command replays a real reader build without another full compiler startup.
  const report = compileStandalone(compiler, join(work, 'tools/span.dx'), 'module-inputs')
  const replay = join(work, 'replay.dx')
  writeFileSync(replay, `(import std/cli) (fn main [] unit/T (cli/print ${JSON.stringify(report.toString())}))`, {flag: 'wx'})
  writeFileSync(seed, compileStandalone(compiler, replay, 'build'))
  assert.match(spawnSync(process.execPath, seeded, warm).stderr, /compiler invoked/)
  assert.equal(execFileSync(process.execPath, seeded, options), selected)
  assert.equal(execFileSync(process.execPath, select, warm), selected)
  assert.equal(execFileSync(process.execPath, seeded, warm), selected)

  for (const file of ['tools/span.dx', 'tools/selector-command.dx', 'std/reader.dx', 'std/selector.dx', 'std/selector-input.dx', 'std/sexp.dx']) {
    const input = join(work, file)
    const original = readFileSync(input)
    writeFileSync(input, Buffer.concat([original, Buffer.from('\n; changed\n')]))
    for (const args of [select, seeded]) {
      const result = spawnSync(process.execPath, args, warm)
      assert.notEqual(result.status, 0)
      assert.match(result.stderr, /compiler invoked/)
    }
    writeFileSync(input, original)
  }
}

function edit(file, before, after, check) {
  const path = join(work, file)
  const original = readFileSync(path, 'utf8')
  assert.ok(before && original.includes(before), `Missing edit in ${file}: ${before}`)
  writeFileSync(path, original.replace(before, after))
  check()
  writeFileSync(path, original)
  assert.equal(run(), expected)
}
try {
  copyFileSync(join(root, 'dx'), dx, constants.COPYFILE_EXCL)
  copyForEdits(join(root, 'std'), join(work, 'std'), ['text.dx', 'reader.dx', 'selector.dx', 'selector-input.dx', 'sexp.dx'])
  copyForEdits(join(root, 'tools'), join(work, 'tools'), ['search.dx', 'repository-path.dx', 'span.dx', 'selector-command.dx'])
  copyForEdits(join(root, 'compiler'), join(work, 'compiler'), ['pipeline.dx'])
  mkdirSync(join(work, 'tree'))
  for (const name of ['file', '.hidden', '_build']) writeFileSync(join(work, 'tree', name), 'needle')
  assert.equal(run(), expected)
  edit('tools/search.dx', 'start start 1 0', 'start start 2 0', () => {
    assert.equal(run(), 'tree/file:2:needle\n')
  })
  edit('tools/repository-path.dx', '"_build"', '"_other"', () => {
    assert.equal(run(), 'tree/_build:1:needle\n' + expected)
  })
  // Locate the public predicate independently of its private search helpers.
  const prefix = execFileSync(dx, ['select', '--forms', '(form fn starts-with)', 'std/text.dx'], options).trimEnd()
  edit('std/text.dx', prefix, '(fn starts-with [(s text/T) (p text/T)] bool/T false)', () => {
    assert.equal(run(), 'tree/.hidden:1:needle\n' + expected)
  })
  assert.equal(run(), expected)
  const bin = join(work, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'wasmtime'), `#!/bin/sh
case " $* " in
  *" needle directory tree ") exec "$RUNTIME" "$@" ;;
  *) echo "compiler invoked" >&2; exit 1 ;;
esac
`, {flag: 'wx', mode: 0o755})
  const runtime = execFileSync('bash', ['-c', 'type -P wasmtime'], {encoding: 'utf8'}).trim()
  const warm = {...options, env: {...process.env, RUNTIME: runtime, PATH: bin + ':' + process.env.PATH}}
  const verified = process.platform === 'linux' && process.arch === 'x64' &&
    spawnSync('bash', ['-c', 'type -P sha256sum wasm-tools']).status === 0
  edit('tree/file', 'needle', 'another needle', () => {
    assert.equal(execFileSync(dx, args, verified ? warm : options), 'tree/file:1:another needle\n')
  })
  const other = join(work, 'other.wasm')
  writeFileSync(other, 'different compiler', {flag: 'wx'})
  const result = spawnSync(dx, args, {...warm, env: {...warm.env, DX_COMPILER: other}})
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /compiler invoked/)
  await checkModules(warm)
  rmSync(join(work, '_build'), {recursive: true})
  const launches = await Promise.all(Array.from({length: 3}, () => promisify(execFile)(dx, args, options)))
  for (const {stdout} of launches) assert.equal(stdout, expected)
  if (verified) {
    const files = readdirSync(cache).filter(name => name.endsWith('.wasm'))
    assert.equal(files.length, 1)
    writeFileSync(join(cache, files[0]), 'broken')
    assert.equal(run(), expected)
  }
  writeFileSync(join(work, 'lib/dx.wasm'), readFileSync(compiler))
  const moduleUrl = pathToFileURL(join(work, 'tools/test-discovery.mjs')).href
  const prepared = (wanted, env) => {
    const script = `import {preparedDiscovery} from ${JSON.stringify(moduleUrl)}
      if (Boolean(preparedDiscovery()) !== ${wanted}) throw Error('wrong discovery cache state')`
    execFileSync(process.execPath, ['--input-type=module', '-e', script], {...options, env})
  }
  prepared(false, warm.env)
  execFileSync(process.execPath, ['tools/test-discovery.mjs'], options)
  prepared(true, warm.env)
  const helper = join(work, 'tools/repository-path.dx')
  const original = readFileSync(helper, 'utf8')
  assert.match(original, /"_build"/)
  writeFileSync(helper, original.replace('"_build"', '"_other"'))
  utimesSync(helper, 1, 1)
  prepared(false, warm.env)
  writeFileSync(helper, original)
  prepared(true, warm.env)
  const suite = 'tree/example.test.dx'
  writeFileSync(join(work, suite), '(test "prepared discovery" true)', {flag: 'wx'})
  const test = ['test', '--list', 'tree']
  const listing = execFileSync(dx, test, options)
  assert.equal(execFileSync(dx, test, warm), listing)
} finally {
  rmSync(work, {recursive: true, force: true})
}
