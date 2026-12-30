import {addAbortListener} from 'node:events'
import {readFile} from 'node:fs/promises'
import {setImmediate as yieldToHost, setTimeout as sleep} from 'node:timers/promises'

const system = {
  now: () => process.hrtime.bigint(),
  schedule: (delay, wake) => setTimeout(wake, delay),
  clear: timer => clearTimeout(timer),
}

function timerDelay(ns) {
  return Number((ns + 999999n) / 1000000n)
}

function wait(clock, delay, signal) {
  signal.throwIfAborted()
  return new Promise(resolve => {
    if (delay < 0n) {
      // Only the existing batch deadline or another stop request can end this wait.
      addAbortListener(signal, () => resolve())
      return
    }
    const timer = clock.schedule(timerDelay(delay), () => {
      listener[Symbol.dispose]()
      resolve()
    })
    const listener = addAbortListener(signal, () => {
      clock.clear(timer)
      resolve()
    })
  })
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
  const {limit = batch.length, signal, clock = system, retry, rate} = options
  if (!Number.isInteger(limit) || limit < 1 || limit > 0x7fffffff) {
    throw new RangeError('Expected a positive signed 32-bit concurrency limit')
  }
  let policy, retryable
  if (retry !== undefined) {
    const {attempts, initialMs, capMs} = retry
    retryable = retry.retryable
    if (typeof retryable !== 'function') throw new TypeError('Expected a retryable function')
    if (![attempts, initialMs, capMs].every(n => Number.isInteger(n) && n >= 0 && n <= 0x7fffffff) ||
        !attempts || initialMs > capMs) {
      throw new RangeError('Expected positive attempts and 0 <= initialMs <= capMs in signed 32-bit range')
    }
    policy = api.policy(attempts, initialMs, capMs)
  }
  signal?.throwIfAborted()
  const origin = clock.now()
  const elapsed = () => clock.now() - origin
  const session = api.create(batch.length, limit, milliseconds)
  if (rate !== undefined) {
    const {burst, refill, periodMs} = rate
    if (![burst, refill, periodMs].every(n => Number.isInteger(n) && n > 0 && n <= 0x7fffffff) ||
        !api.pace(session, burst, refill, periodMs)) {
      throw new RangeError('Expected a positive burst, refill and periodMs with a representable refill time')
    }
  }
  const workers = new Map()
  const results = new Array(batch.length)

  let armed
  function disarm() {
    const token = armed
    armed = undefined
    if (token && Object.hasOwn(token, 'timer')) clock.clear(token.timer)
  }

  function dispatch(ids) {
    const count = api.count(ids)
    for (let index = 0; index < count; index++) {
      workers.get(api.worker(ids, index))?.abort()
    }
    const left = api.remaining(session, elapsed())
    if (left < 0n) disarm()
    else if (!armed) {
      // Round up to milliseconds and let dX recheck an early wakeup.
      const token = {}
      armed = token
      token.timer = clock.schedule(timerDelay(left), () => {
        if (armed !== token) return
        armed = undefined
        dispatch(api.wake(session, elapsed()))
      })
      // A stop during scheduling disarms the token before its timer exists.
      if (armed !== token) clock.clear(token.timer)
    }
  }

  function claim() {
    const [index, job, stops] = api.claim(session, elapsed())
    if (job) return {job, index}
    dispatch(stops)
    return null
  }

  async function resume(error, decision, since, workerSignal) {
    let delay = api.delay(decision)
    // Immediate retries must let the host deliver cancellation and sibling completions.
    if (delay === 0n) await yieldToHost(undefined, {signal: workerSignal})
    while (delay > 0n) {
      await wait(clock, delay, workerSignal)
      decision = api.recheck(session, decision, since, elapsed())
      delay = api.delay(decision)
    }
    if (delay < 0n) throw error
    return decision
  }

  // Serialize only token requests so all waiters share one refill timer.
  let tail
  function join() {
    const previous = tail
    const turn = Promise.withResolvers()
    tail = turn.promise
    return {
      previous,
      leave() {
        if (tail === turn.promise) tail = undefined
        turn.resolve()
      },
    }
  }

  function charge() {
    const [delay, stops] = api.charge(session, elapsed())
    if (delay < 0n) dispatch(stops)
    return delay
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
        let decision = policy
        // The claim already authorized the first unpaced launch.
        for (let firstAttempt = true; ; firstAttempt = false) {
          if (rate || !firstAttempt) {
            const turn = rate && join()
            try {
              if (turn?.previous) await turn.previous
              let delay = charge()
              while (delay !== 0n) {
                await wait(clock, delay, controller.signal)
                delay = charge()
              }
            } finally {
              turn?.leave()
            }
          }
          controller.signal.throwIfAborted()
          try {
            results[index] = await launch(controller.signal)
            break
          } catch (error) {
            if (!policy || controller.signal.aborted) throw error
            const verdict = retryable(error, index, controller.signal)
            const allowed = typeof verdict === 'boolean' ? verdict : await verdict
            if (typeof allowed !== 'boolean') throw new TypeError('Expected a boolean retry decision')
            const since = elapsed()
            decision = api.reconsider(session, decision, allowed, since)
            if (api.delay(decision) < 0n) throw error
            decision = await resume(error, decision, since, controller.signal)
          }
        }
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
  let listener
  try {
    // Setup can abort the signal before the first job is claimed.
    if (signal?.aborted) cancel()
    else if (signal) listener = addAbortListener(signal, cancel)
    // The first timer must be armed before dX checks whether a launch still fits.
    dispatch(api.wake(session, elapsed()))
    const running = []
    for (let next = claim(); next; next = claim()) running.push(run(next))
    await Promise.all(running)
  } finally {
    listener?.[Symbol.dispose]()
    disarm()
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
