import {readFile} from 'node:fs/promises'
import {setTimeout as sleep} from 'node:timers/promises'

const system = {
  now: () => process.hrtime.bigint(),
  schedule: (delay, wake) => setTimeout(wake, delay),
  clear: timer => clearTimeout(timer),
}

// Runs a fixed batch and waits for cooperative cleanup before settling.
// Each job receives an AbortSignal and must settle even after a stop request.
export async function supervise(api, jobs, milliseconds, options = {}) {
  const batch = Array.from(jobs)
  if (!batch.length || batch.length > 0x7fffffff || batch.some(job => typeof job !== 'function')) {
    throw new TypeError('Expected a nonempty batch of functions')
  }
  if (!Number.isInteger(milliseconds) || milliseconds < 1 || milliseconds > 0x7fffffff) {
    throw new RangeError('Expected a positive signed 32-bit timeout in milliseconds')
  }
  const {limit = batch.length, signal, clock = system} = options
  if (!Number.isInteger(limit) || limit < 1 || limit > 0x7fffffff) {
    throw new RangeError('Expected a positive signed 32-bit concurrency limit')
  }
  signal?.throwIfAborted()
  const origin = clock.now()
  const elapsed = () => clock.now() - origin
  const session = api.create(batch.length, limit, milliseconds)
  const workers = new Map()
  const results = new Array(batch.length)

  let armed
  function dispatch(ids) {
    for (let index = 0; index < api.count(ids); index++) {
      workers.get(api.worker(ids, index))?.abort()
    }
    const left = api.remaining(session, elapsed())
    if (left < 0n) {
      if (armed) clock.clear(armed.timer)
      armed = undefined
    } else if (!armed) {
      // Round up to milliseconds and let dX recheck an early wakeup.
      const token = {}
      armed = token
      token.timer = clock.schedule(Number((left + 999999n) / 1000000n), () => {
        if (armed !== token) return
        armed = undefined
        dispatch(api.wake(session, elapsed()))
      })
    }
  }

  function claim() {
    // A synchronous launch can consume the budget before the timer callback runs.
    dispatch(api.wake(session, elapsed()))
    const job = api.claim(session)
    const index = api.index(job)
    return index < 0 ? null : {job, index}
  }

  async function run(first) {
    for (let next = first; next; next = claim()) {
      const {job, index} = next
      const id = api.handle(job)
      const controller = new AbortController()
      workers.set(id, controller)
      let failed = false
      try {
        const launch = batch[index]
        results[index] = await launch(controller.signal)
      } catch (error) {
        failed = true
        results[index] = error
      } finally {
        workers.delete(id)
        dispatch(api.finish(session, job, failed, elapsed()))
      }
    }
  }

  const cancel = () => dispatch(api.cancel(session, elapsed()))
  signal?.addEventListener('abort', cancel, {once: true})
  try {
    const running = []
    for (let next = claim(); next; next = claim()) running.push(run(next))
    await Promise.all(running)
  } finally {
    signal?.removeEventListener('abort', cancel)
    if (armed) clock.clear(armed.timer)
    armed = undefined
  }
  const status = api.status(session)
  if (status === -3) throw signal.reason
  if (status === -2) throw new DOMException('Batch deadline reached', 'TimeoutError')
  if (status > 0) throw results[status - 1]
  if (status !== 0) throw new Error('Missing worker acknowledgement')
  return results
}

if (import.meta.main) {
  const {instance} = await WebAssembly.instantiate(await readFile(process.argv[2]))
  const jobs = [10, 100, 100].map(delay => signal => sleep(delay, delay, {signal}))
  try {
    console.log(await supervise(instance.exports, jobs, 30, {limit: 2}))
  } catch (error) {
    if (error.name !== 'TimeoutError') throw error
    console.log('Timed out and waited for cleanup')
  }
}
