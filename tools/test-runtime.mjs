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
  // A pair of supplementary scalars can share just their high surrogate.
  if (at && (unit(actual, at - 1) & 0xfc00) === 0xd800) at--
  function excerpt(value) {
    const size = length(value)
    let start = Math.max(0, at - 80)
    if (start && (unit(value, start) & 0xfc00) === 0xdc00) start--
    let end = Math.min(size, at + 80)
    if (end < size && (unit(value, end) & 0xfc00) === 0xdc00) end++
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
      const check = table ? instance.exports[table].get(label) : instance.exports[label]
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
  const {workerData, parentPort} = await import('node:worker_threads')
  await execute(workerData, false, result => parentPort.postMessage(result))
}

/** Executes import-free test groups concurrently and reports in declaration order. */
export async function runTests(request, workers, report) {
  const {module, labels} = request
  if (typeof labels[0] === 'number') {
    // The table's label belongs to the first declaration, even when a filter skips it.
    const table = WebAssembly.Module.exports(module).find(e => e.kind === 'table' && e.name.startsWith('dx.test:'))
    if (!table) throw new Error('Missing test table. Rebuild the standalone compiler from this checkout.')
    request = {...request, table: table.name}
  }
  const imports = WebAssembly.Module.imports(module)
  if (imports.length) {
    const missing = await missingTestImport(imports)
    if (missing) throw new Error(missing)
    return execute(request, true, report)
  }
  // Small modules need more tests to recover the cost of starting another isolate.
  const minimum = request.moduleBytes < 128 * 1024 ? 256 : 128
  if (workers < 2 || labels.length < minimum || process.permission?.has('worker') === false) {
    return execute(request, false, report)
  }

  const {Worker} = await import('node:worker_threads')
  const {on} = await import('node:events')
  // Bound the number of live instances and keep enough work in each group.
  const count = Math.min(workers, Math.max(2, Math.ceil(labels.length / 192)))
  const size = Math.ceil(labels.length / count)
  const groups = []
  try {
    for (let at = size; at < labels.length; at += size) {
      const workerData = {...request, labels: labels.slice(at, at + size)}
      // Node's default worker stack is larger than the main stack.
      // Bound it here and let the main thread decide any stack failures.
      const worker = new Worker(new URL(import.meta.url), {workerData, execArgv: [], resourceLimits: {stackSizeMb: 1}})
      const events = on(worker, 'message', {close: ['exit']})
      groups.push({worker, events, count: workerData.labels.length})
    }
    // Run the first group here and drain each worker in turn, even if a later one finished first.
    await execute({...request, labels: labels.slice(0, size)}, false, report)
    for (const group of groups) {
      for await (const [result] of group.events) {
        report(result.retry !== undefined ? await checkTest(request, result.retry, false, result.start) : result)
        group.count--
      }
      if (group.count) throw new Error('Test worker exited before reporting all results')
    }
  } finally {
    await Promise.all(groups.map(({worker}) => worker.terminate()))
  }
}
