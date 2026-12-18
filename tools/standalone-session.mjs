import {spawn} from 'node:child_process'
import {lstatSync, statSync} from 'node:fs'
import {dirname, resolve} from 'node:path'
import {compilerFeatures, compilerArgs, definitionPath, sourceDiagnostic, sourceLayout, standard, workerHeap} from './standalone.mjs'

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

/**
 * Runs a standalone compiler session with fixed grants and one JSON reply per request.
 * Accepts an optional observer for the original reply line before decoding.
 */
export function compilerSession(args) {
  const child = spawn('wasmtime', args)
  const lines = protocolLines(child.stdout)
  let diagnostic = ''
  let failure
  const record = error => { failure ??= error }
  child.stderr.setEncoding('utf8').on('data', chunk => { diagnostic += chunk })
  child.on('error', record)
  child.stdin.on('error', record)
  const closed = new Promise(resolve => child.once('close', (code, signal) => resolve({code, signal})))
  const close = () => child.stdin.end()
  async function exchange(line) {
    if (/[\r\n]/.test(line)) throw new Error('Expected a single request line')
    child.stdin.write(line + '\n')
    const {value, done} = await lines.next()
    if (done) {
      await closed
      throw new Error(diagnostic.trimEnd() || failure?.message || 'Standalone compiler exited before replying')
    }
    return value
  }
  return {
    close,
    exchange,
    async finish() {
      close()
      const {code, signal} = await closed
      if (failure) throw failure
      if (code !== 0) throw new Error(diagnostic.trimEnd() || 'Standalone compiler exited with ' + (signal ?? code))
    },
    async request(line, observe) {
      const value = await exchange(line)
      observe?.(value)
      return JSON.parse(value)
    },
  }
}

/** Resolves diagnostic and build paths using the original directory grants. */
export function displaySessionReply(line, reply, layout) {
  if ((line === 'build' || line === 'module') && reply.ok) {
    reply.sources = reply.sources.map(file => definitionPath(file, layout))
  }
  if (reply.diagnostic) reply.diagnostic = sourceDiagnostic(reply.diagnostic, layout)
  return reply
}

// Size the checker only at startup so a later edit never discards a live snapshot.
// Leave unreadable or missing files to the compiler, which can still check an unsaved revision.
function checkerOptions(entry, request) {
  const lowMemory = process.availableMemory() < 2 ** 30
  let inputBytes = Buffer.byteLength(request)
  try {
    const file = lstatSync(resolve(entry), {throwIfNoEntry: false})
    if (file?.isFile()) inputBytes = Math.max(inputBytes, file.size)
  } catch {}
  return {inputBytes, lowMemory}
}

/** Keeps a compiler alive while the entry and its WASI directory grants stay the same. */
export function standaloneSession(compiler, entry, workspace, {checker = false} = {}) {
  let worker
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

  async function request(line, encoded = false) {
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
        const names = checker ? ['check', layout.root, dirname(standard)] : []
        const args = compilerArgs(compiler, layout, 'session', names, checker ? checkerOptions(entry, line) : {})
        worker = {key, ...compilerSession(args)}
      }
      const value = await worker.exchange(line)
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
