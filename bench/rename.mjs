import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createCompiler} from '../tools/in-memory.mjs'
import {moduleSnapshot} from '../tools/check-source.mjs'

const library = moduleSnapshot('std')
const adapters = process.argv.slice(2).map(path => ({
  path, compiler: createCompiler(new WebAssembly.Module(readFileSync(path)), library),
}))
if (!adapters.length) throw new Error('Usage: node bench/rename.mjs ADAPTER.wasm [OTHER.wasm ...]')

for (const [entry, name, fragments] of [
  ['tools/find-files.dx', 'files', ['(let files ', 'first files))', 'iter/filter files ']],
  ['compiler/position.dx', 'written', ['(written (get (get input document)', 'array/filter written ']],
]) {
  const files = moduleSnapshot(entry.split('/')[0])
  const source = files[entry]
  const offsets = fragments.map(fragment => {
    const start = source.indexOf(fragment)
    assert.ok(start >= 0 && start === source.lastIndexOf(fragment), fragment)
    return start + fragment.indexOf(name)
  })
  const runs = adapters.map(({path, compiler}) => ({path, snapshot: compiler.snapshot(files), ms: []}))
  for (let i = 0; i <= 6; i++) {
    const replacement = 'renamed-' + i
    const expected = offsets.reduceRight((code, at) =>
      code.slice(0, at) + replacement + code.slice(at + name.length), source)
    for (const run of runs) {
      const start = performance.now()
      const result = run.snapshot.renameAtOffset(entry, offsets[0], replacement)
      run.ms.push(performance.now() - start)
      assert.equal(result.ok, true, result.diagnostic)
      assert.equal(result.source, expected)
    }
    runs.reverse()
  }
  for (const {path, ms} of runs) {
    const warm = ms.slice(1).sort((a, b) => a - b)
    console.log(JSON.stringify({entry, path, first: ms[0], median: (warm[2] + warm[3]) / 2, ms}))
  }
}
