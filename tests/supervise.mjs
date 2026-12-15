import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {supervise} from '../app/supervise.mjs'

function build() {
  const work = mkdtempSync(join(tmpdir(), 'dx-supervise-'))
  try {
    const path = join(work, 'batch.wasm')
    execFileSync('./dx', ['build', '--module', 'app/supervise.dx', '-o', path])
    return readFileSync(path)
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}

const module = new WebAssembly.Module(process.argv[2] ? readFileSync(process.argv[2]) : build())
assert.deepEqual(WebAssembly.Module.imports(module), [])
const api = new WebAssembly.Instance(module).exports

function manual() {
  const timers = []
  return {
    time: 0n,
    timers,
    now() { return this.time },
    schedule(delay, wake) {
      const timer = {delay, wake, cleared: false}
      timers.push(timer)
      return timer
    },
    clear(timer) { timer.cleared = true },
  }
}

function worker() {
  const pending = Promise.withResolvers()
  return {
    ...pending,
    stops: 0,
    job(signal) {
      signal.addEventListener('abort', () => this.stops++)
      return pending.promise
    },
  }
}

// Deliver a cancelled timer callback even after the batch has already succeeded.
{
  const clock = manual()
  const first = worker()
  const run = supervise(api, [signal => first.job(signal), () => 2], 5, clock)
  first.resolve(1)
  assert.deepEqual(await run, [1, 2])
  assert.equal(clock.timers.length, 1)
  assert.ok(clock.timers[0].cleared)
  clock.time = 6000000n
  clock.timers[0].wake()
  assert.equal(first.stops, 0)
  assert.equal(clock.timers.length, 1)
}

// An early wakeup rearms for the final nanosecond and the old callback becomes inert.
{
  const clock = manual()
  const a = worker()
  const b = worker()
  const run = supervise(api, [signal => a.job(signal), signal => b.job(signal)], 5, clock)
  let settled = false
  const checked = assert.rejects(run, {name: 'TimeoutError'}).then(() => { settled = true })
  a.resolve()
  await Promise.resolve()
  clock.time = 4999999n
  clock.timers[0].wake()
  assert.deepEqual(clock.timers.map(t => t.delay), [5, 1])
  clock.time++
  clock.timers[0].wake()
  assert.equal(b.stops, 0)
  clock.timers[1].wake()
  clock.timers[1].wake()
  assert.equal(a.stops, 0)
  assert.equal(b.stops, 1)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(settled, false)
  b.reject(new Error('cleanup'))
  await checked
  assert.equal(clock.timers.length, 2)
}

// Elapsed time wins at the boundary even when the host timer has not fired yet.
for (const ns of [1000000n, 1000001n]) {
  const clock = manual()
  const run = supervise(api, [() => { clock.time = ns }], 1, clock)
  await assert.rejects(run, {name: 'TimeoutError'})
  assert.ok(clock.timers[0].cleared)
}

// A long synchronous launch must not start more work after the deadline.
{
  const clock = manual()
  let started = false
  const run = supervise(api, [() => { clock.time = 2000000n }, () => { started = true }], 1, clock)
  await assert.rejects(run, {name: 'TimeoutError'})
  assert.equal(started, false)
}

// A synchronous launch error stops a sibling and prevents later jobs from starting.
{
  const clock = manual()
  const a = worker()
  const error = new Error('launch')
  let started = false
  const run = supervise(api, [signal => a.job(signal), () => { throw error }, () => { started = true }], 5, clock)
  assert.equal(a.stops, 1)
  assert.equal(started, false)
  assert.ok(clock.timers[0].cleared)
  clock.time = 10000000n
  clock.timers[0].wake()
  a.reject(new Error('cleanup'))
  await assert.rejects(run, e => e === error)
}

// Real timers must wake an otherwise idle host and wait for asynchronous cleanup.
{
  let cleaned = false
  const idle = signal => new Promise(resolve => {
    signal.addEventListener('abort', () => setImmediate(() => {
      cleaned = true
      resolve()
    }), {once: true})
  })
  await assert.rejects(supervise(api, [idle], 20), {name: 'TimeoutError'})
  assert.ok(cleaned)
}
