// Cache the compiled suite and source locations together.
// Never cache results.
import {execFileSync} from 'node:child_process'
import {createHash, randomUUID} from 'node:crypto'
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {join, relative, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Worker} from 'node:worker_threads'
import {readFile} from './check-source.mjs'
import {compilerBinary, compilerModule, createCompilerSession} from './compiler-session.mjs'

const cacheDir = fileURLToPath(new URL('../_build/dx-tests-v1/', import.meta.url))
const hash = data => createHash('sha256').update(data).digest('hex')
const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})

function cached(path, entry, compiler, list, block) {
  try {
    const {digest, suite} = JSON.parse(readFileSync(path, 'utf8'))
    if (suite.compiler !== compiler || !Object.hasOwn(suite.inputs, entry) ||
        (!list && suite.wasm === null) || hash(JSON.stringify(suite)) !== digest) return
    for (const [file, expected] of Object.entries(suite.inputs)) {
      if (expected === null ? existsSync(file) : hash(file === entry && block ? block.source : readFileSync(file)) !== expected) return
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

// The compiler records UTF-16 expression ranges in function export order.
// Report columns in Unicode scalars and treat CRLF as a single line break.
function standaloneSuite(compiler, {file, block, entry}) {
  const path = relative(process.cwd(), entry)
  if (path.startsWith('../')) throw new Error('Test file is outside the working directory')
  const source = block?.source ?? readFile(file)
  let bytes
  try {
    bytes = execFileSync('wasmtime', ['run', '-W', 'gc=y,function-references=y,tail-call=y,exceptions=y',
      '--dir', '.', compiler, '--std', '--entry', path, ...(block ? ['--test-block'] : []), 'tests'],
      {input: block?.source, stdio: 'pipe', maxBuffer: 256 * 1024 * 1024})
  } catch (error) {
    throw new Error(error.stderr?.toString().trimEnd() || error.message)
  }
  const module = new WebAssembly.Module(bytes)
  const exports = WebAssembly.Module.exports(module).filter(e => e.kind === 'function' && e.name.startsWith('dx.test:'))
  const sections = WebAssembly.Module.customSections(module, 'dx.tests')
  if (sections.length !== 1 || sections[0].byteLength !== exports.length * 8) {
    throw new Error('Invalid dx.tests section')
  }
  const ranges = new DataView(sections[0])
  let offset = 0, line = 1, column = 1
  const tests = exports.map(({name}, i) => {
    const start = ranges.getUint32(i * 8, true)
    const end = ranges.getUint32(i * 8 + 4, true)
    if (start < offset || end <= start || end > source.length) throw new Error('Invalid test range')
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
  return {module, tests}
}

/**
 * Use to reuse a compiler session across test suites.
 * Return a compilation function that tracks input hashes for cache validation.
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
 * Use to compile test entries with bounded parallelism.
 * Reuse cached results and yield individual results in input order.
 */
export async function* compileTests(entries, list, jobs, standalone) {
  const binary = standalone ? null : compilerBinary()
  const compiler = standalone ? null : hash(binary)
  const workers = []
  let shared, serial
  try {
    for (const batch of batches(entries, jobs === 1 ? 1 : 32)) {
      const queue = []
      for (const item of batch) {
        if (item.error !== undefined) continue
        const {file, block} = item
        const entry = resolve(file)
        // Standalone test modules do not report the dependency hashes needed by the cache.
        if (standalone) {
          item.entry = entry
          queue.push(item)
          continue
        }
        const key = block ? entry + '\0' + block.index : entry
        const path = join(cacheDir, hash(key) + '.json')
        item.result = cached(path, entry, compiler, list, block)
        if (!item.result) {
          Object.assign(item, {entry, path, list})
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
