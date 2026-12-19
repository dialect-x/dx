// Cache the compiled suite and source locations together.
// Never cache results.
import {encodeArtifact, hash, publish, readArtifact} from './artifact.mjs'
import {lstatSync, readFileSync, realpathSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {cacheDir as root} from './cache-dir.mjs'
import {
  compileStandalone, compilerArgs, compilerFeatures, compilerSuite, definitionPath, entryPath,
  sourceDiagnostic, sourceLayout, standard, testHeap, withSourceLayout,
} from './standalone.mjs'
import {execFile, spawn} from 'node:child_process'
import {readFile} from './check-source.mjs'
import {missingTestImport} from './test-runtime.mjs'

const cacheDir = join(root, 'dx-tests-v3')
const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})

/** Separates test suites and documentation blocks by entry path and standard library root. */
export function testCachePath(entry, index) {
  const key = index === undefined ? entry : entry + '\0' + index
  return join(cacheDir, hash('standalone\0' + standard + '\0' + key) + '.bin')
}

function cached(artifact, entry, compiler, list, block, layout, matchesFilter, imports) {
  try {
    if (!artifact) return
    const {metadata: suite, bytes} = artifact
    if (suite.compiler !== compiler || !Object.hasOwn(suite.inputs, entry) ||
        (!list && !bytes.length)) return
    if (suite.workspace !== (layout.library ? layout.root : undefined)) return
    for (const [file, expected] of Object.entries(suite.inputs)) {
      if (expected === null) {
        if (lstatSync(file, {throwIfNoEntry: false})) return
        continue
      }
      // A symlink can now point outside the compiler's WASI grants even if the bytes match.
      if (realpathSync.native(file) !== file) return
      const shared = file !== entry && file.endsWith('.dx')
      if (shared && imports.get(file) === expected) continue
      const digest = hash(file === entry && block ? block.source : readFileSync(file))
      if (shared) imports.set(file, digest)
      if (digest !== expected) return
    }
    // Check inputs first so a filter never hides a new test or a dependency error.
    const skip = list || !suite.tests.some(matchesFilter)
    const module = skip ? null : new WebAssembly.Module(bytes)
    return {tests: suite.tests, module, moduleBytes: bytes.length}
  } catch {
    // Missing inputs need a fresh diagnostic.
    // An unreadable record is a miss.
  }
}

function exportedTests(module) {
  const exports = WebAssembly.Module.exports(module).filter(e => e.kind === 'function' && e.name.startsWith('dx.test:'))
  const sections = WebAssembly.Module.customSections(module, 'dx.tests')
  if (sections.length !== 1 || sections[0].byteLength !== exports.length * 16) {
    throw new Error('Invalid dx.tests section. Rebuild the standalone compiler from this checkout.')
  }
  const ranges = new DataView(sections[0])
  return exports.map(({name}, i) => [name, ...[0, 4, 8, 12].map(offset => ranges.getUint32(i * 16 + offset, true))])
}

// Both queries supply the diagnostic coordinates and a half-open UTF-16 range for the expression.
function decodeSuite(list, source, bytes) {
  const module = list ? null : new WebAssembly.Module(bytes)
  const report = list ? JSON.parse(decoder.decode(bytes)) : null
  const table = !list && WebAssembly.Module.customSections(module, 'dx.test-list')[0]
  const rows = list ? report.tests : table ? JSON.parse(decoder.decode(table)) : exportedTests(module)
  if (!Array.isArray(rows)) throw new Error('Invalid test listing. Rebuild the standalone compiler from this checkout.')
  let offset = 0
  const tests = rows.map(([name, start, end, line, column], index) => {
    if (!name.startsWith('dx.test:') || !Number.isInteger(start) || !Number.isInteger(end) ||
        start < offset || end <= start || end > source.length || !Number.isInteger(line) || line < 1 ||
        !Number.isInteger(column) || column < 1) {
      throw new Error('Invalid test range. Rebuild the standalone compiler from this checkout.')
    }
    offset = end
    return [name.slice('dx.test:'.length), table ? index : name, line, column, source.slice(start, end)]
  })
  return {module, tests, moduleBytes: bytes.length, inputs: report?.inputs}
}

/** Compiles one unsaved suite without reading or populating the saved suite cache. */
export function compileTestSource(file, source, list, standalone, filter = '') {
  return withSourceLayout(file, standalone.workspace, layout => {
    // A named entry uses the same source override as a documentation example.
    try {
      const bytes = compileStandalone(standalone.compiler, file, list ? 'test-list' : 'tests', {
        layout, source, block: !layout.stdin, heap: testHeap(file, true, standalone),
        names: list ? [] : ['--', '--table', ...(filter ? ['--filter', filter] : [])],
      })
      return decodeSuite(list, source, bytes)
    } catch (error) {
      throw new Error(sourceDiagnostic(error.message, layout))
    }
  })
}

