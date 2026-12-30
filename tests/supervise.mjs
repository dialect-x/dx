import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {getEventListeners} from 'node:events'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {supervise} from '../support/app/supervise.mjs'

function build() {
  const work = mkdtempSync(join(tmpdir(), 'dx-supervise-'))
  try {
    const path = join(work, 'batch.wasm')
    execFileSync('./dx', ['build', '--module', 'support/app/supervise.dx', '-o', path])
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

// A successful batch removes its caller listener and ignores a late timer callback.
{
  const clock = manual()
  const first = worker()
  const {signal: caller} = new AbortController()
  const run = supervise(api, [signal => first.job(signal), () => 2], 5, {clock, signal: caller})
  first.resolve(1)
  assert.deepEqual(await run, [1, 2])
  assert.deepEqual(getEventListeners(caller, 'abort'), [])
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
  const run = supervise(api, [signal => a.job(signal), signal => b.job(signal)], 5, {clock})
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
  const run = supervise(api, [() => { clock.time = ns }], 1, {clock})
  await assert.rejects(run, {name: 'TimeoutError'})
  assert.ok(clock.timers[0].cleared)
}

// A stop while arming the batch timer must clear the returned timer without starting a job.
for (const timeout of [false, true]) {
  const clock = manual()
  const controller = new AbortController()
  const schedule = clock.schedule.bind(clock)
  const cleared = []
  clock.clear = timer => cleared.push(timer)
  clock.schedule = (delay, wake) => {
    const timer = schedule(delay, wake)
    if (timeout) clock.time = 1000000n
    else controller.abort()
    return timer
  }
  let started = false
  const run = supervise(api, [() => { started = true }], 1, {clock, signal: controller.signal})
  await assert.rejects(run, {name: timeout ? 'TimeoutError' : 'AbortError'})
  assert.equal(started, false)
  assert.equal(clock.timers.length, 1)
  assert.equal(cleared.length, 1)
  assert.equal(cleared[0], clock.timers[0])
}

// A deadline crossed in the first job stops it on the next claim.
{
  const clock = manual()
  let started = false
  let stops = 0
  const slow = signal => {
    signal.addEventListener('abort', () => stops++)
    clock.time = 2000000n
  }
  const run = supervise(api, [slow, () => { started = true }], 1, {clock})
  await assert.rejects(run, {name: 'TimeoutError'})
  assert.equal(started, false)
  assert.equal(stops, 1)
}

// A synchronous launch error stops a sibling and prevents later jobs from starting.
{
  const clock = manual()
  const a = worker()
  const error = new Error('launch')
  let started = false
  const run = supervise(api, [signal => a.job(signal), () => { throw error }, () => { started = true }], 5, {clock})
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

// Replaying a completion cannot release a slot now occupied by another job.
{
  const session = api.create(3, 1, 10)
  function claim(expected, elapsed) {
    const [index, job, stops] = api.claim(session, elapsed)
    assert.equal(index, expected)
    assert.equal(job === null, expected === -1)
    assert.equal(api.count(stops), 0)
    return job
  }
  const first = claim(0, 0n)
  claim(-1, 0n)
  api.finish(session, first, false, 0n)
  const second = claim(1, 0n)
  assert.notEqual(api.handle(first), api.handle(second))
  assert.equal(api.count(api.finish(session, first, true, 1n)), 0)
  claim(-1, 1n)
  api.finish(session, second, false, 2n)
  const last = claim(2, 2n)
  api.finish(session, last, false, 3n)
  assert.equal(api.status(session), 0)
  claim(-1, 3n)
}

// Resolve the newest live job first and keep measuring the number actually running.
for (const limit of [1, 2, 7, 100, 0x7fffffff]) {
  const clock = manual()
  const live = new Map()
  const started = []
  let peak = 0
  const jobs = Array.from({length: 31}, (_, i) => async () => {
    const gate = Promise.withResolvers()
    live.set(i, gate)
    started.push(i)
    peak = Math.max(peak, live.size)
    await gate.promise
    live.delete(i)
    return i
  })
  const run = supervise(api, jobs, 30, {clock, limit})
  for (let i = 0; i < jobs.length; i++) {
    assert.equal(live.size, Math.min(limit, jobs.length - i))
    live.get(Math.max(...live.keys())).resolve()
    await new Promise(resolve => setImmediate(resolve))
  }
  const order = jobs.map((_, i) => i)
  assert.deepEqual(await run, order)
  assert.deepEqual(started, order)
  assert.equal(peak, Math.min(limit, jobs.length))
  assert.equal(clock.timers.length, 1)
  assert.ok(clock.timers[0].cleared)
}

// A reused slot can fail or time out while another worker is still cleaning up.
for (const timeout of [false, true]) {
  const clock = manual()
  const jobs = Array.from({length: 5}, worker)
  const started = []
  const run = supervise(api, jobs.map((job, i) => signal => {
    started.push(i)
    return job.job(signal)
  }), 5, {clock, limit: 2})
  assert.deepEqual(started, [0, 1])
  clock.time = 4000000n
  jobs[1].resolve()
  await Promise.resolve()
  assert.deepEqual(started, [0, 1, 2])
  const error = new Error('third input')
  if (timeout) {
    clock.time = 5000000n
    clock.timers[0].wake()
  }
  jobs[2].reject(error)
  await Promise.resolve()
  assert.deepEqual(jobs.map(job => job.stops), [1, 0, Number(timeout), 0, 0])
  assert.deepEqual(started, [0, 1, 2])
  jobs[0].reject(new Error('cleanup'))
  await assert.rejects(run, timeout ? {name: 'TimeoutError'} : e => e === error)
  assert.deepEqual(started, [0, 1, 2])
}

for (const limit of [0, -1, 0.5, 0x80000000, NaN, null]) {
  await assert.rejects(supervise(api, [() => 1], 1, {limit}), RangeError)
}

// Caller cancellation stops live jobs once and preserves the first stop cause through cleanup.
for (const cause of ['cancel', 'timeout', 'failure']) {
  const clock = manual()
  const controller = new AbortController()
  // Another consumer of a shared signal can stop ordinary event propagation.
  controller.signal.addEventListener('abort', event => event.stopImmediatePropagation())
  const reason = new Error('caller stopped')
  const failure = new Error('worker failed')
  const a = worker()
  const b = worker()
  let launched = false
  const run = supervise(api, [signal => a.job(signal), signal => b.job(signal), () => { launched = true }],
    5, {clock, limit: 2, signal: controller.signal})
  if (cause === 'timeout') clock.time = 5000000n
  if (cause === 'failure') {
    a.reject(failure)
    await Promise.resolve()
  }
  controller.abort(reason)
  assert.equal(a.stops, Number(cause !== 'failure'))
  assert.equal(b.stops, 1)
  assert.ok(clock.timers[0].cleared)
  let settled = false
  const checked = assert.rejects(run, error => {
    if (cause === 'timeout') return error.name === 'TimeoutError'
    return error === (cause === 'failure' ? failure : reason)
  }).then(() => { settled = true })
  a.resolve()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(settled, false)
  b.reject(new Error('cleanup'))
  await checked
  assert.equal(launched, false)
}

{
  const clock = manual()
  const controller = new AbortController()
  controller.abort()
  let started = false
  await assert.rejects(supervise(api, [() => { started = true }], 1, {clock, signal: controller.signal}),
    {name: 'AbortError'})
  assert.equal(started, false)
  assert.equal(clock.timers.length, 0)
}

// Cancellation during setup prevents the first launch and still gives a tied deadline priority.
for (const elapsed of [0n, 1000000n]) {
  const clock = manual()
  const controller = new AbortController()
  const reason = new Error('cancelled during setup')
  clock.now = () => {
    if (controller.signal.aborted) return elapsed
    controller.abort(reason)
    return 0n
  }
  let started = false
  const run = supervise(api, [() => { started = true }], 1, {clock, signal: controller.signal})
  await assert.rejects(run, error => elapsed === 0n ? error === reason : error.name === 'TimeoutError')
  assert.equal(started, false)
  assert.equal(clock.timers.length, 0)
}

const retry = {attempts: 4, initialMs: 2, capMs: 3, retryable: error => error.message === 'busy'}

// Move the deadline to every clock read between startup and an immediate retry.
for (const rate of [undefined, {burst: 2, refill: 1, periodMs: 1}]) {
  async function trial(cutoff) {
    const clock = manual()
    const starts = []
    let reads = 0
    let lastLaunch
    clock.now = () => {
      if (++reads === cutoff) clock.time = 1000000n
      return clock.time
    }
    const job = () => {
      lastLaunch = reads
      starts.push(clock.time)
      if (starts.length === 1) throw new Error('busy')
    }
    const run = supervise(api, [job], 1, {clock, rate, retry: {...retry, initialMs: 0}})
    if (cutoff) await assert.rejects(run, {name: 'TimeoutError'})
    else {
      await run
      assert.equal(starts.length, 2)
    }
    assert.ok(starts.every(time => time === 0n))
    return lastLaunch
  }
  // The first read defines elapsed time zero.
  const last = await trial(0)
  for (let cutoff = 2; cutoff <= last; cutoff++) await trial(cutoff)
}

// Early wakeups count from the original failure and cannot advance the attempt counter.
{
  const clock = manual()
  const calls = []
  const read = () => {
    calls.push(clock.time)
    if (calls.length < 4) throw new Error('busy')
    return 42
  }
  const run = supervise(api, [read, () => 7], 10, {clock, limit: 1, retry})
  for (const [timer, delay, time] of [[1, 2, 1999999n], [2, 1, 2000000n], [3, 3, 5000000n], [4, 3, 8000000n]]) {
    assert.equal(clock.timers[timer].delay, delay)
    clock.time = time
    clock.timers[timer].wake()
    await new Promise(resolve => setImmediate(resolve))
  }
  assert.deepEqual(await run, [42, 7])
  assert.deepEqual(calls, [0n, 2000000n, 5000000n, 8000000n])
  assert.ok(clock.timers[0].cleared)
}

// A permanent failure or an unaffordable delay returns the original error immediately.
for (const [message, budget] of [['permanent', 10], ['busy', 2]]) {
  const clock = manual()
  const error = new Error(message)
  await assert.rejects(supervise(api, [() => { throw error }], budget, {clock, retry}), e => e === error)
  assert.equal(clock.timers.length, 1)
  assert.ok(clock.timers[0].cleared)
}

// Each job gets its own attempt budget even when reusing a single worker slot.
{
  const clock = manual()
  const counts = [0, 0]
  const errors = []
  const jobs = counts.map((_, i) => () => {
    if (++counts[i] === 4 && i === 0) return 'ok'
    const error = new Error('busy')
    errors.push(error)
    throw error
  })
  await assert.rejects(supervise(api, jobs, 10, {clock, limit: 1, retry: {...retry, initialMs: 0}}),
    e => e === errors.at(-1))
  assert.deepEqual(counts, [4, 4])
  assert.equal(clock.timers.length, 1)
}

// A stop during backoff clears the wait even if a late callback is already queued.
for (const cause of ['cancel', 'sibling', 'timeout']) {
  const clock = manual()
  const controller = new AbortController()
  const sibling = worker()
  const failure = new Error('permanent')
  let calls = 0
  const read = () => {
    calls++
    throw new Error('busy')
  }
  const run = supervise(api, [read, signal => sibling.job(signal), read], 5,
    {clock, retry, signal: controller.signal, limit: 2})
  const checked = assert.rejects(run, e => cause === 'sibling' ? e === failure :
    e.name === (cause === 'cancel' ? 'AbortError' : 'TimeoutError'))
  const wakeup = clock.timers[1]
  if (cause === 'cancel') controller.abort()
  if (cause === 'sibling') sibling.reject(failure)
  if (cause === 'timeout') {
    clock.time = 5000000n
    clock.timers[0].wake()
  }
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(wakeup.cleared)
  wakeup.wake()
  sibling.resolve()
  await checked
  assert.equal(calls, 1)
  assert.equal(clock.timers.length, 2)
}

// A late retry wakeup cannot beat the deadline even if the batch timer was delayed.
{
  const clock = manual()
  let calls = 0
  const run = supervise(api, [() => { calls++; throw new Error('busy') }], 5, {clock, retry})
  clock.time = 5000000n
  clock.timers[1].wake()
  await assert.rejects(run, {name: 'TimeoutError'})
  assert.equal(calls, 1)
}

for (const invalid of [{attempts: 0}, {capMs: 1}, {initialMs: -1}, {attempts: 0x80000000}, {retryable: null}]) {
  await assert.rejects(supervise(api, [() => 1], 5, {retry: {...retry, ...invalid}}),
    'retryable' in invalid ? TypeError : RangeError)
}

// Immediate retries yield to a queued cancellation even for a synchronous failure.
{
  const controller = new AbortController()
  let attempts = 0
  setImmediate(() => controller.abort())
  await assert.rejects(supervise(api, [() => { attempts++; throw new Error('busy') }], 10,
    {clock: manual(), signal: controller.signal, retry: {...retry, initialMs: 0}}), {name: 'AbortError'})
  assert.equal(attempts, 1)
}

// A real asynchronous classification and a real wait keep the original worker signal.
{
  let attempts = 0
  let current
  const read = async signal => {
    current = signal
    if (++attempts === 1) throw new Error('busy')
    return 'ready'
  }
  const retryable = async (error, index, signal) => {
    assert.equal(signal, current)
    assert.equal(index, 0)
    return error.message === 'busy'
  }
  assert.deepEqual(await supervise(api, [read], 5000, {retry: {...retry, retryable}}), ['ready'])
  assert.equal(attempts, 2)
}

// A synchronous permanent failure closes admission before any later launch.
{
  const error = new Error('permanent')
  let started = false
  await assert.rejects(supervise(api, [() => { throw error }, () => { started = true }], 50,
    {clock: manual(), retry}), e => e === error)
  assert.equal(started, false)
}

// A fresh job and a retry compete for one shared bucket in arrival order.
{
  const clock = manual()
  const launches = []
  const rate = {burst: 2, refill: 1, periodMs: 4}
  const jobs = [0, 1, 2, 3].map(index => () => {
    launches.push([index, clock.time])
    if (launches.length === 1) throw new Error('busy')
    return index
  })
  const run = supervise(api, jobs, 20, {clock, rate, limit: 3, retry: {...retry, initialMs: 1}})
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(launches, [[0, 0n], [1, 0n]])
  assert.deepEqual(clock.timers.map(t => t.delay), [20, 1, 4])
  for (const [i, time, delay] of [
    [1, 1000000n, 1], [2, 3999999n, 4], [3, 4000000n, 1], [4, 8000000n, 4], [5, 12000000n, 4],
  ]) {
    clock.time = time
    assert.equal(clock.timers[i].delay, delay)
    clock.timers[i].wake()
    await new Promise(resolve => setImmediate(resolve))
    if (time < 4000000n) assert.equal(launches.length, 2)
  }
  assert.deepEqual(await run, [0, 1, 2, 3])
  assert.deepEqual(launches, [[0, 0n], [1, 0n], [2, 4000000n], [3, 8000000n], [0, 12000000n]])
  assert.equal(clock.timers.length, 6)
  assert.ok(clock.timers[0].cleared)
}

// The deadline is sufficient when no new token can arrive in time.
for (const periodMs of [5, 6]) {
  const clock = manual()
  let starts = 0
  const run = supervise(api, Array(10).fill(() => ++starts), 5,
    {clock, rate: {burst: 1, refill: 1, periodMs}})
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(clock.timers.length, 1)
  clock.time = 5000000n
  clock.timers[0].wake()
  await assert.rejects(run, {name: 'TimeoutError'})
  assert.equal(starts, 1)
}

// Cancellation releases a whole queue of simultaneous waiters and disarms its one refill timer.
for (const cause of ['cancel', 'failure']) {
  const clock = manual()
  const controller = new AbortController()
  const active = worker()
  const error = new Error('failed')
  let starts = 0
  const jobs = Array(100).fill(signal => {
    starts++
    return active.job(signal)
  })
  const run = supervise(api, jobs, 50, {clock, signal: controller.signal, rate: {burst: 1, refill: 1, periodMs: 3}})
  assert.deepEqual(clock.timers.map(t => t.delay), [50, 3])
  if (cause === 'cancel') controller.abort(error)
  active.reject(error)
  await assert.rejects(run, e => e === error)
  assert.ok(clock.timers.every(t => t.cleared))
  clock.time = 3000000n
  clock.timers[1].wake()
  assert.equal(starts, 1)
}

for (const invalid of [{burst: 0}, {refill: -1}, {periodMs: 1.5}, {refill: 0x80000000},
  {burst: 0x7fffffff, periodMs: 0x7fffffff}]) {
  await assert.rejects(supervise(api, [() => 1], 1, {rate: {burst: 1, refill: 1, periodMs: 1, ...invalid}}),
    RangeError)
}
