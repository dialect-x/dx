// Exercise real builds without mutating the working compiler or its cache.
import assert from 'node:assert/strict'
import {execFile, execFileSync, spawnSync} from 'node:child_process'
import {cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {promisify} from 'node:util'

// Exercise the default cache of the disposable checkout.
delete process.env.DX_CACHE_DIR
const root = fileURLToPath(new URL('../', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx search cache '))
const dx = join(work, 'dx')
const compiler = process.env.DX_COMPILER
const cache = join(work, '_build', compiler ? 'dx-modules-v1' : 'dx-search')
const args = ['search', 'needle', 'tree']
const options = {cwd: work, encoding: 'utf8'}
const expected = 'tree/file:1:needle\n'
const run = () => execFileSync(dx, args, options)

async function checkModules(warm) {
  const entry = join(work, 'sample.dx')
  const source = `(module/exports explicit)
(fn a [] i32/T 1)
(fn b [] i32/T 2)
(fn main [] unit/T ())
(export "first" a)
`
  writeFileSync(entry, source, {flag: 'wx'})
  const {toolModule} = await import(pathToFileURL(join(work, 'tools/standalone.mjs')))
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

  const select = ['select', '(form fn a)', 'sample.dx']
  assert.equal(execFileSync(dx, select, options), 'sample.dx:2:1: (fn a [] i32/T 1)\n')
  writeFileSync(entry, '(fn a [] i32/T 42)\n')
  assert.equal(execFileSync(dx, select, warm), 'sample.dx:1:1: (fn a [] i32/T 42)\n')
  writeFileSync(entry, '(fn a [] i32/T 42\n')
  assert.equal(execFileSync(dx, ['fix', 'sample.dx'], warm), '(fn a [] i32/T 42)\n')
  for (const file of ['compiler/span.dx', 'std/reader.dx', 'std/selector.dx']) {
    const input = join(work, file)
    const original = readFileSync(input)
    writeFileSync(input, Buffer.concat([original, Buffer.from('\n; changed\n')]))
    const result = spawnSync(dx, select, warm)
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /compiler invoked/)
    writeFileSync(input, original)
  }
}

function edit(file, before, after, check) {
  const path = join(work, file)
  const original = readFileSync(path, 'utf8')
  assert.ok(original.includes(before))
  writeFileSync(path, original.replace(before, after))
  check()
  writeFileSync(path, original)
  assert.equal(run(), expected)
}
try {
  const inputs = compiler ? ['dx', 'std', 'tools', 'compiler'] : ['dx', 'moon.mod', 'src', 'std', 'tools', 'tests']
  for (const name of inputs) {
    cpSync(join(root, name), join(work, name), {recursive: true})
  }
  if (!compiler && existsSync(join(root, '.mooncakes'))) cpSync(join(root, '.mooncakes'), join(work, '.mooncakes'), {recursive: true})
  mkdirSync(join(work, 'tree'))
  for (const name of ['file', '.hidden', '_build']) writeFileSync(join(work, 'tree', name), 'needle')
  assert.equal(run(), expected)
  edit('tools/search.dx', 'start start 1 0', 'start start 2 0', () => {
    assert.equal(run(), 'tree/file:2:needle\n')
  })
  edit('tools/repository.dx', '"_build"', '"_other"', () => {
    assert.equal(run(), 'tree/_build:1:needle\n' + expected)
  })
  edit('std/text.dx', '(matches-units source 0 prefix 0)', 'false', () => {
    assert.equal(run(), 'tree/.hidden:1:needle\n' + expected)
  })
  if (compiler) {
    const bin = join(work, 'bin')
    mkdirSync(bin)
    writeFileSync(join(bin, 'wasmtime'), '#!/bin/sh\necho "compiler invoked" >&2\nexit 1\n', {flag: 'wx', mode: 0o755})
    const warm = {...options, env: {...process.env, PATH: bin + ':' + process.env.PATH}}
    edit('tree/file', 'needle', 'another needle', () => {
      assert.equal(execFileSync(dx, args, warm), 'tree/file:1:another needle\n')
    })
    const other = join(work, 'other.wasm')
    writeFileSync(other, 'different compiler', {flag: 'wx'})
    const result = spawnSync(dx, args, {...warm, env: {...warm.env, DX_COMPILER: other}})
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /compiler invoked/)
    await checkModules(warm)
  } else {
    edit('src/cmd/check_session/check.mbt', '    source,\n    "<input>"', '    source + fail("compiler changed"),\n    "<input>"', () => {
      const result = spawnSync(dx, args, options)
      assert.equal(result.status, 2, result.stderr)
      assert.match(result.stderr, /compiler changed/)
    })
    edit('src/cmd/check_session/check.mbt', 'pub fn compile(', 'pub fn compile(???', () => {
      const result = spawnSync(dx, args, options)
      assert.ok(result.status > 0)
      assert.equal(result.stdout, '')
      assert.match(result.stderr, /check.mbt/)
    })
  }
  rmSync(join(work, '_build'), {recursive: true})
  const launches = await Promise.all(Array.from({length: 3}, () => promisify(execFile)(dx, args, options)))
  for (const {stdout} of launches) assert.equal(stdout, expected)
  const files = readdirSync(cache)
  assert.equal(files.length, 1)
  writeFileSync(join(cache, files[0]), 'broken')
  assert.equal(run(), expected)
} finally {
  rmSync(work, {recursive: true, force: true})
}
