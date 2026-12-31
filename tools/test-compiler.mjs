// Cache the compiled suite and source locations together.
// Never cache results.
import {comparisonBuffer, encodeArtifact, hash, publish, readArtifact, readCompiler} from './artifact.mjs'
import {lstatSync, readFileSync, realpathSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {cacheDir as root} from './cache-dir.mjs'
import {
  compileStandalone, compilerArgs, compilerFeatures, compilerFrames, compilerSuite, definitionPath, entryPath,
  sourceDiagnostic, sourceLayout, standard, testHeap, withSourceLayout, workerHeap,
} from './standalone.mjs'
import {execFile, spawn} from 'node:child_process'
import {decodeSource, readFile} from './check-source.mjs'
import {missingTestImport} from './test-runtime.mjs'

const cacheDir = join(root, 'dx-tests-v4')
const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})

/** Separates test suites and documentation blocks by entry path and standard library root. */
export function testCachePath(entry, index) {
  const key = index === undefined ? entry : entry + '\0' + index
  return join(cacheDir, hash('standalone\0' + standard + '\0' + key) + '.bin')
}

async function cached(artifact, entry, standalone, list, source, layout, matchesFilter, imports, decode) {
  try {
    const {metadata: suite, bytes} = artifact
    // A dependency graph without a test table can only exclude unrelated suites.
    if (!Array.isArray(suite.tests) || suite.compiler !== standalone.digest || !Object.hasOwn(suite.inputs, entry) ||
        (!list && !bytes.length)) return
    if (suite.workspace !== (layout.library ? layout.root : undefined)) return
    for (const [file, expected] of Object.entries(suite.inputs)) {
      if (expected === null) {
        if (lstatSync(file, {throwIfNoEntry: false})) return
        continue
      }
      const shared = file !== entry && file.endsWith('.dx')
      if (shared && imports.get(file) === expected) continue
      // A symlink can now point outside the compiler's WASI grants even if the bytes match.
      if (realpathSync.native(file) !== file) return
      // A checkout input can also be a suite import, even under a different name.
      // Compare the fresh read under this suite's grants before sharing its digest.
      const data = file === entry ? source : readFileSync(file, standalone.reader)
      const digest = shared && standalone.verified?.get(expected)?.equals(data) ? expected : hash(data)
      if (shared) imports.set(file, digest)
      if (digest !== expected) return
    }
    // Check inputs first so a filter never hides a new test or a dependency error.
    const skip = list || !suite.tests.some(matchesFilter)
    // A saved suite can reuse decoded code after rechecking all inputs, never its instances.
    const module = skip ? null : (artifact.module ??= await decode(bytes))
    const text = Buffer.isBuffer(source) ? (skip ? undefined : decodeSource(entry, source)) : source
    return {tests: suite.tests, source: text, module, moduleBytes: bytes.length}
  } catch {
    // Missing inputs need a fresh diagnostic.
    // An unreadable record is a miss.
  }
}

// Both queries supply the diagnostic coordinates and a half-open UTF-16 range for the expression.
function decodeSuite(list, bytes) {
  const module = list ? null : new WebAssembly.Module(bytes)
  // The session already decoded the JSON reply and its source digests.
  const report = list ? (Buffer.isBuffer(bytes) ? JSON.parse(decoder.decode(bytes)) : bytes) : null
  const table = !list && WebAssembly.Module.customSections(module, 'dx.test-list')[0]
  const rows = list ? report.tests : table && JSON.parse(decoder.decode(table))
  if (!Array.isArray(rows)) throw new Error('Invalid test listing. Rebuild the standalone compiler from this checkout.')
  return {module, rows, inputs: report?.inputs}
}

function testRanges(rows, source) {
  let offset = 0
  return rows.map(([name, start, end, line, column], index) => {
    if (!name.startsWith('dx.test:') || !Number.isInteger(start) || !Number.isInteger(end) ||
        start < offset || end <= start || end > source.length || !Number.isInteger(line) || line < 1 ||
        !Number.isInteger(column) || column < 1) {
      throw new Error('Invalid test range. Rebuild the standalone compiler from this checkout.')
    }
    offset = end
    return [name.slice('dx.test:'.length), index, line, column, start, end]
  })
}

