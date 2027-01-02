import {execFileSync} from 'node:child_process'
import {chmodSync, lstatSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, dirname, join, relative, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {cachedCompilation, saveProof} from './standalone-cache.mjs'
import {evaluateScalar} from './compile-evaluator.mjs'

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

// Keep the path reported by the component-by-component resolver when a directory is missing.
function sourceDirectory(path) {
  try { return realpathSync.native(path) }
  catch { return realpathSync(path) }
}

/** Resolves a compiler workspace independently of the script's runtime grants. */
export function sourceLayout(entry, workspace, owner) {
  const dir = sourceDirectory(dirname(resolve(entry)))
  // The platform resolves workspace links before parent components on every supported Node version.
  const root = workspace ? realpathSync.native(workspace) : owner || dir
  if (owner) {
    const libraryRoot = relative(root, owner) || '.'
    const file = relative(root, join(dir, basename(entry)))
    if (libraryRoot === '..' || libraryRoot.startsWith('../') ||
        (libraryRoot === '.' ? file.startsWith('../') : !file.startsWith(libraryRoot + '/'))) {
      throw new Error('Expected an entry inside the granted package')
    }
    return {root, file, library: true, libraryRoot}
  }
  const prefix = relative(root, dir)
  if (prefix === '..' || prefix.startsWith('../')) throw new Error('Expected an entry inside the granted workspace')
  const library = !!statSync(join(dir, 'lib.dx'), {throwIfNoEntry: false})
  // Preserve the standard namespace only for an entry in this installation's own library.
  if (!library && dir === sourceDirectory(standard)) return {root: dir, file: join('std', basename(entry)), library}
  // A loose script needs only its own directory even when a suite spans many projects.
  return library ? {root, file: join(prefix, basename(entry)), library} : {root: dir, file: basename(entry), library}
}

/** Runs a synchronous source query with an isolated import root for piped input. */
export function withSourceLayout(entry, workspace, query, emptyRoot, owner) {
  if (entry !== '-') return query(sourceLayout(entry, workspace, owner))
  // The compiler expects two preopens even when only standard imports are available.
  const scratch = workspace || emptyRoot ? null : mkdtempSync(join(tmpdir(), 'dx-stdin-'))
  try {
    const root = workspace ? realpathSync.native(workspace) : realpathSync(emptyRoot || scratch)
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

/** Locates the entry under its resolved directory grant while leaving the final path component intact. */
export function entryPath(layout) {
  return layout.library ? join(layout.root, layout.file) : definitionPath(layout.file, layout)
}

/** Resolves the file in a source diagnostic without rewriting any quoted message text. */
export function sourceDiagnostic(message, layout) {
  if (layout.stdin && message.startsWith('<stdin>:')) return message
  if (message.startsWith(layout.file + ':') && /^:\d+:\d+: /.test(message.slice(layout.file.length))) {
    return definitionPath(layout.file, layout) + message.slice(layout.file.length)
  }
  return message.replace(/^([^\r\n]+?\.(?:dx|json|csv))(?=:\d+:\d+: )/, file => definitionPath(file, layout))
}

/** Selects the Wasm features required by the standalone compiler. */
export const compilerFeatures = 'gc=y,function-references=y,tail-call=y,exceptions=y'

const heapSize = mib => 'gc-heap-initial-size=' + mib * 1024 * 1024
/** Bounds the initial compiler heap for lightweight test workers, build sessions and expression evaluation. */
export const workerHeap = heapSize(32)
/** Shares Wasmtime's compiled code across project inspections and builds. */
export const projectHeap = heapSize(128)
const checkerHeap = heapSize(64)
const largeCheckerHeap = heapSize(256)
const baseBootstrapHeap = heapSize(512)

/** Selects the bootstrap and small checker heaps from the same host and cgroup limits. */
export function compilerHeaps(available, proc = '/proc', groups = '/sys/fs/cgroup') {
  const defaults = {bootstrap: baseBootstrapHeap, checker: checkerHeap}
  if (process.platform !== 'linux' || available < 32 * 2 ** 30) return defaults
  try {
    // Match the direct inspection launcher, including ancestors and a possible limit at the mount root.
    const [line] = readFileSync(join(proc, 'self/cgroup'), 'utf8').split('\n')
    if (!line.startsWith('0::/') || line.includes('..')) return defaults
    const limits = ['memory.high', 'memory.max']
    let group = line.slice(3)
    while (group || limits.some(name => lstatSync(join(groups, name), {throwIfNoEntry: false}))) {
      for (const name of limits) {
        if (readFileSync(join(groups, group, name), 'utf8') !== 'max\n') return defaults
      }
      if (!group) break
      group = group.slice(0, group.lastIndexOf('/'))
    }
    // A small resident checker can reuse the code compiled for an ordinary project query.
    return {bootstrap: heapSize(1536), checker: projectHeap}
  } catch {
    return defaults
  }
}

const heaps = compilerHeaps(process.availableMemory())
/** Shares one engine configuration across compiler builds, checks and suites. */
export const bootstrapHeap = heaps.bootstrap
const compilerDir = fileURLToPath(new URL('../compiler', import.meta.url))
const bootstrapEntries = new Set(['lookup.dx', 'adapter.dx'].map(name => join(compilerDir, name)))

/** Identifies compiler suites that need a dedicated process with a larger WasmGC heap. */
export function compilerSuite(entry) {
  return dirname(entry) === compilerDir && entry.endsWith('.test.dx')
}

/** Checks whether an ordinary suite can share the larger project checker heap. */
export function largeTest(entry, info) {
  if (!info.isFile() || info.size < 64 * 1024 || !entry.endsWith('.test.dx')) return false
  try {
    // Only regular files qualify and a linked compiler directory retains its own heap.
    return lstatSync(entry).isFile() && realpathSync(dirname(entry)) !== compilerDir
  } catch {
    // Leave changes during discovery to the normal file diagnostics.
    return false
  }
}

/** Selects the engine configuration shared by a group of test workers. */
export function testHeap(entry, block, {lowMemory, largeTests}) {
  if (!block && compilerSuite(entry)) return lowMemory ? baseBootstrapHeap : bootstrapHeap
  // Ordinary suites and documentation share one engine even when their source sizes differ.
  return lowMemory ? workerHeap : largeTests ? largeCheckerHeap : projectHeap
}

const inspections = new Set(['inspect', 'check', 'check-inputs', 'check-source', 'type-at', 'definition-at',
  'references', 'rename', 'bindings', 'bindings-with-origins', 'calls', 'calls-with-bindings', 'effects'])

const builds = new Set(['build', 'build-inputs', 'mapped-build', 'mapped-module', 'module', 'module-inputs', 'emit', 'emit-inputs', 'component-inputs'])

const largeProjectBytes = 32 * 1024

// A virtual stdin entry has no corresponding file in the workspace.
function sourceBytes(entry, stdin) {
  if (stdin) return 0
  try {
    const file = lstatSync(entry, {throwIfNoEntry: false})
    return file?.isFile() ? file.size : 0
  } catch {
    // Leave missing or unreadable inputs to the compiler.
    return 0
  }
}

// Match compiler test workers for checkout inspections and share a code cache across project checks and builds.
function queryHeap(entry, query, names, {inputBytes, lowMemory, builder}, stdin) {
  const checkout = dirname(entry) === compilerDir
  const session = query === 'session'
  if (session) {
    const checking = names[0] === 'check'
    // Keep the dedicated batch workers small even when a public session could share a larger engine.
    if (!checking && (!builder || (lowMemory ?? process.availableMemory() < 2 ** 30))) return workerHeap
    if (checking && checkout && compilerSuite(entry)) return bootstrapHeap
    if (checkout || !checking) {
      const bytes = sourceBytes(entry, stdin)
      // Only large checkout sources on the high-memory tier share the bootstrap engine.
      if (checkout && bytes >= 64 * 1024 && !lowMemory && bootstrapHeap !== baseBootstrapHeap) return bootstrapHeap
      return checking || bytes >= largeProjectBytes ? largeCheckerHeap : projectHeap
    }
  } else if (!inspections.has(query) && (checkout || !builds.has(query))) return projectHeap
  if (lowMemory ?? process.availableMemory() < 2 ** 30) return session ? checkerHeap : projectHeap
  if (checkout) return bootstrapHeap
  if (inputBytes >= largeProjectBytes || sourceBytes(entry, stdin) >= largeProjectBytes) return largeCheckerHeap
  return session ? heaps.checker : projectHeap
}

/** Rejects directory names that could change the WASI mount points. */
export function checkGrants(root) {
  if (root.includes('::') || standard.includes('::')) throw new Error('Unsupported WASI directory name containing ::')
}

/** Builds the Wasmtime arguments shared by one-shot and resident invocations. */
export function compilerArgs(compiler, layout, query, names = [], options = {}) {
  const {block, heap, lowMemory} = options
  const {root, file, library} = layout
  checkGrants(root)
  const entry = entryPath(layout)
  const bootstrap = bootstrapEntries.has(entry) &&
    (query === 'check-source' || query === 'session' || query === 'mapped-build' || query === 'mapped-module' ||
      /^(?:build|check|module)(?:-inputs)?$/.test(query))
  const tests = query === 'tests' || query === 'test-list'
  const bootstrapSize = lowMemory ? baseBootstrapHeap : bootstrapHeap
  const initial = heap ?? (bootstrap ? bootstrapSize : tests ? testHeap(entry, block, options)
    : queryHeap(entry, query, names, options, layout.stdin))
  return ['run', '-W', compilerFeatures, '-O', initial,
    ...(options.scalar ? ['--env', 'DX_SCALAR_HOST=' + options.scalar] : []),
    '--dir', root + '::.', '--dir', standard + '::std', resolve(compiler),
    '--std-preopen', ...(layout.stdin ? [] : ['--entry', file]), ...(library ? ['--library'] : []),
    ...(layout.libraryRoot ? ['--library-root', layout.libraryRoot] : []), ...(block ? ['--test-block'] : []), query, ...names]
}

const digest = /^[0-9a-f]{64}$/
const scalarPrefix = 'DXSCALAR1 '

/** Accepts one private compiler request and binds its answer to the current source snapshot. */
export function answerScalar(line, answers, stream = false) {
  if (!line.startsWith(scalarPrefix) || /[\r\n]/.test(line)) throw incompatibleCompiler('compile-time')
  const frame = JSON.parse(line.slice(scalarPrefix.length))
  const {request, wasm, source} = frame
  const {id, snapshot, path, line: row, column, kind} = request
  if (Object.keys(frame).length !== 3 || Object.keys(request).length !== 6 ||
      typeof id !== 'string' || !digest.test(id) || typeof snapshot !== 'string' || !digest.test(snapshot) ||
      typeof path !== 'string' || !path || !Number.isInteger(row) || row < 1 || !Number.isInteger(column) || column < 1 ||
      !['i32', 'i64', 'bool', 'text'].includes(kind) || typeof wasm !== 'string' ||
      (stream ? typeof source !== 'string' : source !== null)) throw incompatibleCompiler('compile-time')
  const bytes = Buffer.from(wasm, 'base64')
  if (bytes.toString('base64') !== wasm || answers.length >= 128 ||
      answers.some(reply => reply.error || reply.snapshot !== snapshot || reply.id === id)) {
    throw incompatibleCompiler('compile-time')
  }
  const answer = {id, snapshot, ...evaluateScalar(kind, bytes)}
  answers.push(answer)
  return {answer, source}
}

/**
 * Runs a trusted compiler with independent source and standard library directories.
 * @returns The compiler output, consuming stdin only for an explicit source stream.
 */
export function compileStandalone(compiler, entry, query, {block, source, names = [], layout = sourceLayout(entry), heap, pending} = {}) {
  let scalar = builds.has(query) || query === 'tests' ? 'once' : undefined
  let input = source ?? block?.source
  let captured = null
  const answers = []
  for (;;) {
    if (pending) {
      const line = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(pending)
      if (!scalar || !line.endsWith('\n')) throw incompatibleCompiler('compile-time')
      for (const frame of line.slice(0, -1).split('\n')) {
        const {answer, source} = answerScalar(frame, answers, !answers.length && (layout.stdin || block))
        captured ??= source
        if (answer.error) break
      }
      input = JSON.stringify({answers, source: captured})
      scalar = 'replay'
    }
    try {
      return execFileSync('wasmtime', compilerArgs(compiler, layout, query, names, {block, heap, scalar}),
        {input, stdio: layout.stdin && input === undefined ? ['inherit', 'pipe', 'pipe'] : 'pipe', maxBuffer: 256 * 1024 * 1024})
    } catch (error) {
      if (!scalar || error.status !== 4 || error.stdout?.toString('utf8', 0, scalarPrefix.length) !== scalarPrefix) {
        throw new Error(error.stderr?.toString().trimEnd() || error.message)
      }
      pending = error.stdout
    }
  }
}

function cached(compiler, entry, layout, query, names = [], {checkout, heap, last, streamTool, prepared} = {}) {
  checkGrants(layout.root)
  return cachedCompilation(compiler, entry, {...layout, standard}, query, names, name => definitionPath(name, layout),
    prepared ? undefined : seed => {
      // Wasmtime keys compiled code by the initial heap size.
      // Repairs use the seed directly while search and selection verify the checkout command.
      const usesSeed = checkout ? checkout.digest === checkout.compilerHash : streamTool
      if (usesSeed && !heap && bootstrapHeap !== baseBootstrapHeap &&
          sourceBytes(entryPath(layout), layout.stdin) < largeProjectBytes) heap = bootstrapHeap
      try {
        return compileStandalone(seed, entry, query + '-inputs', {layout, names, heap})
      } catch (error) {
        // The supported release seed can check a file without reporting its inputs.
        if (query !== 'check' || !error.message.startsWith("lookup: invalid kind 'check-inputs', expected one of ")) throw error
        compileStandalone(seed, entry, 'check', {layout})
      }
    }, checkout, last, prepared)
}

/** Returns the compiled bytes and input digests of a command. */
export function commandSnapshot(compiler, entry, layout = sourceLayout(entry), last) {
  return cached(compiler, entry, layout, 'build', [], {last})
}

/** Reuses a component's adapted core module and input digests before WIT embedding. */
export function componentSnapshot(compiler, entry, layout) {
  return cached(compiler, entry, layout, 'component')
}

/** Compiles a tool with its declared exports or an ordered list of requested functions. */
export function toolModule(compiler, entry, names, heap, options) {
  const query = names === undefined ? 'module' : 'emit'
  return new WebAssembly.Module(cached(compiler, entry, sourceLayout(entry), query, names, {heap}).bytes, options)
}

/** Loads a current tool module without launching the compiler. */
export function preparedToolModule(compiler, entry, digest, options) {
  const checkout = digest === undefined ? undefined : {digest}
  const artifact = cached(compiler, entry, sourceLayout(entry), 'module', [], {prepared: true, checkout})
  if (artifact?.bytes) return new WebAssembly.Module(artifact.bytes, options)
}

/** Explains a protocol mismatch without silently replacing the caller's chosen compiler. */
export function incompatibleCompiler(kind) {
  return new Error(`The selected compiler returned an incompatible ${kind} response. ` +
    'Omit --compiler and unset DX_COMPILER to use the default compiler.')
}

/** Decodes each signed frame as a successful binary payload or a UTF-8 diagnostic. */
export function compilerFrames(bytes, count, kind) {
  if (count === 1) return [bytes]
  // A JSON object cannot start a signed length and may span the entire output.
  if (bytes[0] === 0x7b) throw incompatibleCompiler(kind)
  const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})
  let at = 0
  const results = Array.from({length: count}, () => {
    const end = bytes.indexOf(10, at)
    const header = bytes.toString('utf8', at, end)
    if (end < at || !/^-?[1-9][0-9]*$/.test(header)) throw new Error(`Invalid ${kind} frame`)
    const size = Number(header)
    at = end + 1 + Math.abs(size)
    if (at > bytes.length) throw new Error(`Truncated ${kind} frame`)
    const data = bytes.subarray(end + 1, at)
    return size < 0 ? {error: decoder.decode(data)} : data
  })
  if (at !== bytes.length) throw new Error(`Unexpected trailing ${kind} output`)
  return results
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
      ...(process.arch === 'arm64' ? [] : ['-W', 'stack-switching=y']),
      '-o', path + '.cwasm', path], {stdio: 'pipe'})
  } catch (error) {
    // Keep validating modules with proposals that the installed engine cannot execute.
    const reason = error.stderr?.toString() ?? ''
    if (!reason.includes('Stack switching feature not compatible with GC') &&
        !reason.includes('stack switching is disabled') &&
        !reason.includes('custom-descriptors proposal not implemented') &&
        !reason.includes('custom descriptors required for exact reference types') &&
        !reason.includes('custom descriptors proposal must be enabled to use descriptor and describes') &&
        !reason.includes('Unsupported feature: unsupported heap type Exact(')) throw error
    try {
      const features = 'stack-switching,custom-descriptors,custom-page-sizes,wide-arithmetic'
      execFileSync('wasm-tools', ['validate', '--features', features, path], {stdio: ['ignore', 'pipe', 'pipe']})
    } catch (validation) {
      if (validation.code === 'ENOENT') throw error
      throw validation
    }
  }
}

