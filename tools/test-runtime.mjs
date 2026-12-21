async function wasiHost() {
  const {WASI} = await import('node:wasi')
  const host = new WASI({version: 'preview1', args: ['dx-test'], env: {}, preopens: {}, returnOnExit: true})
  const imports = host.getImportObject()
  imports.wasi_snapshot_preview1.proc_exit = code => { throw new Error('exit ' + code) }
  return {host, imports}
}

/** Reports the first unsatisfied test import before instantiation can run any guest code. */
export async function missingTestImport(imports) {
  let wasi
  for (const item of imports) {
    if (item.module === 'wasi_snapshot_preview1' && item.kind === 'function') {
      wasi ??= (await wasiHost()).imports.wasi_snapshot_preview1
      if (Object.hasOwn(wasi, item.name) && typeof wasi[item.name] === 'function') continue
    }
    return `Missing test host ${item.kind} ${JSON.stringify(item.module)} ${JSON.stringify(item.name)}`
  }
}

async function instantiateWasi(module) {
  const {host, imports} = await wasiHost()
  const instance = new WebAssembly.Instance(module, imports)
  host.initialize(instance)
  return instance
}

function readText(exports, value, start, end) {
  const unit = exports['dx.failure:unit']
  let text = ''
  for (let i = start; i < end; i++) text += String.fromCharCode(unit(value, i))
  return text
}

function textDifference(exports, actual, expected) {
  const length = exports['dx.failure:length']
  const unit = exports['dx.failure:unit']
  const shared = Math.min(length(actual), length(expected))
  let at = exports['dx.failure:prefix'](actual, expected, shared)
  if (at === length(actual) && at === length(expected)) {
    return '\n  both values display as ' + excerpt(actual)
  }
  function splitsPair(value, i) {
    return i > 0 && i < length(value) &&
      (unit(value, i - 1) & 0xfc00) === 0xd800 && (unit(value, i) & 0xfc00) === 0xdc00
  }
  // A common high surrogate may start a pair in just one operand.
  if (splitsPair(actual, at) || splitsPair(expected, at)) at--
  function excerpt(value) {
    const size = length(value)
    let start = Math.max(0, at - 80)
    if (splitsPair(value, start)) start--
    let end = Math.min(size, at + 80)
    if (splitsPair(value, end)) end++
    const text = readText(exports, value, start, end)
    return (start ? '…' : '') + JSON.stringify(text) + (end < size ? '…' : '')
  }
  return '\n  expected: ' + excerpt(expected) + '\n    actual: ' + excerpt(actual) +
    '\n  first difference at UTF-16 offset ' + at
}

function number(value) {
  return Object.is(value, -0) ? '-0' : String(value)
}

function comparison(exports) {
  for (const kind of ['i32', 'i64', 'f32', 'f64', 'bool', 'text']) {
    const read = exports['dx.failure:' + kind]
    if (!read) continue
    const [tag, actual, expected] = read()
    if (tag) {
      if (kind === 'text' && tag === 2) {
        const report = readText(exports, actual, 0, exports['dx.failure:length'](actual))
        return '\n  validation: ' + report
      }
      if (kind === 'bool') return '\n  expected: ' + Boolean(expected) + '\n    actual: ' + Boolean(actual)
      if (kind === 'text') return textDifference(exports, actual, expected)
      return '\n  expected: ' + number(expected) + '\n    actual: ' + number(actual)
    }
  }
  return ''
}

// Keep every seed of one property together so a failure stops the property immediately.
async function checkTest({module, table, firstSeed, cases}, label, wasi, start = 0) {
  let property = start > 0
  let count = property ? cases : 1
  for (let i = start; i < count; i++) {
    const seed = (firstSeed + i) | 0
    let reason = 'returned false'
    let details = ''
    try {
      const instance = wasi ? await instantiateWasi(module) : new WebAssembly.Instance(module)
      const check = instance.exports[table].get(label)
      // The test ABI has either no arguments or a single i32 seed.
      property = check.length === 1
      count = property ? cases : 1
      if ((property ? check(seed) : check()) === 1) continue
      details = comparison(instance.exports)
    } catch (error) {
      if (import.meta.main && error instanceof RangeError) return {retry: label, start: i}
      reason = error.message ?? String(error)
    }
    const replay = property ? `\n  case ${i + 1} of ${count}, replay with --seed ${seed} --cases 1` : ''
    return {reason, details, replay}
  }
  return {ok: true, property}
}

