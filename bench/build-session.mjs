// Compare complete builds after a dependency edit.
// Each pair sees the same sources.
import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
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
const work = mkdtempSync(join(tmpdir(), 'dx-build-edits-'))
process.env.DX_CACHE_DIR = join(work, 'cache')
const entry = join(work, 'main.dx')
const leaf = join(work, 'leaf.dx')
const record = join(process.env.DX_CACHE_DIR, 'dx-commands-v1', createHash('sha256').update(entry).digest('hex') + '.build.json')
const session = join(work, 'session.wasm')
const single = join(work, 'single.wasm')
const proc = spawn(dx, ['build', '--stdio', entry, '-o', session], {stdio: ['pipe', 'pipe', 'inherit']})
const closed = once(proc, 'close')
const replies = createInterface({input: proc.stdout})[Symbol.asyncIterator]()
const paths = {
  single() { execFileSync(dx, ['build', entry, '-o', single]) },
  async session() {
    proc.stdin.write('build\n')
    assert.deepEqual(JSON.parse((await replies.next()).value), {ok: true})
  },
}
try {
  writeFileSync(entry, '(import leaf) (fn main [] unit/T (leaf/go))', {flag: 'wx'})
  for (const kind of ['wasm', 'fallback']) {
    const times = {single: [], session: []}
    for (let i = 0; i <= rounds; i++) {
      writeFileSync(leaf, kind === 'wasm'
        ? '(fn go [] unit/T (let _ (i32// 7 ' + (i + 1) + ') ()))'
        : '(import std/cli) (fn go [] unit/T (cli/println "hello ' + i + '"))')
      const order = Object.keys(paths)
      for (const key of i % 2 ? order : order.reverse()) {
        const start = performance.now()
        await paths[key]()
        if (i) times[key].push(performance.now() - start)
      }
      assert.equal(JSON.parse(readFileSync(record)).kind, kind)
      assert.deepEqual(readFileSync(session), readFileSync(single))
    }
    const median = samples => samples.toSorted((a, b) => a - b)[Math.floor(rounds / 2)]
    console.log(JSON.stringify({kind, rounds, singleMs: median(times.single), sessionMs: median(times.session), times}))
  }
} finally {
  proc.stdin.end()
  const [status] = await closed
  rmSync(work, {recursive: true, force: true})
  assert.equal(status, 0)
}
