import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, realpathSync, rmdirSync, statSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, dirname, join, relative, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {cachedWasm, saveRun} from './standalone-cache.mjs'

export const standard = fileURLToPath(new URL('../std', import.meta.url))

/** Extracts the optional compiler argument before a tool parses its own flags. */
export function takeCompiler(args) {
  if (args[0] !== '--compiler') return null
  const [, path] = args.splice(0, 2)
  if (!path) throw new Error('--compiler requires FILE.wasm')
  return resolve(path)
}

/** Parses a compiler flag and skips checkout selection for a standalone help request. */
export async function takeCommandCompiler(args) {
  const selected = takeCompiler(args)
  if (selected || (args.length === 1 && ['-h', '--help'].includes(args[0]))) return selected
  return checkoutCompiler()
}

/** Selects the checkout compiler or exits after reporting a rebuild failure. */
export async function checkoutCompiler() {
  try {
    const {localCompiler} = await import('./local-compiler.mjs')
    return localCompiler()
  } catch (error) {
    // Flush the entire diagnostic even when stderr is a pipe.
    await new Promise(resolve => process.stderr.write(error.message + '\n', resolve))
    process.exit(1)
  }
}

/** Resolves a compiler workspace independently of the script's runtime grants. */
export function sourceLayout(entry, workspace) {
  const dir = realpathSync(dirname(resolve(entry)))
  const root = workspace ? realpathSync(workspace) : dir
  const prefix = relative(root, dir)
  if (prefix === '..' || prefix.startsWith('../')) throw new Error('Expected an entry inside the granted workspace')
  const library = !!statSync(join(dir, 'dx.lib'), {throwIfNoEntry: false})
  // Preserve the standard namespace only for an entry in this installation's own library.
  if (!library && dir === realpathSync(standard)) return {root: dir, file: join('std', basename(entry)), library}
  // A loose script needs only its own directory even when a suite spans many projects.
  return library ? {root, file: join(prefix, basename(entry)), library} : {root: dir, file: basename(entry), library}
}

/** Runs a synchronous source query with an isolated import root for piped input. */
export function withSourceLayout(entry, workspace, query, emptyRoot) {
  if (entry !== '-') return query(sourceLayout(entry, workspace))
  // The compiler expects two preopens even when only standard imports are available.
  const scratch = workspace || emptyRoot ? null : mkdtempSync(join(tmpdir(), 'dx-stdin-'))
  try {
    const root = realpathSync(workspace || emptyRoot || scratch)
    return query({stdin: true, root, file: '<stdin>'})
  } finally {
    if (scratch) rmdirSync(scratch)
  }
}

/** Resolves a definition relative to the same grants used to read its source. */
export function definitionPath(answer, layout) {
  if (layout.stdin && answer.startsWith('<stdin>:')) return answer
  return resolve(answer.startsWith('std/') ? dirname(standard) : layout.root, answer)
}

/** Resolves the file in a source diagnostic without rewriting any quoted message text. */
export function sourceDiagnostic(message, layout) {
  if (layout.stdin && message.startsWith('<stdin>:')) return message
  if (message.startsWith(layout.file + ':') && /^:\d+:\d+: /.test(message.slice(layout.file.length))) {
    return definitionPath(layout.file, layout) + message.slice(layout.file.length)
  }
  return message.replace(/^([^\r\n]+?\.dx)(?=:\d+:\d+: )/, file => definitionPath(file, layout))
}

/** Selects the Wasm features required by the standalone compiler. */
export const compilerFeatures = 'gc=y,function-references=y,tail-call=y,exceptions=y'

const heapSize = mib => 'gc-heap-initial-size=' + mib * 1024 * 1024
/** Bounds the initial compiler heap for lightweight test workers, build sessions and expression evaluation. */
export const workerHeap = heapSize(32)
const checkerHeap = heapSize(64)
const projectHeap = heapSize(128)
const compilerCheckHeap = heapSize(256)
/** Reserves room for the full compiler graph during bootstrap and compiler suite compilation. */
export const bootstrapHeap = heapSize(512)
const compilerDir = fileURLToPath(new URL('../compiler', import.meta.url))
const bootstrapEntries = new Set(['lookup.dx', 'adapter.dx'].map(name => join(compilerDir, name)))

/** Identifies compiler suites that need a dedicated process with a larger WasmGC heap. */
export function compilerSuite(entry) {
  return dirname(entry) === compilerDir && entry.endsWith('.test.dx')
}

// A resident checker retains the checked graph while collecting bindings and references.
function sessionHeap(entry, names) {
  if (names[0] !== 'check') return workerHeap
  if (compilerSuite(entry)) return bootstrapHeap
  return dirname(entry) === compilerDir ? compilerCheckHeap : checkerHeap
}