/** Compiles one unsaved suite without reading or populating the saved suite cache. */
export function compileTestSource(file, source, list, standalone, filter = '') {
  return withSourceLayout(file, standalone.workspace, layout => {
    // A named suite shares the documentation transport but can use its saved entry's heap.
    // Keep the smaller worker heap under memory pressure.
    try {
      const heap = standalone.lowMemory ? workerHeap : testHeap(entryPath(layout), false, standalone)
      const bytes = compileStandalone(standalone.compiler, file, list ? 'test-list' : 'tests', {
        layout, source, block: !layout.stdin, heap,
        names: list ? [] : ['--', '--table', ...(filter ? ['--filter', filter] : [])],
      })
      const {module, rows} = decodeSuite(list, bytes)
      return {module, tests: testRanges(rows, source), source, moduleBytes: bytes.length}
    } catch (error) {
      throw new Error(sourceDiagnostic(error.message, layout))
    }
  })
}

function standaloneSuite({digest, lastSuite}, {entry, list, path, layout, source, block, heap, selection}, bytes, current) {
  const {module, rows, inputs: listed} = decodeSuite(list, bytes)
  const sections = list ? [] : WebAssembly.Module.customSections(module, 'dx.inputs')
  const files = list ? listed : sections.length === 1 ? JSON.parse(decoder.decode(sections[0])) : null
  const inputs = files && Object.fromEntries(files.map(([name, sum]) => [definitionPath(name, layout), sum]))
  // On a miss the compiler opens ordinary entries again after discovery.
  // Validate against that revision before interpreting even the first range.
  if (!inputs?.[entry]) throw new Error('Missing test input digest. Rebuild the standalone compiler from this checkout.')
  let verified = inputs[entry] === hash(source)
  if (!verified && !block) {
    source = readFile(entry)
    if (inputs[entry] !== hash(source)) throw new Error('Test source changed during compilation.')
    verified = true
  }
  const tests = testRanges(rows, source)
  if (verified && path) {
    const workspace = layout.library ? layout.root : undefined
    // A library needs an explicit record of both the manifest and the presence or absence of the lock.
    const complete = !workspace || ['lib.dx', 'dx.lock'].every(name => Object.hasOwn(inputs, join(dirname(entry), name)))
    if (complete && current()) {
      const record = encodeArtifact({compiler: digest, heap, workspace, inputs, tests, selection}, list ? Buffer.alloc(0) : bytes)
      if (publish(path, record) && lastSuite && module) Object.assign(lastSuite, {record, artifact: {module}})
    }
  }
  return {module, tests, source, moduleBytes: list ? 0 : bytes.length}
}

// Each invocation gets only the original entry's workspace and standard library grants.
async function compile(standalone, group) {
  const {compiler, compileSuite, lowMemory} = standalone
  const {layout, list, block, heap} = group[0]
  if (compileSuite && !lowMemory && !block && group.length === 1) {
    const result = await compileSuite(standalone, group[0])
    if (result !== undefined) return result
  }
  const names = group.length === 1 ? [] : ['--batch', ...group.slice(1).map(job => job.layout.file)]
  if (group[0].selection) names.unshift('--filter', group[0].selection)
  if (!list) names.unshift('--table')
  if (names.length) names.unshift('--')
  const scalar = list ? undefined : group.length === 1 ? 'once' : 'defer'
  const args = compilerArgs(compiler, layout, list ? 'test-list' : 'tests', names, {block, heap, scalar})
  return new Promise((resolve, reject) => {
    const child = execFile('wasmtime', args, {encoding: 'buffer', maxBuffer: 256 * 1024 * 1024},
      (error, stdout, stderr) => {
        if (error) {
          if (error.code === 4 && scalar === 'defer' && stderr.equals(Buffer.from('DXSCALAR1\n'))) return resolve(null)
          if (error.code === 4 && scalar === 'once' && stdout.length) {
            try {
              resolve(compileStandalone(compiler, group[0].entry, 'tests', {layout, names, block, heap, pending: stdout}))
            } catch (error) { reject(error) }
            return
          }
          const message = stderr.toString().trimEnd() || error.message
          if (!list && error.code === 1 && !stdout.length && message === 'tests takes no names or --from') {
            reject(new Error('Unsupported test runner. Rebuild the standalone compiler from this checkout.'))
          } else reject(new Error(message))
        } else resolve(stdout)
      })
    child.stdin.on('error', error => { if (error.code !== 'EPIPE') reject(error) })
    child.stdin.end(block && group.length > 1 ? JSON.stringify(group.map(job => job.source)) : block?.source)
  })
}

