import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {accessSync, closeSync, constants, lstatSync, mkdirSync, openSync, readFileSync, statSync, symlinkSync} from 'node:fs'
import {availableParallelism} from 'node:os'
import {join, resolve} from 'node:path'
import {Worker} from 'node:worker_threads'

/** Shares an existing Linux Wasmtime cache with synthetic homes while keeping dX caches separate. */
export function engineCache({XDG_CACHE_HOME: cache} = process.env) {
  if (process.platform !== 'linux' || !cache?.startsWith('/')) return {}
  const directory = join(cache, 'wasmtime')
  try {
    if (!statSync(directory).isDirectory()) return {}
    accessSync(directory, constants.W_OK | constants.X_OK)
    return {XDG_CACHE_HOME: cache}
  } catch {
    return {}
  }
}

/** Links only an existing default Wasmtime cache into a new synthetic home on Linux. */
export function linkEngineCache(home, env = process.env) {
  const caller = env.HOME
  if (!caller?.startsWith('/') || env.XDG_CACHE_HOME !== undefined ||
      env.XDG_CONFIG_HOME !== undefined || env.DX_NATIVE_CACHE === '0') return
  const root = join(caller, '.cache')
  if (!engineCache({XDG_CACHE_HOME: root}).XDG_CACHE_HOME) return
  const local = join(home, '.cache')
  try {
    // The caller's configuration may redirect or disable the default cache.
    if (lstatSync(join(caller, '.config/wasmtime/config.toml'), {throwIfNoEntry: false})) return
    mkdirSync(local)
    symlinkSync(join(root, 'wasmtime'), join(local, 'wasmtime'))
  } catch {
    // An unavailable link leaves Wasmtime on its private cache path.
  }
}

/** Prepares a reusable Linux Wasmtime cache only when the bootstrap requests one. */
export function bootstrapCache(directory) {
  if (directory === undefined) return {}
  if (process.platform !== 'linux' || !directory) throw new Error('--engine-cache requires a directory on Linux')
  const root = resolve(directory)
  mkdirSync(join(root, 'wasmtime'), {recursive: true})
  const env = engineCache({XDG_CACHE_HOME: root})
  if (!env.XDG_CACHE_HOME) throw new Error('Cannot write to the Wasmtime cache in ' + root)
  return env
}

/** Budgets one GiB of available memory per worker for concurrent compiler and native builds. */
export function bootstrapJobs(requested, cpus = availableParallelism(), bytes = process.availableMemory()) {
  if (requested === undefined) return Math.max(1, Math.min(16, cpus, Math.floor(bytes / 2 ** 30)))
  if (!/^[1-9][0-9]*$/.test(requested) || !Number.isSafeInteger(Number(requested))) {
    throw new RangeError('--check-jobs requires a positive integer')
  }
  return Number(requested)
}

/** Reserves one slot per portable check and returns zero when Wasm should run separately. */
export function concurrentWasmJobs(jobs, checks) {
  const spare = jobs - checks
  return spare >= checks ? spare : 0
}

/** Stops taking work after a failure and drains active jobs before the caller removes their inputs. */
export async function runPool(tasks, jobs, run) {
  if (!Number.isInteger(jobs) || jobs < 1) throw new RangeError('Expected a positive worker count')
  const pending = tasks.values()
  let failure
  let stopped = false
  async function worker() {
    try {
      for (const task of pending) {
        if (stopped) return
        await run(task)
      }
    } catch (error) {
      if (!stopped) failure = error
      stopped = true
    }
  }
  await Promise.all(Array.from({length: Math.min(jobs, tasks.length)}, worker))
  if (stopped) throw failure
}

/** Runs an isolated check and waits for the worker to exit even after an error. */
export function runWorker(script, workerData) {
  const worker = new Worker(new URL(script), {argv: process.argv.slice(2), workerData})
  // An error can arrive before the worker has finished using the temporary copy.
  return new Promise((resolve, reject) => {
    let failure
    worker.once('error', error => { failure = {error} })
    worker.once('exit', code => failure ? reject(failure.error) : resolve(code))
  }).then(code => assert.equal(code, 0))
}

/** Runs the first check in its own worker and drains both checks before reporting a failure. */
export async function runWorkerCheck(script, workerData, check) {
  const finished = runWorker(script, workerData)
  for (const result of await Promise.allSettled([finished, Promise.resolve().then(check)])) {
    if (result.status === 'rejected') throw result.reason
  }
}

/** Runs independent checks with private caches and replays each log in declaration order. */
export async function runChecks(checks, jobs, {cwd, env, work, timings = false}) {
  const start = performance.now()
  jobs = Math.min(jobs, checks.length)
  const logs = new Map()
  async function check([name, command, ...args]) {
    const started = performance.now()
    const dir = resolve(work, name)
    mkdirSync(dir)
    const log = join(dir, 'output')
    const fd = openSync(log, 'wx')
    logs.set(name, log)
    try {
      const child = spawn(command, args, {
        cwd, stdio: ['ignore', fd, 'inherit'],
        env: {...env, TMPDIR: dir, DX_CACHE_DIR: join(dir, 'cache')},
      })
      const [code, signal] = await once(child, 'close')
      if (code !== 0) throw new Error(name + ' check failed with ' + (signal ?? code))
      if (timings) console.log(`${name} passed in ${((performance.now() - started) / 1000).toFixed(1)}s`)
    } finally {
      closeSync(fd)
    }
  }
  try {
    await runPool(checks, jobs, check)
  } finally {
    for (const [name] of checks) {
      if (logs.has(name)) process.stdout.write(readFileSync(logs.get(name)))
    }
  }
  console.log(`Independent checks with ${jobs} ${jobs === 1 ? 'worker' : 'workers'} ${((performance.now() - start) / 1000).toFixed(3)}s`)
}
