import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'

const median = values => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]
const payments = Array.from({length: 512}, (_, i) => ({
  paid: i % 3 !== 0, cents: i + 1, city: i % 2 ? 'Zürich' : '東京🙂'
}))
const input = Buffer.from(JSON.stringify({payments}))
const expected = minimum => payments.reduce((sum, p) =>
  p.paid && p.city === 'Zürich' && p.cents >= minimum ? sum + p.cents : sum, 0)

// Each sample uses a fresh engine to avoid reusing a compiled module.
// Source generation, file reads and host writes are outside the timers.
function sample(path, minimum) {
  const bytes = readFileSync(path)
  const start = performance.now()
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const startup = performance.now() - start
  const page = new Uint8Array(api.memory.buffer)
  page.set(input)
  const answer = expected(minimum)
  const times = []
  for (let i = 0; i < 20; i++) {
    const begin = performance.now()
    const result = api.total(input.length)
    const elapsed = performance.now() - begin
    assert.equal(result, answer)
    times.push(elapsed)
  }
  assert.equal(api.total(input.length - 1), -3)
  const wrongType = Buffer.from('{"payments":[{"paid":42}]}')
  page.set(wrongType)
  assert.equal(api.total(wrongType.length), -4)
  page[0] = 255
  assert.equal(api.total(1), -2)
  assert.equal(api.total(page.length + 1), -1)
  return {startup, firstCall: times[0], warm: median(times.slice(9))}
}

async function measure(dir) {
  const entry = join(dir, 'payment.dx')
  const rule = join(dir, 'payment-rule.dx')
  const output = join(dir, 'payment.wasm')
  const fresh = join(dir, 'fresh.wasm')
  copyFileSync('bench/payment.dx', entry)
  const source = readFileSync('bench/payment-rule.dx', 'utf8')
  const timings = {freshBuild: [], residentBuild: [], startup: [], firstCall: [], warm: []}
  const start = performance.now()
  const child = spawn('./dx', ['build', '--module', '--stdio', entry, '-o', output],
    {stdio: ['pipe', 'pipe', 'inherit']})
  const closed = once(child, 'close')
  const lines = createInterface({input: child.stdout})[Symbol.asyncIterator]()
  let firstBuild
  try {
    for (let i = 0; i < 9; i++) {
      const minimum = 100 + i * 20
      writeFileSync(rule, source.replace('100)', minimum + ')'))
      for (const name of i % 2 ? ['freshBuild', 'residentBuild'] : ['residentBuild', 'freshBuild']) {
        const begin = performance.now()
        if (name === 'residentBuild') {
          child.stdin.write('build\n')
          assert.deepEqual(JSON.parse((await lines.next()).value), {ok: true})
          if (!i) firstBuild = performance.now() - start
        } else {
          execFileSync('./dx', ['build', '--module', entry, '-o', fresh])
        }
        if (i >= 2) timings[name].push(performance.now() - begin)
      }
      assert.deepEqual(readFileSync(output), readFileSync(fresh))
      const result = JSON.parse(execFileSync(process.execPath, [process.argv[1], output, String(minimum)]))
      if (i >= 2) for (const [name, value] of Object.entries(result)) timings[name].push(value)
    }
    console.log({inputBytes: input.length, wasmBytes: readFileSync(output).length, firstBuildMs: firstBuild})
    console.table(Object.fromEntries(Object.entries(timings).map(([name, values]) =>
      [name, {medianMs: median(values).toFixed(3)}])))
  } finally {
    child.stdin.end()
    assert.deepEqual(await closed, [0, null])
  }
}

if (process.argv.length === 4) {
  console.log(JSON.stringify(sample(process.argv[2], Number(process.argv[3]))))
} else {
  const dir = mkdtempSync(join(tmpdir(), 'dx-payment-'))
  try {
    await measure(dir)
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
}
