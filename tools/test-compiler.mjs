// Cache the compiled suite and source locations together.
// Never cache results.
import {createHash, randomUUID} from 'node:crypto'
import {lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {cacheDir as root} from './cache-dir.mjs'
import {compilerArgs, compilerSuite, definitionPath, sourceLayout} from './standalone.mjs'
import {execFile} from 'node:child_process'
import {readFile} from './check-source.mjs'

const cacheDir = join(root, 'dx-tests-v1')
const hash = data => createHash('sha256').update(data).digest('hex')
const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})

function cached(path, entry, compiler, list, block, layout, matchesFilter) {
  try {
    const {digest, suite} = JSON.parse(readFileSync(path, 'utf8'))
    if (suite.compiler !== compiler || !Object.hasOwn(suite.inputs, entry) ||
        (!list && suite.wasm === null) || hash(JSON.stringify(suite)) !== digest) return
    if (suite.workspace !== (layout.library ? layout.root : undefined)) return
    for (const [file, expected] of Object.entries(suite.inputs)) {
      if (expected === null) {
        if (lstatSync(file, {throwIfNoEntry: false})) return
        continue
      }
      // A symlink can now point outside the compiler's WASI grants even if the bytes match.
      if (realpathSync(file) !== file) return
      if (hash(file === entry && block ? block.source : readFileSync(file)) !== expected) return
    }
    // Check inputs first so a filter never hides a new test or a dependency error.
    const skip = list || !suite.tests.some(matchesFilter)
    const module = skip ? null : new WebAssembly.Module(Buffer.from(suite.wasm, 'base64'))
    return {tests: suite.tests, module}
  } catch {
    // Missing inputs need a fresh diagnostic.
    // An unreadable record is a miss.
  }
}

function save(path, suite) {
  const temp = path + '.' + randomUUID()
  try {
    mkdirSync(cacheDir, {recursive: true})
    const digest = hash(JSON.stringify(suite))
    writeFileSync(temp, JSON.stringify({digest, suite}), {mode: 0o600})
    renameSync(temp, path)
  } catch {
    try { rmSync(temp, {force: true}) } catch {}
  }
}

function exportedTests(module) {
  const exports = WebAssembly.Module.exports(module).filter(e => e.kind === 'function' && e.name.startsWith('dx.test:'))
  const sections = WebAssembly.Module.customSections(module, 'dx.tests')
  if (sections.length !== 1 || sections[0].byteLength !== exports.length * 8) {
    throw new Error('Invalid dx.tests section')
  }
  const ranges = new DataView(sections[0])
  return exports.map(({name}, i) => [name, ranges.getUint32(i * 8, true), ranges.getUint32(i * 8 + 4, true)])
}

// Both queries use half-open UTF-16 ranges in declaration order.
// Report columns in Unicode scalars and treat CRLF as a single line break.
function standaloneSuite({compiler, digest}, {entry, list, path, layout, source}, bytes) {
  const module = list ? null : new WebAssembly.Module(bytes)
  const report = list ? JSON.parse(decoder.decode(bytes)) : null
  const rows = list ? report.tests : exportedTests(module)
  if (!Array.isArray(rows)) throw new Error('Invalid test listing. Rebuild the standalone compiler from this checkout.')
  let offset = 0, line = 1, column = 1
  const tests = rows.map(([name, start, end]) => {
    if (!name.startsWith('dx.test:') || !Number.isInteger(start) || !Number.isInteger(end) ||
        start < offset || end <= start || end > source.length) throw new Error('Invalid test range')
    while (offset < start) {
      const point = source.codePointAt(offset)
      if (point === 13 || point === 10) {
        if (point !== 10 || source.charCodeAt(offset - 1) !== 13) line++
        column = 1
      } else column++
      offset += point > 0xffff ? 2 : 1
    }
    return [name.slice('dx.test:'.length), name, line, column, source.slice(start, end)]
  })
  const sections = list ? [] : WebAssembly.Module.customSections(module, 'dx.inputs')
  const files = list ? report.inputs : sections.length === 1 ? JSON.parse(decoder.decode(sections[0])) : null
  if (files) {
    const inputs = Object.fromEntries(files.map(([name, sum]) => [definitionPath(name, layout), sum]))
    const workspace = layout.library ? layout.root : undefined
    // A library needs an explicit record of both the manifest and the presence or absence of the lock.
    const complete = !workspace || ['dx.lib', 'dx.lock'].every(name => Object.hasOwn(inputs, join(dirname(entry), name)))
    // Do not pair old source locations or a replacement compiler with this module.
    if (complete && inputs[entry] === hash(source) && hash(readFileSync(compiler)) === digest) {
      save(path, {compiler: digest, workspace, inputs, tests, wasm: list ? null : bytes.toString('base64')})
    }
  }
  return {module, tests}
}

