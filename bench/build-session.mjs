// Compare complete builds after a dependency edit.
// Each pair sees the same sources.
import assert from 'node:assert/strict'
import {command} from './compiler.mjs'
import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'

const rounds = Number(process.argv[2] ?? 7)
assert.ok(Number.isSafeInteger(rounds) && rounds > 0 && rounds % 2 === 1)
const root = fileURLToPath(new URL('../', import.meta.url))
const dx = join(root, 'dx')
const compiler = command()
const baseline = process.env.DX_BASELINE
const work = mkdtempSync(join(tmpdir(), 'dx-build-edits-'))
process.env.DX_CACHE_DIR = join(work, 'cache')
const entry = join(work, 'main.dx')
const leaf = join(work, 'leaf.dx')
const single = join(work, 'single.wasm')
function resident(name, path, flags) {
  const output = join(work, name + '.wasm')
  const proc = spawn(dx, ['build', '--compiler', path, ...flags, '--stdio', entry, '-o', output],
    {stdio: ['pipe', 'pipe', 'inherit']})
  const closed = once(proc, 'close')
  const replies = createInterface({input: proc.stdout})[Symbol.asyncIterator]()
  return {
    output,
    async build() {
      proc.stdin.write('build\n')
      const {value, done} = await replies.next()
      assert.equal(done, false, 'build session exited before responding')
      assert.deepEqual(JSON.parse(value), {ok: true})
    },
    async close() {
      proc.stdin.end()
      assert.deepEqual(await closed, [0, null])
    },
  }
}

async function measure(plain) {
  const flags = plain ? ['--module'] : []
  const workers = {session: resident('session', compiler, flags)}
  if (baseline) workers.baseline = resident('baseline', baseline, flags)
  const order = ['single', ...Object.keys(workers)]
  try {
    for (const kind of ['arithmetic', 'cli']) {
      const times = Object.fromEntries(order.map(key => [key, []]))
      for (let i = 0; i <= rounds; i++) {
        writeFileSync(leaf, kind === 'arithmetic'
          ? '(fn go [] unit/T (let _ (i32// 7 ' + (i + 1) + ') ()))'
          : '(import std/cli) (fn go [] unit/T (cli/println "hello ' + i + '"))')
        for (const key of i % 2 ? order : order.toReversed()) {
          const start = performance.now()
          if (key === 'single') execFileSync(dx, ['build', '--compiler', compiler, ...flags, entry, '-o', single])
          else await workers[key].build()
          if (i) times[key].push(performance.now() - start)
        }
        const expected = readFileSync(single)
        for (const worker of Object.values(workers)) assert.deepEqual(readFileSync(worker.output), expected)
      }
      const median = samples => samples.toSorted((a, b) => a - b)[Math.floor(rounds / 2)]
      console.log(JSON.stringify({compiler, mode: plain ? 'module' : 'command',
        kind, rounds, singleMs: median(times.single), sessionMs: median(times.session),
        baselineMs: baseline && median(times.baseline), times}))
    }
  } finally {
    await Promise.all(Object.values(workers).map(worker => worker.close()))
  }
}

try {
  writeFileSync(entry, '(import leaf) (fn main [] unit/T (leaf/go))', {flag: 'wx'})
  await measure(false)
  await measure(true)
} finally {
  rmSync(work, {recursive: true, force: true})
}
