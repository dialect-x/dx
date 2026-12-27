import {spawn} from 'node:child_process'
import {readFileSync, statSync} from 'node:fs'
import {hash} from './artifact.mjs'
import {cachedCompilation, stageCompiler} from './standalone-cache.mjs'
import {dirname, resolve} from 'node:path'
import {answerScalar, checkGrants, compilerFeatures, compilerArgs, definitionPath, sourceDiagnostic, sourceLayout, standard, workerHeap} from './standalone.mjs'

/** Reads UTF-8 requests and replies separated only by LF, CRLF or CR. */
export async function* protocolLines(input) {
  let tail = '', afterCR = false
  for await (let chunk of input.setEncoding('utf8')) {
    if (!chunk.length) continue
    // A CR ends a request immediately even when its optional LF arrives later.
    if (afterCR && chunk.startsWith('\n')) chunk = chunk.slice(1)
    afterCR = chunk.endsWith('\r')
    const lines = chunk.split(/\r\n?|\n/)
    lines[0] = tail + lines[0]
    tail = lines.pop()
    for (const line of lines) yield line
  }
  if (tail) yield tail
}

// Private builder replies mix LF-terminated diagnostics and scalar requests with binary frames.
// Consume each body by byte count even when it includes newlines or spans many pipe buffers.
async function* publicationReplies(input) {
  let parts = [], size = 0, frame
  for await (let chunk of input) {
    while (chunk.length) {
      const end = frame ? frame.total - size : chunk.indexOf(10)
      if (end < 0 || end >= chunk.length) {
        parts.push(chunk)
        size += chunk.length
        break
      }
      if (chunk[end] !== 10) throw new Error('Invalid build reply terminator')
      const last = chunk.subarray(0, end)
      const bytes = size ? Buffer.concat([...parts, last], size + end) : last
      parts = []
      size = 0
      chunk = chunk.subarray(end + 1)
      if (frame) {
        const sources = bytes.toString('utf8', 0, frame.names).split('\0')
        if (sources.some(path => !path.startsWith('/'))) throw new Error('Invalid build source path')
        yield {ok: true, sources, bytes: bytes.subarray(frame.names)}
        frame = undefined
      } else {
        const line = bytes.toString()
        if (!line.startsWith('DXBUILD1 ')) {
          yield line
          continue
        }
        const match = /^DXBUILD1 ([1-9]\d*) ([1-9]\d*)$/.exec(line)
        if (!match) throw new Error('Invalid build reply header')
        const names = Number(match[1]), total = names + Number(match[2])
        if (total > 2147483647) throw new Error('Oversized build reply')
        frame = {names, total}
      }
    }
  }
  if (size || frame) throw new Error('Incomplete build reply')
}

/**
 * Runs a standalone compiler session with fixed grants and JSON or binary publication replies.
 * Accepts an optional observer for the original reply line before decoding.
 */
export function compilerSession(args, publish = false) {
  const child = spawn('wasmtime', args)
  const lines = publish ? publicationReplies(child.stdout) : protocolLines(child.stdout)
  let diagnostic = ''
  let failure
  const record = error => { failure ??= error }
  child.stderr.setEncoding('utf8').on('data', chunk => { diagnostic += chunk })
  child.on('error', record)
  child.stdin.on('error', record)
  const closed = new Promise(resolve => child.once('close', (code, signal) => resolve({code, signal})))
  const close = () => child.stdin.end()
  // A pipelined write can hit a closed pipe after the compiler has explained its failure.
  function exitError(fallback) {
    const message = diagnostic.trimEnd()
    return message ? new Error(message) : failure ?? new Error(fallback)
  }
  async function exchange(line) {
    if (/[\r\n]/.test(line)) throw new Error('Expected a single request line')
    child.stdin.write(line + '\n')
    const {value, done} = await lines.next()
    if (done) {
      await closed
      throw exitError('Standalone compiler exited before replying')
    }
    return value
  }
  return {
    close,
    exchange,
    async finish() {
      close()
      const {code, signal} = await closed
      if (code !== 0) throw exitError('Standalone compiler exited with ' + (signal ?? code))
      if (failure) throw failure
    },
    async request(line, observe) {
      const value = await exchange(line)
      observe?.(value)
      return JSON.parse(value)
    },
  }
}

