import {readFile} from 'node:fs/promises'
import {setTimeout as sleep} from 'node:timers/promises'

const system = {
  now: () => process.hrtime.bigint(),
  schedule: (delay, wake) => setTimeout(wake, delay),
  clear: timer => clearTimeout(timer),
}

// Runs a fixed batch and waits for cooperative cleanup before settling.
// Each job receives an AbortSignal and must settle even after a stop request.
export async function supervise(api, jobs, milliseconds, clock = system) {
  const batch = Array.from(jobs)
  if (!batch.length || batch.length > 0x7fffffff || batch.some(job => typeof job !== 'function')) {
    throw new TypeError('Expected a nonempty batch of functions')
  }
  if (!Number.isInteger(milliseconds) || milliseconds < 1 || milliseconds > 0x7fffffff) {
    throw new RangeError('Expected a positive signed 32-bit timeout in milliseconds')
  }
  const origin = clock.now()
  const elapsed = () => clock.now() - origin
  const session = api.create(batch.length, milliseconds)
  const workers = new Map()
  const handles = batch.map(() => {
    const id = api.admit(session)
    workers.set(id, new AbortController())
    return id
  })
  api.close(session)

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

  const results = await Promise.all(batch.map(async (job, index) => {
    const id = handles[index]
    const {signal} = workers.get(id)
    let failed = false
    try {
      // A previous launch can consume the budget before the timer callback runs.
      if (!signal.aborted) dispatch(api.wake(session, elapsed()))
      signal.throwIfAborted()
      return await job(signal)
    } catch (error) {
      failed = true
      return {error}
    } finally {
      workers.delete(id)
      dispatch(api.finish(session, id, failed ? index + 1 : 0, elapsed()))
    }
  }))
  const status = api.status(session)
  if (status === -2) throw new DOMException('Batch deadline reached', 'TimeoutError')
  if (status > 0) throw results[status - 1].error
  if (status !== 0) throw new Error('Missing worker acknowledgement')
  return results
}

if (import.meta.main) {
  const {instance} = await WebAssembly.instantiate(await readFile(process.argv[2]))
  const jobs = [10, 100].map(delay => signal => sleep(delay, delay, {signal}))
  try {
    console.log(await supervise(instance.exports, jobs, 30))
  } catch (error) {
    if (error.name !== 'TimeoutError') throw error
    console.log('Timed out and waited for cleanup')
  }
}