// Each invocation gets only the original entry's workspace and standard library grants.
function compile(compiler, group) {
  const {layout, list, block} = group[0]
  const names = group.length === 1 ? [] : ['--', '--batch', ...group.slice(1).map(job => job.layout.file)]
  const args = compilerArgs(compiler, layout, list ? 'test-list' : 'tests', names, block)
  return new Promise((resolve, reject) => {
    const child = execFile('wasmtime', args, {encoding: 'buffer', maxBuffer: 256 * 1024 * 1024},
      (error, stdout, stderr) => {
        if (error) reject(new Error(stderr.toString().trimEnd() || error.message))
        else resolve(stdout)
      })
    child.stdin.on('error', error => { if (error.code !== 'EPIPE') reject(error) })
    child.stdin.end(block?.source)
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
    const bytes = await compile(standalone.compiler, group)
    results = frames(bytes, group.length)
  } catch (error) {
    // Retry independently only when the selected seed predates the batch protocol.
    if (group.length > 1 && error.message === 'tests takes no names or --from') {
      for (const job of group) await compileGroup(standalone, [job])
    } else {
      for (const job of group) job.finish({error: error.message})
    }
    return
  }
  for (const [i, job] of group.entries()) {
    const result = results[i]
    try { job.finish(Buffer.isBuffer(result) ? standaloneSuite(standalone, job, result) : result) }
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
// Only loose files under identical grants can share a compiler process.
function groups(queue, jobs) {
  const limit = Math.min(4, Math.ceil(queue.length / jobs))
  const pending = []
  let previous
  for (const job of queue) {
    const {root, file, library} = job.layout
    const shared = !job.list && !job.block && !library && !compilerSuite(join(root, file))
    const group = pending.at(-1)
    if (shared && root === previous && group.length < limit) group.push(job)
    else pending.push([job])
    previous = shared ? root : undefined
  }
  return pending
}

/**
 * Compiles test entries with bounded parallelism and reuses cached results.
 * @yields Individual results in input order.
 */
export async function* compileTests(entries, list, jobs, standalone, matchesFilter) {
  const compiler = hash(readFileSync(standalone.compiler))
  standalone = {...standalone, digest: compiler}
  for (const batch of batches(entries, jobs === 1 ? 1 : 32)) {
    const queue = []
    for (const item of batch) {
      if (item.error !== undefined) continue
      const {file, block} = item
      const entry = resolve(file)
      try {
        const layout = sourceLayout(entry, standalone.workspace)
        const key = block ? entry + '\0' + block.index : entry
        const path = join(cacheDir, hash('standalone\0' + key) + '.json')
        item.result = cached(path, entry, compiler, list, block, layout, matchesFilter)
        if (!item.result) {
          const source = block?.source ?? readFile(file)
          const {promise, resolve: finish} = Promise.withResolvers()
          item.result = promise
          queue.push({entry, path, list, layout, block, source, finish})
        }
      } catch (error) { item.error = error.message }
    }
    const pending = groups(queue, jobs)
    async function work() {
      while (pending.length) await compileGroup(standalone, pending.shift())
    }
    const active = Array.from({length: Math.min(jobs, pending.length)}, work)
    try {
      for (const item of batch) yield {file: item.file, error: item.error, result: await item.result}
    } finally {
      await Promise.all(active)
    }
  }
}
