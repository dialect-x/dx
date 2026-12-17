import {spawn} from 'node:child_process'
import {statSync} from 'node:fs'
import {createInterface} from 'node:readline'
import {compilerFeatures, compilerArgs, definitionMatches, definitionPath, sourceDiagnostic, sourceLayout, standard} from './standalone.mjs'

function start(args, key) {
  const child = spawn('wasmtime', args)
  const lines = createInterface({input: child.stdout})[Symbol.asyncIterator]()
  let diagnostic = ''
  child.stderr.setEncoding('utf8').on('data', chunk => { diagnostic += chunk })
  child.on('error', error => { diagnostic = error.message })
  child.stdin.on('error', error => { diagnostic ||= error.message })
  const closed = new Promise(resolve => child.once('close', resolve))
  return {
    key,
    close() { child.stdin.end() },
    async request(line) {
      child.stdin.write(line + '\n')
      const {value, done} = await lines.next()
      if (done) {
        await closed
        throw new Error(diagnostic.trimEnd() || 'Standalone compiler exited before replying')
      }
      return JSON.parse(value)
    },
  }
}

/** Keeps a compiler alive while the entry and its WASI directory grants stay the same. */
export function standaloneSession(compiler, entry, workspace) {
  let worker
  function close() {
    worker?.close()
    worker = undefined
  }
  return {
    close,
    check(position) {
      if (position?.selector !== undefined) return request(position.kind + ' --select ' + position.selector)
      if (position?.offsets) return request(position.kind + ' --offsets ' + position.offsets.join(' '))
      if (position?.offset !== undefined) return request(`${position.kind} --offset ${position.offset}`)
      return request(position ? [position.kind, position.line, position.column].join(' ') : 'check')
    },
    // Keep the JSON payload intact for the compiler's string decoder.
    checkSource(payload) {
      if (/[\r\n]/.test(payload)) throw new Error('Expected a single request line')
      return request('check-source ' + payload)
    },
    rename(args) {
      if (/[\r\n]/.test(args)) throw new Error('Expected a single request line')
      return request('rename ' + args)
    },
    bindings() { return request('bindings') },
    calls(locals) { return request(locals ? 'calls --bindings' : 'calls') },
    effects(names) { return request('effects ' + names.join(' ')) },
    build(module) { return request(module ? 'module' : 'build') },
  }

  async function request(line) {
    try {
      const layout = sourceLayout(entry, workspace)
      const args = compilerArgs(compiler, layout, 'session')
      // A directory replaced at the same path needs a new WASI descriptor.
      const identity = [layout.root, standard].map(dir => {
        const {dev, ino} = statSync(dir, {bigint: true})
        return String(dev) + ':' + ino
      })
      const key = JSON.stringify([args, identity])
      if (worker?.key !== key) {
        close()
        worker = start(args, key)
      }
      const reply = await worker.request(line)
      if ((line === 'build' || line === 'module') && reply.ok) {
        reply.sources = reply.sources.map(file => definitionPath(file, layout))
      }
      if (reply.diagnostic) reply.diagnostic = sourceDiagnostic(reply.diagnostic, layout)
      if (reply.definition) reply.definition = definitionPath(reply.definition, layout)
      if (reply.definitions) reply.definitions = reply.definitions.map(path => path && definitionPath(path, layout))
      if (reply.matches) reply.matches = definitionMatches(reply.matches, layout)
      return reply
    } catch (error) {
      close()
      return {ok: false, diagnostic: error.message}
    }
  }
}

/** Checks a single standard namespace before serializing the session request. */
export function validEvaluationImport(name) {
  return /^std\/[a-z][a-z0-9-]*$/.test(name)
}

/** Opens only the bundled standard directory when the expression requests imports. */
export function evaluationSession(compiler, imports = []) {
  const args = ['run', '-W', compilerFeatures]
  let selection = ''
  if (imports.length) {
    if (standard.includes('::')) throw new Error('Unsupported WASI directory name containing ::')
    if (!imports.every(validEvaluationImport)) throw new Error('Invalid evaluation import')
    args.push('--dir', standard + '::std')
    selection = '--import ' + imports.join(',') + ' '
  }
  args.push(compiler)
  if (imports.length) args.push('--std')
  const worker = start([...args, '--entry', 'eval.dx', 'session'])
  return {
    close: worker.close,
    compile(expression) { return worker.request('eval ' + selection + JSON.stringify(expression)) },
    type(expression) { return worker.request('eval --type ' + selection + JSON.stringify(expression)) },
  }
}
