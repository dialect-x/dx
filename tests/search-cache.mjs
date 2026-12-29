// Exercise real builds without mutating the working compiler or its cache.
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {constants, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {copyForEdits} from './editable-copy.mjs'

// Exercise the default cache of the disposable checkout.
delete process.env.DX_CACHE_DIR
const root = fileURLToPath(new URL('../', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx search cache '))
const dx = join(work, 'dx')
const compiler = process.env.DX_COMPILER
const options = {cwd: work, encoding: 'utf8'}

async function checkModules(warm) {
  const entry = join(work, 'sample.dx')
  const source = `(module/exports explicit)
(export/fn a [] i32/T 1)
(export/fn b [] i32/T 2)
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
  const reader = file => [join(work, 'tools/select.mjs'), '--compiler', file, '(form export/fn a)', 'sample.dx']
  const select = reader(compiler)
  assert.equal(execFileSync(process.execPath, select, options), 'sample.dx:2:1: (export/fn a [] i32/T 1)\n')
  writeFileSync(entry, '(export/fn a [] i32/T 42)\n')
  const selected = 'sample.dx:1:1: (export/fn a [] i32/T 42)\n'
  assert.equal(execFileSync(process.execPath, select, warm), selected)

  // An explicit seed can reuse the selected reader when the bundled seed is byte-identical.
  mkdirSync(join(work, 'lib'))
  const seed = join(work, 'lib/dx.wasm')
  // An alias of the installation directory must still select the seed slot.
  symlinkSync('lib', join(work, 'seed-link'), 'dir')
  const seeded = reader(join(work, 'seed-link/dx.wasm'))
  writeFileSync(seed, readFileSync(compiler), {flag: 'wx'})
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
  assert.equal(execFileSync(process.execPath, reader(seed), warm), selected)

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

try {
  copyFileSync(join(root, 'dx'), dx, constants.COPYFILE_EXCL)
  copyForEdits(join(root, 'std'), join(work, 'std'), ['reader.dx', 'selector.dx', 'selector-input.dx', 'sexp.dx'])
  copyForEdits(join(root, 'tools'), join(work, 'tools'), ['repository-path.dx', 'span.dx', 'selector-command.dx'])
  copyForEdits(join(root, 'compiler'), join(work, 'compiler'))
  mkdirSync(join(work, 'tree'))
  const bin = join(work, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'wasmtime'), `#!/bin/sh
echo "compiler invoked" >&2
exit 1
`, {flag: 'wx', mode: 0o755})
  const warm = {...options, env: {...process.env, PATH: bin + ':' + process.env.PATH}}
  await checkModules(warm)
  rmSync(join(work, '_build'), {recursive: true})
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