/** Lets a tool select later modules, sharing a compiler only when its cache misses. */
export async function withToolModules(compiler, heap, run) {
  const bytes = readFileSync(compiler)
  const snapshot = {bytes, digest: hash(bytes)}
  let grant, stage, session
  async function load(entry) {
    const layout = sourceLayout(entry)
    checkGrants(layout.root)
    grant ??= layout
    if (layout.root !== grant.root || layout.library !== grant.library) {
      throw new Error('Tool modules must share the same directory grants')
    }
    const record = cachedCompilation(compiler, entry, {...layout, standard}, 'module', [],
      name => definitionPath(name, layout), null, snapshot)
    if (!record.accept) return new WebAssembly.Module(record.bytes)
    if (!session) {
      stage = stageCompiler(compiler, bytes)
      session = compilerSession(compilerArgs(stage.seed, layout, 'module-inputs', ['--', '--stream'], {heap}))
    }
    const report = await session.exchange('entry ' + layout.file).catch(stage.fail)
    return new WebAssembly.Module(record.accept(report).bytes)
  }
  try {
    return await run(load)
  } finally {
    try {
      await session?.finish().catch(stage.fail)
    } finally {
      stage?.close()
    }
  }
}

function testRequest(line) {
  return line === 'tests' || line.startsWith('tests --filter ')
}

/** Resolves diagnostic and build paths using the original directory grants. */
export function displaySessionReply(line, reply, layout) {
  if ((line === 'build' || line === 'module') && reply.ok) {
    reply.sources = reply.sources.map(file => definitionPath(file, layout))
  }
  // A test group uses the compiler's relative names on both fresh and resident errors.
  if (reply.diagnostic && line !== 'test-list' && !testRequest(line)) reply.diagnostic = sourceDiagnostic(reply.diagnostic, layout)
  return reply
}

/** Keeps a compiler alive while the entry and its WASI directory grants stay the same. */
export function standaloneSession(compiler, entry, workspace, {checker = false, builder = false, heap} = {}) {
  let worker
  let ready = Promise.resolve()
  function close() {
    worker?.close()
    worker = undefined
  }
  return {
    close,
    request,
    requestLine(line) { return request(line, true) },
    check() { return request('check') },
    build(module) { return request(module ? 'module' : 'build') },
  }

  // A build can exchange several private replies before the next public request.
  function request(line, encoded = false) {
    if (checker) return run(line, encoded)
    const result = ready.then(() => run(line, encoded))
    ready = result.then(() => {}, () => {})
    return result
  }

  async function run(line, encoded) {
    let reply
    try {
      const layout = sourceLayout(entry, workspace)
      // A directory replaced at the same path needs a new WASI descriptor.
      const identity = [layout.root, standard].map(dir => {
        const {dev, ino} = statSync(dir, {bigint: true})
        return String(dev) + ':' + ino
      })
      const key = JSON.stringify([resolve(compiler), layout, identity])
      if (worker?.key !== key) {
        close()
        const names = checker || builder ? [checker ? 'check' : 'publish', layout.root, dirname(standard)] : []
        const options = checker ? {inputBytes: Buffer.byteLength(line)} : {builder, heap, scalar: 'session'}
        const args = compilerArgs(compiler, layout, 'session', names, options)
        worker = {key, ...compilerSession(args, builder)}
      }
      let value = await worker.exchange(line)
      const scalar = () => typeof value === 'string' && value.startsWith('DXSCALAR1 ')
      if (!checker && (builder || line === 'build' || line === 'module' || testRequest(line)) && scalar()) {
        const answers = []
        do {
          const {answer} = answerScalar(value, answers)
          value = await worker.exchange(JSON.stringify(answer))
        } while (scalar())
      }
      if (builder && typeof value !== 'string') return value
      // Successful check replies already contain display paths and can pass through unchanged.
      if (checker && encoded && value.startsWith('{"ok":true')) return value
      reply = displaySessionReply(line, JSON.parse(value), layout)
    } catch (error) {
      close()
      reply = {ok: false, diagnostic: error.message}
    }
    return encoded ? JSON.stringify(reply) : reply
  }
}

/** Checks a single standard namespace before serializing the session request. */
export function validEvaluationImport(name) {
  return /^std\/[a-z][a-z0-9-]*$/.test(name)
}

/** Opens only the bundled standard directory when the expression requests imports. */
export function evaluationSession(compiler, imports = []) {
  const args = ['run', '-W', compilerFeatures, '-O', workerHeap]
  let selection = ''
  if (imports.length) {
    if (standard.includes('::')) throw new Error('Unsupported WASI directory name containing ::')
    if (!imports.every(validEvaluationImport)) throw new Error('Invalid evaluation import')
    args.push('--dir', standard + '::std')
    selection = '--import ' + imports.join(',') + ' '
  }
  args.push(compiler)
  if (imports.length) args.push('--std')
  const worker = compilerSession([...args, '--entry', 'eval.dx', 'session'])
  return {
    close: worker.close,
    compile(expression) { return worker.request('eval ' + selection + JSON.stringify(expression)) },
    type(expression) { return worker.request('eval --type ' + selection + JSON.stringify(expression)) },
  }
}
