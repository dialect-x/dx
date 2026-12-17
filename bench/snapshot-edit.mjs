import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {moduleSnapshot} from '../tools/check-source.mjs'
import {createCompiler} from '../tools/in-memory.mjs'

const adapters = process.argv.slice(2)
if (!adapters.length) throw new Error('Usage: node bench/snapshot-edit.mjs ADAPTER.wasm ...')
const library = moduleSnapshot('std')
const entry = 'app/json-total.dx'
const code = readFileSync(entry, 'utf8')
const token = '(get batch payments) (i64/literal "0"'
const start = code.indexOf(token)
assert.ok(start >= 0 && start === code.lastIndexOf(token))
const lines = code.slice(0, start + token.indexOf('0')).split('\n')
const point = delta => ({line: lines.length - 1, character: lines.at(-1).length + delta})
const range = {start: point(0), end: point(1)}
const cases = adapters.map(adapter => {
  const compiler = createCompiler(new WebAssembly.Module(readFileSync(adapter)), library)
  const project = compiler.snapshot({[entry]: code})
  assert.deepEqual(project.check(entry), {ok: true})
  return {adapter, project, samples: [], cpu: []}
})

// Keep the import graph stable while changing the initial accumulator on every check.
for (let i = 0; i < 13; i++) {
  const changes = [{range, text: String(i % 9 + 1)}]
  for (const item of cases) {
    const startCpu = process.threadCpuUsage?.()
    const begin = performance.now()
    item.project = item.project.withChanges(entry, changes)
    const result = item.project.check(entry)
    const ms = performance.now() - begin
    const cpu = startCpu && process.threadCpuUsage(startCpu)
    assert.deepEqual(result, {ok: true})
    if (i >= 4) {
      item.samples.push(ms)
      if (cpu) item.cpu.push((cpu.user + cpu.system) / 1000)
    }
  }
  cases.reverse()
}
console.log(JSON.stringify(cases.reverse().map(({adapter, samples, cpu}) => ({
  adapter, median_ms: samples.toSorted((a, b) => a - b)[4], samples_ms: samples,
  median_thread_cpu_ms: cpu.toSorted((a, b) => a - b)[4],
}))))