/** Builds the Wasmtime arguments shared by one-shot and resident invocations. */
export function compilerArgs(compiler, layout, query, names = [], {block, heap, lowMemory} = {}) {
  const {root, file, library} = layout
  if (root.includes('::') || standard.includes('::')) throw new Error('Unsupported WASI directory name containing ::')
  const entry = join(root, file)
  const bootstrap = bootstrapEntries.has(entry) &&
    (query === 'check' || query === 'check-source' || query === 'session' || query === 'mapped-build' ||
      /^(?:build|module)(?:-inputs)?$/.test(query))
  const tests = query === 'tests' || query === 'test-list'
  const large = bootstrap || (tests && !block && compilerSuite(entry))
  // Emitting a test module can require the same graph as a standalone build.
  const small = tests && (block || query === 'test-list' || lowMemory)
  const initial = large ? bootstrapHeap : small ? workerHeap : query === 'session' ? sessionHeap(entry, names) : projectHeap
  return ['run', '-W', compilerFeatures, '-O', heap ?? initial,
    '--dir', root + '::.', '--dir', standard + '::std', resolve(compiler),
    '--std-preopen', ...(layout.stdin ? [] : ['--entry', file]), ...(library ? ['--library'] : []), ...(block ? ['--test-block'] : []), query, ...names]
}

/**
 * Runs a trusted compiler with independent source and standard library directories.
 * @returns The compiler output, consuming stdin only for an explicit source stream.
 */
export function compileStandalone(compiler, entry, query, {block, source, names = [], layout = sourceLayout(entry)} = {}) {
  try {
    return execFileSync('wasmtime', compilerArgs(compiler, layout, query, names, {block}),
      {input: source ?? block?.source, stdio: layout.stdin && source === undefined ? ['inherit', 'pipe', 'pipe'] : 'pipe', maxBuffer: 256 * 1024 * 1024})
  } catch (error) {
    throw new Error(error.stderr?.toString().trimEnd() || error.message)
  }
}

function cached(compiler, entry, layout, query, names = []) {
  return cachedWasm(compiler, entry, layout, query, names, name => definitionPath(name, layout),
    seed => compileStandalone(seed, entry, query + '-inputs', {layout, names}))
}

/** Returns the compiled bytes and input digests of a command. */
export function commandSnapshot(compiler, entry, layout = sourceLayout(entry)) {
  return cached(compiler, entry, layout, 'build')
}

/** Compiles a tool with its declared exports or an ordered list of requested functions. */
export function toolModule(compiler, entry, names) {
  const query = names === undefined ? 'module' : 'emit'
  return new WebAssembly.Module(cached(compiler, entry, sourceLayout(entry), query, names).bytes)
}

/** Validates a private build artifact with the target engine when Node lacks a Wasm proposal. */
export function validateWithWasmtime(path, bytes) {
  // Wasmtime also accepts text and components, while the compiler must return a core binary.
  if (!bytes.subarray(0, 8).equals(Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]))) {
    throw new Error('Invalid standalone Wasm output')
  }
  // Both build paths use a fresh temporary directory and remove the compiled file with it.
  try {
    execFileSync('wasmtime', ['compile', '-O', 'opt-level=0',
      '-W', 'gc=y,function-references=y,tail-call=y,exceptions=y,wide-arithmetic=y,custom-page-sizes=y,threads=y,shared-memory=y',
      ...(process.platform === 'darwin' && process.arch === 'arm64' ? [] : ['-W', 'stack-switching=y']),
      '-o', path + '.cwasm', path], {stdio: 'pipe'})
  } catch (error) {
    // Wasmtime can validate recursive continuation layouts that it cannot execute yet.
    const reason = error.stderr?.toString() ?? ''
    if (!reason.includes('Stack switching feature not compatible with GC') &&
        !reason.includes('stack switching is disabled')) throw error
    try {
      execFileSync('wasm-tools', ['validate', '--features', 'stack-switching', '-'], {input: bytes, stdio: 'pipe'})
    } catch (validation) {
      if (validation.code === 'ENOENT') throw error
      throw validation
    }
  }
}