function standaloneSuite(digest, {entry, list, path, layout, source, heap, selection}, bytes, current) {
  const {module, tests, inputs: listed} = decodeSuite(list, source, bytes)
  const sections = list ? [] : WebAssembly.Module.customSections(module, 'dx.inputs')
  const files = list ? listed : sections.length === 1 ? JSON.parse(decoder.decode(sections[0])) : null
  if (files) {
    const inputs = Object.fromEntries(files.map(([name, sum]) => [definitionPath(name, layout), sum]))
    const workspace = layout.library ? layout.root : undefined
    // A library needs an explicit record of both the manifest and the presence or absence of the lock.
    const complete = !workspace || ['dx.lib', 'dx.lock'].every(name => Object.hasOwn(inputs, join(dirname(entry), name)))
    // Do not pair old source locations or a replacement compiler with this module.
    if (complete && inputs[entry] === hash(source) && current()) {
      publish(path, encodeArtifact({compiler: digest, heap, workspace, inputs, tests, selection}, list ? Buffer.alloc(0) : bytes))
    }
  }
  return {module, tests, moduleBytes: bytes.length}
}

// Each invocation gets only the original entry's workspace and standard library grants.
function compile({compiler}, group) {
  const {layout, list, block, heap} = group[0]
  const names = group.length === 1 ? [] : ['--batch', ...group.slice(1).map(job => job.layout.file)]
  if (group[0].selection) names.unshift('--filter', group[0].selection)
  if (!list) names.unshift('--table')
  if (names.length) names.unshift('--')
  const args = compilerArgs(compiler, layout, list ? 'test-list' : 'tests', names, {block, heap})
  return new Promise((resolve, reject) => {
    const child = execFile('wasmtime', args, {encoding: 'buffer', maxBuffer: 256 * 1024 * 1024},
      (error, stdout, stderr) => {
        if (error) {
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

function frames(bytes, count) {
  if (count === 1) return [bytes]
  let at = 0
  const results = Array.from({length: count}, () => {
    const end = bytes.indexOf(10, at)
    const header = bytes.toString('utf8', at, end)
    if (end < at || !/^-?[1-9][0-9]*$/.test(header)) throw new Error('Invalid test frame')
    const size = Number(header)
    at = end + 1 + Math.abs(size)
    if (at > bytes.length) throw new Error('Truncated test frame')
    const data = bytes.subarray(end + 1, at)
    return size < 0 ? {error: decoder.decode(data)} : data
  })
  if (at !== bytes.length) throw new Error('Unexpected trailing test output')
  return results
}

async function compileGroup(standalone, group) {
  let results
  try {
    const bytes = await compile(standalone, group)
    results = frames(bytes, group.length)
  } catch (error) {
    for (const job of group) job.finish({error: error.message})
    return
  }
  // The frames from one process share a compiler image and a synchronous publication step.
  let verified
  const current = () => verified ??= hash(readFileSync(standalone.compiler)) === standalone.digest
  for (const [i, job] of group.entries()) {
    const result = results[i]
    try { job.finish(Buffer.isBuffer(result) ? standaloneSuite(standalone.digest, job, result, current) : result) }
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
  const limit = Math.min(4, Math.ceil(queue.length / jobs))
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
  const compiler = standalone.digest ?? hash(readFileSync(standalone.compiler))
  standalone = {...standalone, digest: compiler}
  const ready = new Set()
  for (const batch of batches(entries, jobs === 1 ? 1 : 32)) {
    // Share import digests only during synchronous validation of this batch.
    // Entries can be different documentation blocks in the same file.
    const imports = new Map()
    const queue = []
    for (const item of batch) {
      if (item.error !== undefined) continue
      const {file, block} = item
      try {
        const layout = sourceLayout(file, standalone.workspace)
        const entry = entryPath(layout)
        const path = testCachePath(entry, block?.index) + (narrow ? '.selected' : '')
        const heap = testHeap(entry, block, standalone)
        const record = readArtifact(path)
        // An earlier compile can warm the engine even if a source edit invalidates its result.
        if (record?.metadata?.compiler === compiler && record.metadata.heap === heap) ready.add(heap)
        if (record?.metadata?.selection === selection) {
          item.result = cached(record, entry, compiler, list, block, layout, matchesFilter, imports)
        }
        if (!item.result) {
          const source = block?.source ?? readFile(file)
          const {promise, resolve: finish} = Promise.withResolvers()
          item.result = promise
          queue.push({entry, path, list, layout, block, source, finish, heap, selection})
        }
      } catch (error) { item.error = error.message }
    }
    const pending = groups(queue, jobs)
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
        // Keep the full suite reusable across filters and narrow only an otherwise uninstantiable selection.
        if (!narrow && filter && result?.module && result.tests.some(matchesFilter) && !result.tests.every(matchesFilter) &&
            await missingTestImport(WebAssembly.Module.imports(result.module))) {
          yield* compileTests([{file: item.file, block: item.block}], false, 1, standalone, filter, true)
          continue
        }
        const workers = standalone.lowMemory ? 1 : Math.max(1, idle)
        // Never wait for another compiler or open the next validation batch to fill a test group.
        const more = idle === jobs && item !== batch.at(-1)
        yield {file: item.file, error: item.error, result, workers, more}
      }
    } finally {
      await Promise.all(active)
    }
  }
}