async function compileGroup(standalone, group) {
  let results
  try {
    const bytes = await compile(standalone, group)
    if (bytes === null) {
      for (const job of group) await compileGroup(standalone, [job])
      return
    }
    results = compilerFrames(bytes, group.length, 'test')
  } catch (error) {
    for (const job of group) job.finish({error: error.message})
    return
  }
  // The frames from one process share a compiler image and a synchronous publication step.
  let verified
  function current() {
    if (verified !== undefined) return verified
    const bytes = readFileSync(standalone.compiler, standalone.reader)
    verified = standalone.bytes ? bytes.equals(standalone.bytes) : hash(bytes) === standalone.digest
    return verified
  }
  for (const [i, job] of group.entries()) {
    const result = results[i]
    try { job.finish(result.error === undefined ? standaloneSuite(standalone, job, result, current) : result) }
    catch (error) { job.finish({error: error.message}) }
  }
}

// Bound the number of live test modules even in very large repositories.
function* batches(entries, size) {
  let batch = []
  for (const item of entries) {
    batch.push(item)
    if (batch.length === size) {
      yield batch
      batch = []
    }
  }
  if (batch.length) yield batch
}

// Keep the large compiler suites independent so a single batch cannot hold up the queue.
// Keep documentation inputs separate from files read directly under the same grants.
function groups(queue, jobs) {
  const limit = jobs === 1 ? 1 : Math.min(4, Math.ceil(queue.length / jobs))
  const pending = []
  let previous
  for (const job of queue) {
    const {root, library} = job.layout
    const shared = !library && !compilerSuite(job.entry)
    const group = pending.at(-1)
    if (shared && root === previous && !!job.block === !!group[0].block && group.length < limit) group.push(job)
    else pending.push([job])
    previous = shared ? root : undefined
  }
  return pending
}

// Wasmtime caches compiled code separately for each initial GC heap.
// Prepare independent configurations together before workers race for the same entry.
// Grant no directories and leave diagnostics to the actual suites.
async function prepareWorkers(compiler, groups, ready, jobs) {
  const seen = new Set()
  const shared = new Set()
  for (const [{heap}] of groups) {
    if (ready.has(heap)) continue
    if (seen.has(heap)) shared.add(heap)
    seen.add(heap)
  }
  for (const heap of seen) ready.add(heap)
  for (const batch of batches(shared, jobs)) {
    await Promise.all(batch.map(heap => new Promise(done => {
      const args = ['run', '-W', compilerFeatures, '-O', heap, resolve(compiler), '--help']
      const child = spawn('wasmtime', args, {stdio: 'ignore'})
      child.on('error', done).on('close', done)
    })))
  }
}

/**
 * Compiles test entries with bounded parallelism and reuses cached results.
 * @yields Individual results in input order.
 */
