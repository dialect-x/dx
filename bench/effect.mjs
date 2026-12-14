import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'

const dx = fileURLToPath(new URL('../dx', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx-effects-'))
const entry = join(work, 'cycle.dx')
const size = 500
const modes = ['none', 'one', 'all']

// Change a literal on every request to force a fresh check of the same graph.
function program(mode, value, host) {
  const lines = ['(import/fn read "host" "read" [] i32/T)']
  for (let i = 0; i < size; i++) {
    const bound = mode === 'all' || (mode === 'one' && i === 0) ? ' :effects []' : ''
    const next = i + 1 === size ? (host ? '(read)' : '(f0)') : '(f' + (i + 1) + ')'
    const body = i === 0 ? '(+ ' + value + ' ' + next + ')' : next
    lines.push('(fn f' + i + ' [] i32/T' + bound + ' ' + body + ')')
  }
  return lines.join('\n')
}

writeFileSync(entry, program('one', 0, false), {flag: 'wx'})
const proc = spawn(dx, ['check', '--stdio', entry], {stdio: ['pipe', 'pipe', 'inherit']})
const closed = once(proc, 'close')
const replies = createInterface({input: proc.stdout})[Symbol.asyncIterator]()
async function check(mode, value, host = false) {
  writeFileSync(entry, program(mode, value, host))
  const start = performance.now()
  proc.stdin.write('check\n')
  const {value: line, done} = await replies.next()
  const elapsed = performance.now() - start
  assert.equal(done, false)
  const reply = JSON.parse(line)
  if (host && mode !== 'none') {
    assert.equal(reply.ok, false)
    assert.match(reply.diagnostic, /cannot verify :effects \[\]: f0 -> f1 .* -> read -> host\.read$/)
  } else {
    assert.deepEqual(reply, {ok: true})
  }
  return elapsed
}

try {
  const samples = {none: [], one: [], all: []}
  for (const mode of modes) {
    await check(mode, 1, true)
    await check(mode, 2)
  }
  for (let round = 0; round < 9; round++) {
    for (const mode of modes) samples[mode].push(await check(mode, round + 3))
    modes.push(modes.shift())
  }
  const median = Object.fromEntries(modes.map(mode =>
    [mode, samples[mode].toSorted((a, b) => a - b)[4]]))
  proc.stdin.end()
  assert.deepEqual(await closed, [0, null])
  function build(bound, name) {
    const output = join(work, name)
    writeFileSync(entry, [
      '(import std/cli)',
      '(import std/text)',
      '(fn edit [(s text/T)] text/T ' + bound + ' (text/replace s "a" "b"))',
      '(fn main [] unit/T (cli/print (edit "abc")))',
    ].join('\n'))
    execFileSync(dx, ['build', entry, '-o', output])
    return readFileSync(output)
  }
  const plain = build('', 'plain.wasm')
  assert.deepEqual(build(':effects []', 'bound.wasm'), plain)
  console.log(JSON.stringify({functions: size, command_bytes: plain.length, median_ms: median, samples_ms: samples}, null, 2))
} finally {
  proc.kill()
  rmSync(work, {recursive: true, force: true})
}