// Only inspect a core binary after validation.
// A command can request a capability after a memory whose limits Node rejects.
function functionImports(bytes) {
  let at = 8
  function unsigned() {
    let value = 0
    for (let shift = 0; shift < 35 && at < bytes.length; shift += 7) {
      const byte = bytes[at++]
      value += (byte & 127) * 2 ** shift
      if (byte < 128) return value
    }
    throw new Error('Invalid unsigned Wasm integer')
  }
  function label() {
    const length = unsigned()
    const start = at
    at += length
    return bytes.toString('utf8', start, at)
  }
  function skipInteger() {
    // A memory64 limit can exceed JavaScript's exact integer range.
    while (at < bytes.length) if (bytes[at++] < 128) return
    throw new Error('Truncated Wasm integer')
  }
  function valueType() {
    const type = bytes[at++]
    if (type === 0x63 || type === 0x64) skipInteger()
  }
  function limits() {
    const flags = unsigned()
    skipInteger()
    if (flags & 1) skipInteger()
    if (flags & 8) skipInteger()
  }
  const imports = []
  while (at < bytes.length) {
    const id = bytes[at++]
    const size = unsigned()
    if (id === 2) {
      const count = unsigned()
      for (let i = 0; i < count; i++) {
        const module = label()
        const name = label()
        switch (bytes[at++]) {
          case 0:
            skipInteger()
            imports.push({module, name})
            break
          case 1:
            valueType()
            limits()
            break
          case 2:
            limits()
            break
          case 3:
            valueType()
            at++ // Mutability.
            break
          case 4:
            at++ // Tag attribute.
            skipInteger()
            break
          default:
            throw new Error('Unknown Wasm import kind')
        }
      }
      break
    }
    if (id > 2) break
    at += size
  }
  return imports
}

function commandImports(bytes, path) {
  try {
    return WebAssembly.Module.imports(new WebAssembly.Module(bytes)).filter(item => item.kind === 'function')
  } catch (error) {
    if (!(error instanceof WebAssembly.CompileError)) throw error
    validateWithWasmtime(path, bytes)
    return functionImports(bytes)
  }
}

/** Prints a validated binary to a private build directory. */
export function printWat(binary, output) {
  try {
    execFileSync('wasm-tools', ['print', '--name-unnamed', binary, '-o', output], {stdio: 'pipe'})
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Standalone --format wat requires wasm-tools on PATH.')
    throw error
  }
}

async function mapCommand(compiler, layout, binary, positions, destination, frames) {
  const {sourceMap} = await import('./source-map.mjs')
  const reader = toolModule(compiler, fileURLToPath(new URL('./source-map.dx', import.meta.url)))
  sourceMap(reader, binary, positions, name => definitionPath(name, layout), destination, frames)
}

/** Checks or builds one entry with the already selected compiler. */
export async function runStandalone(compiler, destination, workspace, entry, output, format, option, checkout) {
  let layout
  try {
    // Module builds already have a private empty directory until the compiler returns.
    await withSourceLayout(entry, workspace, run, output && dirname(output))
  } catch (error) {
    const message = error.stderr?.toString().trimEnd() || error.message
    console.error(layout ? sourceDiagnostic(message, layout) : message)
    process.exitCode = 1
  }
  async function run(source) {
    layout = source
    const mapped = option === '--source-map'
    if (!output) {
      compileStandalone(compiler, entry, 'check', {layout})
      return
    }
    const snapshot = !layout.stdin && !mapped && cached(compiler, entry, layout, option === '--module' ? 'module' : 'build')
    const record = mapped && JSON.parse(compileStandalone(compiler, entry, 'mapped-build', {layout}))
    const bytes = layout.stdin ? compileStandalone(compiler, entry, 'module', {layout})
      : mapped ? Buffer.from(record.wasm, 'base64') : snapshot.bytes
    writeFileSync(output, bytes, {flag: 'wx'})
    const imports = commandImports(bytes, output)
    if (mapped) {
      const {positions} = record
      // Builds publish both artifacts here while runs defer mapping until a trap.
      if (destination) await mapCommand(compiler, layout, bytes, positions, destination)
      else writeFileSync(join(dirname(output), 'mapping.json'), JSON.stringify({compiler, layout, positions}), {flag: 'wx'})
    }
    if (format === 'wat') printWat(output, join(dirname(output), 'command.wat'))
    const needs = (module, name) => imports.some(i => i.module === module && i.name === name)
    const flags = [needs('wasi:clocks/monotonic-clock@0.2.0', 'now'), needs('dx_process_v1', 'run'),
      imports.some(i => i.module === 'dx_tcp_v1')]
    if (format === 'run' && snapshot && !flags.some(Boolean)) {
      saveRun(compiler, layout, snapshot, checkout, name =>
        name.startsWith('compiler/') ? resolve(compilerDir, '..', name) : definitionPath(name, layout))
    }
    console.log(...flags)
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  if (args.length === 2 && args[0] === '--trace') {
    const work = args[1]
    const {compiler, layout, positions} = JSON.parse(readFileSync(join(work, 'mapping.json')))
    await mapCommand(compiler, layout, readFileSync(join(work, 'command.wasm')), positions, null, join(work, 'frames'))
  } else await runStandalone(...args)
}
