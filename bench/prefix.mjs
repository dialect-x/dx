import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'dx-prefix-'))
const wasm = join(dir, 'prefix.wasm')
const median = xs => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)]

try {
  execFileSync('./dx', ['build', 'bench/prefix.dx', '-o', wasm])
  const api = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(wasm))).exports
  const results = []
  for (const count of [4, 16, 64, 512, 4096]) {
    const length = 4096
    const keys = api.routes(count)
    const requests = api.queries(count, length)
    let expected = 0
    for (let i = 0; i < length / 4; i++) {
      expected += 2 * ('service/' + (i * 73 % count) + '/').length + 'service/'.length
    }
    const samples = {build: [], linear: [], indexed: []}
    for (let i = -4; i < 9; i++) {
      const start = performance.now()
      const tree = api.build(keys)
      if (i >= 0) samples.build.push(performance.now() - start)
      for (const name of i % 2 ? ['linear', 'indexed'] : ['indexed', 'linear']) {
        const input = name === 'linear' ? keys : tree
        const begin = performance.now()
        const sum = api[name](input, requests)
        const ms = performance.now() - begin
        assert.equal(sum, expected)
        if (i >= 0) samples[name].push(ms)
      }
    }
    results.push({
      routes: count + 1,
      queries: length,
      buildMs: median(samples.build).toFixed(3),
      linearMs: median(samples.linear).toFixed(3),
      indexedMs: median(samples.indexed).toFixed(3),
    })
  }
  console.table(results)
} finally {
  rmSync(dir, {recursive: true, force: true})
}