export async function* compileTests(entries, list, jobs, standalone, filter = '', narrow = false) {
  const matchesFilter = ([name]) => name.includes(filter)
  const selection = narrow ? filter : undefined
  const {digest: compiler, bytes} = standalone.digest == null
    ? readCompiler(standalone.compiler, standalone.lastCompiler) : standalone
  // Retain the selected image separately from the scratch space for fresh reads.
  standalone = {...standalone, digest: compiler, bytes, reader: comparisonBuffer()}
  const ready = new Set()
  // A listing shares validation work without loading modules or running any tests.
  const size = jobs === 1 && (!list || standalone.lowMemory) ? 1 : 32
  for (const inputs of batches(entries, size)) {
    // Results and read errors belong to this pass even when callers reuse entries.
    const batch = inputs.map(({file, block, source, bytes, error}) => ({file, block, source, bytes, error}))
    // Share each canonical import path and digest only during synchronous validation of this batch.
    // Entries can be different documentation blocks in the same file.
    const imports = new Map()
    const decoders = []
    function decode(bytes) {
      if (batch.length === 1 || standalone.lowMemory) return new WebAssembly.Module(bytes)
      // Reuse a slot after either a valid module or a damaged cache entry.
      const start = () => WebAssembly.compile(bytes)
      const next = decoders.length < jobs ? start() : decoders.shift().then(start, start)
      decoders.push(next)
      return next
    }
    const misses = await Promise.all(batch.map(async item => {
      if (item.error !== undefined) return
      const {file, block} = item
      try {
        const layout = sourceLayout(file, standalone.workspace)
        const entry = entryPath(layout)
        if (block?.index) item.page = layout.file
        const path = standalone.unsaved ? undefined : testCachePath(entry, block?.index) + (narrow ? '.selected' : '')
        const heap = testHeap(entry, block, standalone)
        const source = block?.source ?? item.bytes ?? item.source ?? readFile(file)
        const record = path && readArtifact(path, standalone.lastSuite)
        // An earlier compile can warm the engine even if a source edit invalidates its result.
        if (record?.metadata?.compiler === compiler && record.metadata.heap === heap) ready.add(heap)
        if (record && record.metadata?.selection === selection) {
          item.result = await cached(record, entry, standalone, list, source, layout, matchesFilter, imports, decode)
        }
        if (!item.result) {
          const text = item.source ?? (Buffer.isBuffer(source) ? decodeSource(file, source) : source)
          const {promise, resolve: finish} = Promise.withResolvers()
          item.result = promise
          return {entry, path, list, layout, block, source: text, finish, heap, selection}
        }
      } catch (error) { item.error = error.message }
    }))
    const pending = groups(misses.filter(Boolean), jobs)
    if (jobs > 1 && pending.length) {
      await prepareWorkers(standalone.compiler, pending, ready, standalone.lowMemory ? 1 : jobs)
    }
    // A completed compiler worker leaves a slot for executing the next available suite.
    let idle = jobs
    async function work() {
      idle--
      while (pending.length) await compileGroup(standalone, pending.shift())
      idle++
    }
    const active = Array.from({length: Math.min(jobs, pending.length)}, work)
    try {
      for (const item of batch) {
        const result = await item.result
        // A partial selection can drop a host dependency while retaining the full suite for other filters.
        if (result?.module && (standalone.isolateWasi || (!narrow && filter))) {
          const needs = WebAssembly.Module.imports(result.module)
          const isolate = standalone.isolateWasi && needs.some(item => item.module === 'wasi_snapshot_preview1')
          if (!narrow && filter && result.tests.some(matchesFilter) && !result.tests.every(matchesFilter) &&
              (isolate || await missingTestImport(needs))) {
            yield* compileTests([{file: item.file, block: item.block}], false, 1, standalone, filter, true)
            continue
          }
          // Never inspect host support or open a WASI host on the session streams.
          if (isolate) {
            yield {file: item.file, requiresWasi: true}
            continue
          }
        }
        const workers = standalone.lowMemory ? 1 : Math.max(1, idle)
        // Never wait for another compiler or open the next validation batch to fill a test group.
        const more = idle === jobs && item !== batch.at(-1)
        if (item.page && result?.error?.startsWith(item.page + ':')) {
          const suffix = result.error.slice(item.page.length)
          if (/^:\d+:\d+: /.test(suffix)) result.error = item.file + suffix
        }
        yield {file: item.file, error: item.error, result, workers, more}
      }
    } finally {
      await Promise.all(active)
    }
  }
}