async function execute(request, wasi, report) {
  for (const label of request.labels) report(await checkTest(request, label, wasi))
}

if (import.meta.main) {
  const {parentPort} = await import('node:worker_threads')
  parentPort.on('message', async request => {
    await execute(request, false, result => parentPort.postMessage(result))
  })
}

/** Runs independent test suites on the available workers and reports in discovery order. */
export function testRunner() {
  const pool = []
  let queue = []
  let limit = 1

  async function run(request, workers, report) {
    const {module} = request
    // A filter can skip the first declaration while the table keeps its name.
    const table = WebAssembly.Module.exports(module).find(e => e.kind === 'table' && e.name.startsWith('dx.test:'))
    if (!table) return 'Missing test table. Rebuild the standalone compiler from this checkout.'
    request = {...request, table: table.name}
    const imports = WebAssembly.Module.imports(module)
    if (imports.length) {
      await flush()
      const missing = await missingTestImport(imports).catch(error => error.message)
      if (missing) return missing
      return execute(request, true, report)
    }
    if (workers < 2 || process.permission?.has('worker') === false) {
      await flush()
      return execute(request, false, report)
    }
    limit = workers
    queue.push({request, report})
  }

  async function flush() {
    if (!queue.length) return
    const batch = queue
    queue = []
    const labels = batch.reduce((n, item) => n + item.request.labels.length, 0)
    const bytes = batch.reduce((n, item) => n + item.request.moduleBytes, 0)
    // Small selections need to recover the cost of starting another isolate.
    if (labels < (bytes < 128 * 1024 ? 256 : 128)) {
      for (const {request, report} of batch) await execute(request, false, report)
      return
    }
    const tasks = []
    // Share workers across ready suites and split a large suite at test boundaries.
    let count = Math.max(2, Math.ceil(batch.length / 8))
    for (const item of batch) {
      const {labels} = item.request
      item.replies = labels.map(() => Promise.withResolvers())
      if (labels.length < 128) {
        tasks.push(item)
        continue
      }
      // Spread adjacent expensive tests across tasks.
      // Use at most one task per worker for this suite so its first labels can start together.
      const parts = Math.min(limit, Math.max(2, Math.ceil(labels.length / 192)))
      count = Math.max(count, parts)
      for (let part = 0; part < parts; part++) {
        const group = []
        const replies = []
        for (let i = part; i < labels.length; i += parts) {
          group.push(labels[i])
          replies.push(item.replies[i])
        }
        tasks.push({request: {...item.request, labels: group}, replies})
      }
    }
    count = Math.min(count, limit)
    if (pool.length < count) {
      const {Worker} = await import('node:worker_threads')
      const {on} = await import('node:events')
      while (pool.length < count) {
        // Keep the worker stack small and retry stack failures on the main thread.
        const worker = new Worker(new URL(import.meta.url), {execArgv: [], resourceLimits: {stackSizeMb: 1}})
        pool.push({worker, events: on(worker, 'message', {close: ['exit']})})
      }
    }
    let next = 0
    async function work({worker, events}) {
      while (next < tasks.length) {
        const task = tasks[next++]
        worker.postMessage(task.request)
        for (const reply of task.replies) {
          const event = await events.next()
          if (event.done) throw new Error('Test worker exited before reporting all results')
          reply.resolve(event.value[0])
        }
      }
    }
    const active = Promise.all(pool.slice(0, count).map(work))
    // A worker failure must also wake the host while it waits for an earlier result.
    for (const {request, report, replies} of batch) {
      for (const {promise} of replies) {
        const result = await Promise.race([promise, active])
        report(result.retry !== undefined ? await checkTest(request, result.retry, false, result.start) : result)
      }
    }
    await active
  }
  return {run, flush, close: () => Promise.all(pool.map(({worker}) => worker.terminate()))}
}