// Read the validated module with the same dX decoder used for Wasm recovery.
async function functionImports(compiler, bytes) {
  const {transfer} = await import('./transfer.mjs')
  const source = fileURLToPath(new URL('./host-import.dx', import.meta.url))
  const imports = []
  const api = new WebAssembly.Instance(toolModule(compiler, source), {host: {report}}).exports
  const {input, readText} = transfer(api)

  function report(module, name) {
    imports.push({module: readText(module), name: readText(name)})
  }

  if (!api.read(input(bytes))) throw new Error('Cannot decode standalone Wasm imports')
  return imports
}

function commandImports(compiler, bytes, path) {
  try {
    return WebAssembly.Module.imports(new WebAssembly.Module(bytes)).filter(item => item.kind === 'function')
  } catch (error) {
    if (!(error instanceof WebAssembly.CompileError)) throw error
    validateWithWasmtime(path, bytes)
    return functionImports(compiler, bytes)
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

function stageTool(compiler, work, name, checkout) {
  const entry = fileURLToPath(new URL('./' + name + '.dx', import.meta.url))
  const path = join(work, name + '.wasm')
  const tool = statSync(new URL('./bootstrap.sh', import.meta.url), {throwIfNoEntry: false})
    ? cached(compiler, entry, sourceLayout(entry), 'build', [], {checkout}).bytes
    : readFileSync(new URL('../lib/' + name + '.wasm', import.meta.url))
  writeFileSync(path, tool, {flag: 'wx'})
  return path
}

// Pass the original compiler frames to the same dX mapper as the native launcher.
function mapCommand(compiler, work, root, input, destination, checkout) {
  const directory = realpathSync.native(destination ? dirname(destination) : '.')
  const temp = mkdtempSync(join(destination ? directory : work, '.dx-map-'))
  try {
    const mapper = stageTool(compiler, temp, 'mapped', checkout)
    const args = ['run', '-W', compilerFeatures, mapper, root, dirname(standard), directory]
    if (destination) args.push(basename(destination))
    const pair = execFileSync('wasmtime', args, {input, maxBuffer: 256 * 1024 * 1024})
    if (!destination) return process.stderr.write(pair)
    const split = pair.indexOf(10) + 1
    if (!split || split === pair.length) throw new Error('Invalid mapped build response')
    writeFileSync(join(temp, 'map'), pair.subarray(0, split), {flag: 'wx'})
    writeFileSync(join(temp, 'module'), pair.subarray(split), {flag: 'wx'})
    const files = [[join(temp, 'map'), destination + '.map'], [join(temp, 'module'), destination]]
    for (const [file, target] of files) {
      const previous = lstatSync(target, {throwIfNoEntry: false})
      if (previous?.isFile()) chmodSync(file, previous.mode & 0o777)
    }
    for (const [file, target] of files) renameSync(file, target)
  } finally {
    rmSync(temp, {recursive: true, force: true})
  }
}

/** Checks or builds one entry with the already selected compiler. */
export async function runStandalone(compiler, destination, workspace, entry, output, format, options, checkout) {
  let layout
  try {
    // Builds already have a private empty directory until the compiler returns.
    await withSourceLayout(entry, workspace, run, output && dirname(output), process.env.DX_TARGET_LIBRARY)
  } catch (error) {
    const message = error.stderr?.toString().trimEnd() || error.message
    console.error(layout ? sourceDiagnostic(message, layout) : message)
    process.exitCode = 1
  }
  function save(snapshot) {
    saveProof(format, compiler, {...layout, standard}, snapshot, checkout, name =>
      name.startsWith('compiler/') ? resolve(compilerDir, '..', name) : definitionPath(name, layout))
  }
  async function run(source) {
    layout = source
    const mapped = options.includes('--source-map')
    if (!output) {
      if (!layout.stdin) {
        try {
          const snapshot = cached(compiler, entry, layout, 'check', [], {checkout})
          if (format === 'check' && snapshot) save(snapshot)
          return
        } catch (error) {
          // A direct check needs no staging files and never publishes a cache record.
          // Compiler diagnostics have already been decoded and must propagate unchanged.
          if (!error.syscall) throw error
        }
      }
      compileStandalone(compiler, entry, 'check', {layout})
      return
    }
    const query = options.includes('--module') ? 'module' : 'build'
    const snapshot = !layout.stdin && !mapped && cached(compiler, entry, layout, query, [],
      {checkout, streamTool: options.includes('--stream-tool')})
    const mapping = mapped && compileStandalone(compiler, entry, 'mapped-' + query, {layout})
    const command = mapped && compilerFrames(mapping, 3, 'mapped build')[0]
    const bytes = layout.stdin ? compileStandalone(compiler, entry, query, {layout}) : mapped ? command : snapshot.bytes
    writeFileSync(output, bytes, {flag: 'wx'})
    const imports = await commandImports(compiler, bytes, output)
    if (mapped) {
      const work = dirname(output)
      if (destination) mapCommand(compiler, work, layout.root, mapping, destination, checkout)
      else {
        writeFileSync(join(work, 'mapping.json'), JSON.stringify({compiler, root: layout.root}), {flag: 'wx'})
        writeFileSync(join(work, 'mapping.bin'), mapping, {flag: 'wx'})
      }
    }
    if (format === 'wat') printWat(output, join(dirname(output), 'command.wat'))
    const needs = (module, name) => imports.some(i => i.module === module && i.name === name)
    const flags = [needs('wasi:clocks/monotonic-clock@0.2.0', 'now'),
      ['run', 'capture', 'capture-streams', 'capture-with-timeout', 'measure-streams', 'pipeline', 'pipeline-stages', 'capture-stages', 'pipeline-with-timeout', 'read-record', 'streams', 'capture-output', 'job', 'child', 'terminal'].some(name => needs('dx_process_v1', name)),
      imports.some(i => i.module === 'dx_tcp_v1')]
    if (format === 'trace' && !flags.some(Boolean)) {
      stageTool(compiler, dirname(output), 'trace', checkout)
    }
    if (snapshot && (format === 'module' || (format === 'run' && !flags.some(Boolean)))) save(snapshot)
    console.log(...flags)
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  if (args.length === 2 && args[0] === '--trace') {
    const work = args[1]
    const {compiler, root} = JSON.parse(readFileSync(join(work, 'mapping.json')))
    mapCommand(compiler, work, root, Buffer.concat(['mapping.bin', 'frames'].map(name => readFileSync(join(work, name)))))
  } else if (args.length === 5 && args[0] === '--scalar-stdin') {
    const [, compiler, root, query, path] = args
    const layout = {stdin: true, root, file: '<stdin>'}
    try {
      const bytes = compileStandalone(compiler, '-', query, {layout, pending: readFileSync(path)})
      writeFileSync(path, bytes)
    } catch (error) {
      console.error(sourceDiagnostic(error.message, layout))
      process.exitCode = 1
    }
  } else await runStandalone(...args.slice(0, 6), args.slice(6))
}
