// Run with Node from any directory.
// Write the JSON report only after verification.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {cpus, release, tmpdir} from 'node:os'
import {join} from 'node:path'
import {performance} from 'node:perf_hooks'
import {fileURLToPath} from 'node:url'
import {command} from './compiler.mjs'
import {moduleCompiler} from '../tests/fixture.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const warmups = 10, iterations = 9, keyCount = 4096
const graphSize = 256
const small = '(fn main [] i32/T (twice 21)) (fn/private twice [(n i32/T)] i32/T (+ n n))'
const collection = readFileSync(new URL('map.dx', import.meta.url), 'utf8')
const graph = new Map([['part/0', '(fn step0 [] i32/T 1)']])
for (let i = 1; i < graphSize; i++) {
  graph.set(`part/${i}`, `(import part/${i - 1}) (import part/0) (fn step${i} [] i32/T (+ 1 (${i - 1}/step${i - 1})))`)
}
const graphRoot = `(import part/${graphSize - 1}) (fn main [] i32/T (${graphSize - 1}/step${graphSize - 1}))`
const samples = new Map()
const binaries = {}
const sha256 = data => createHash('sha256').update(data).digest('hex')
const run = (cmd, args) => execFileSync(cmd, args, {cwd: root, maxBuffer: 64 * 1024 * 1024})
const instance = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports

function timed(name, record, fn) {
  const start = performance.now()
  const result = fn()
  const elapsed = performance.now() - start
  if (record) {
    if (!samples.has(name)) samples.set(name, [])
    samples.get(name).push(elapsed)
  }
  return result
}

function rounds(fn) {
  for (let i = -warmups; i < iterations; i++) fn(i >= 0)
}

function fingerprint(bytes) {
  return {bytes: bytes.length, sha256: sha256(bytes)}
}

function checkMap(api, n) {
  const keys = api.keys(n), map = api.empty()
  api.put(map, keys, 0, 0)
  assert.equal(api.size(map), n)
  assert.equal(api.sum(map, keys, 0, 0), n * (n - 1) / 2)
  assert.equal(api.remove(map, keys, 0, 0), n)
  assert.equal(api.size(map), 0)
}

const dir = mkdtempSync(join(tmpdir(), 'dx-bench-'))
try {
  const compiler = command()
  const compile = moduleCompiler(dir, compiler)
  let mapApi
  for (const [name, source, modules] of [
    ['small', small], ['collection', collection], ['import_graph', graphRoot, graph],
  ]) {
    rounds(record => {
      const bytes = timed('compile_' + name, record, () => compile(source, modules))
      const api = instance(bytes)
      if (name === 'small') assert.equal(api.main(), 42)
      else if (name === 'import_graph') assert.equal(api.main(), graphSize)
      else { checkMap(api, 17); mapApi = api }
      const output = fingerprint(bytes)
      if (binaries[name]) assert.deepEqual(output, binaries[name])
      binaries[name] = output
    })
  }

  const keys = mapApi.keys(keyCount)
  const initialSum = keyCount * (keyCount - 1) / 2
  rounds(record => {
    const map = mapApi.empty()
    timed('map_insert', record, () => mapApi.put(map, keys, 0, 0))
    assert.equal(mapApi.size(map), keyCount)
    assert.equal(mapApi.sum(map, keys, 0, 0), initialSum)
    timed('map_replace', record, () => mapApi.put(map, keys, 0, 1))
    assert.equal(mapApi.size(map), keyCount)
    const sum = timed('map_lookup', record, () => mapApi.sum(map, keys, 0, 0))
    assert.equal(sum, initialSum + keyCount)
    const removed = timed('map_remove', record, () => mapApi.remove(map, keys, 0, 0))
    assert.equal(removed, keyCount)
    assert.equal(mapApi.size(map), 0)
  })
  const timings = {}
  for (const [name, ms] of samples) {
    const sorted = ms.toSorted((a, b) => a - b)
    timings[name] = {median_ms: sorted[Math.floor(iterations / 2)], samples_ms: ms}
  }
  const version = (cmd, flag) => run(cmd, [flag]).toString().trim()
  console.log(JSON.stringify({
    platform: {os: process.platform, release: release(), arch: process.arch, cpu: cpus()[0].model},
    tools: {node: process.version, v8: process.versions.v8, wasmtime: version('wasmtime', '--version')},
    compiler: fingerprint(readFileSync(compiler)),
    warmups, iterations, keys: keyCount, graph_modules: graphSize,
    harness_sha256: sha256(readFileSync(fileURLToPath(import.meta.url))),
    map_source_sha256: sha256(collection), binaries, timings,
  }, null, 2))
} finally {
  rmSync(dir, {recursive: true, force: true})
}
