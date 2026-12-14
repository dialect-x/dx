// Cache the compiled suite and source locations together.
// Never cache results.
import {execFileSync} from 'node:child_process'
import {createHash, randomUUID} from 'node:crypto'
import {lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {compileStandalone, definitionPath, sourceLayout} from './standalone.mjs'
import {Worker} from 'node:worker_threads'
import {readFile} from './check-source.mjs'
import {compilerBinary, compilerModule, createCompilerSession} from './compiler-session.mjs'

const cacheDir = fileURLToPath(new URL('../_build/dx-tests-v1/', import.meta.url))
const hash = data => createHash('sha256').update(data).digest('hex')
const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})

function cached(path, entry, compiler, list, block, layout) {
  try {
    const {digest, suite} = JSON.parse(readFileSync(path, 'utf8'))
    if (suite.compiler !== compiler || !Object.hasOwn(suite.inputs, entry) ||
        (!list && suite.wasm === null) || hash(JSON.stringify(suite)) !== digest) return
    if (suite.workspace !== (layout?.library ? layout.root : undefined)) return
    for (const [file, expected] of Object.entries(suite.inputs)) {
      if (expected === null) {
        if (lstatSync(file, {throwIfNoEntry: false})) return
        continue
      }
      // A symlink can now point outside the compiler's WASI grants even if the bytes match.
      if (layout && realpathSync(file) !== file) return
      if (hash(file === entry && block ? block.source : readFileSync(file)) !== expected) return
    }
    const module = list ? null : new WebAssembly.Module(Buffer.from(suite.wasm, 'base64'))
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
function standaloneSuite({compiler, digest}, {file, block, entry, list, path, layout}) {
  const source = block?.source ?? readFile(file)
  const bytes = compileStandalone(compiler, entry, list ? 'test-list' : 'tests', {block, layout})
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

/**
 * Creates a test compiler that tracks input hashes for cache validation.
 */
export function suiteCompiler({binary, compiler, standalone}) {
  let session, inputs
  function read(file) {
    const bytes = readFileSync(file)
    inputs[resolve(file)] = hash(bytes)
    try { return decoder.decode(bytes) }
    catch { throw new Error(file + ': invalid UTF-8') }
  }
  function compile({entry, path, file, list, block}) {
    inputs = Object.create(null)
    session ??= createCompilerSession(read, binary, (path, present) => {
      if (!present) inputs[resolve(path)] = null
    })
    if (block) inputs[entry] = hash(block.source)
    const [wat, tests] = JSON.parse(block
      ? session.test_block(file, block.source, list)
      : session.tests(file, list))
    if (block && !tests.length) return {tests, module: null}
    const bytes = list || !tests.length ? null :
      execFileSync('wasm-tools', ['parse', '-'], {input: wat, stdio: 'pipe', maxBuffer: 256 * 1024 * 1024})
    const module = bytes ? new WebAssembly.Module(bytes) : null
    save(path, {compiler, inputs, tests, wasm: bytes?.toString('base64') ?? null})
    return {tests, module}
  }
  return job => {
    try { return standalone ? standaloneSuite(standalone, job) : compile(job) }
    catch (error) { return {error: error.message} }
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

// A worker claims the next miss as soon as it is free.
// Resolve each position separately so an early test need not wait for a later file.
function startWorker(data) {
  const worker = new Worker(new URL('./test-worker.mjs', import.meta.url), {workerData: data})
  let active, failure, queue
  function next() {
    if (!queue.length) return
    if (failure) {
      for (const task of queue.splice(0)) task.finish({failure})
      return
    }
    active = queue.shift()
    worker.postMessage(active.job)
  }
  function fail(error) {
    failure = error
    if (active) complete({failure})
  }
  function complete(result) {
    const {finish} = active
    active = undefined
    finish(result)
    next()
  }
  worker.on('error', fail)
  worker.on('exit', code => fail(new Error('Test compiler worker exited with status ' + code)))
  worker.on('message', complete)
  return {
    drain(tasks) { queue = tasks; next() },
    stop: () => worker.terminate(),
  }
}

/**
 * Compiles test entries with bounded parallelism and reuses cached results.
 * @yields Individual results in input order.
 */
export async function* compileTests(entries, list, jobs, standalone) {
  const binary = standalone ? null : compilerBinary()
  const compiler = hash(standalone ? readFileSync(standalone.compiler) : binary)
  if (standalone) standalone = {...standalone, digest: compiler}
  const workers = []
  let shared, serial
  try {
    for (const batch of batches(entries, jobs === 1 ? 1 : 32)) {
      const queue = []
      for (const item of batch) {
        if (item.error !== undefined) continue
        const {file, block} = item
        const entry = resolve(file)
        let layout
        if (standalone) {
          try { layout = sourceLayout(entry, standalone.workspace) }
          catch (error) { item.error = error.message; continue }
        }
        const key = block ? entry + '\0' + block.index : entry
        const path = join(cacheDir, hash(standalone ? 'standalone\0' + key : key) + '.json')
        item.result = cached(path, entry, compiler, list, block, layout)
        if (!item.result) {
          Object.assign(item, {entry, path, list, layout})
          queue.push(item)
        }
      }
      if (queue.length === 1 && !workers.length) {
        serial ??= suiteCompiler({binary, compiler, standalone})
        queue[0].result = serial(queue[0])
      } else if (queue.length) {
        shared ??= standalone ? {standalone} : {binary: compilerModule(binary), compiler}
        while (workers.length < Math.min(jobs, queue.length)) workers.push(startWorker(shared))
        const tasks = []
        for (const item of queue) {
          const job = {...item}
          item.result = new Promise(finish => tasks.push({job, finish}))
        }
        for (const worker of workers) worker.drain(tasks)
      }
      for (const item of batch) {
        const result = await item.result
        if (result?.failure) throw result.failure
        yield {file: item.file, error: item.error, result}
      }
    }
  } finally {
    await Promise.all(workers.map(worker => worker.stop()))
  }
}
