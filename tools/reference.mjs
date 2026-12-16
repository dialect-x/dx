// Checkout-only adapters for the independent reference compiler.
import {execFileSync} from 'node:child_process'
import {createHash, randomUUID} from 'node:crypto'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {cacheDir} from './cache-dir.mjs'
import {readFile} from './check-source.mjs'
import {compilerBinary, createCompilerSession, queryPosition} from './compiler-session.mjs'
import {assembleWat, compileMoonBit} from './moonbit.mjs'
import {trapProbe} from './trap-markers.mjs'

/** Provides the fixture builder for reference-only test runs. */
export {fixtureCompiler} from './moonbit.mjs'

/** Exposes the independent compiler session to checkout tools. */
export {compilerBinary, compilerModule, CompilerError, createCompilerSession, queryPosition} from './compiler-session.mjs'

/** Compiles and caches the reference search module. */
export function matcher(binary) {
  const source = readFileSync(new URL('./search.dx', import.meta.url), 'utf8')
  const dependencies = JSON.stringify({
    repository: readFileSync(new URL('./repository.dx', import.meta.url), 'utf8'),
  })
  const key = createHash('sha256').update(binary).update(source).update('\0').update(dependencies).digest('hex')
  const dir = join(cacheDir, 'dx-search')
  const target = join(dir, key + '.wasm')
  try {
    return new WebAssembly.Module(readFileSync(target))
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof WebAssembly.CompileError)) throw error
  }
  const session = createCompilerSession(() => { throw new Error('Unexpected search dependency') }, binary)
  const wat = session.compile(source, dependencies)
  mkdirSync(dir, {recursive: true})
  const work = mkdtempSync(join(dir, 'build-'))
  try {
    const mod = new WebAssembly.Module(assembleWat(work, wat))
    renameSync(join(work, 'client.wasm'), target)
    return mod
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}

/** Builds the dependency planner for a reference fetch. */
export function fetchDriver(options) {
  const build = execFileSync('moon', ['run', 'src/cmd/dx', '--target', 'wasm-gc', '--release', '--build-only', '--quiet'], options)
  const binary = JSON.parse(build).artifacts_path[0]
  return (...args) => execFileSync('moonrun', [binary, '--', ...args], options)
}

/** Builds the reference Wasm reader in an isolated directory. */
export function recoveryReader(source) {
  const work = mkdtempSync(join(tmpdir(), 'dx-wasm-reader-'))
  try {
    const client = readFileSync(source, 'utf8')
    return new WebAssembly.Module(compileMoonBit(work, client))
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}

/** Caches the reference source map reader by compiler and client digest. */
export function mapReader(work, compiler) {
  const client = readFileSync(new URL('./source-map.dx', import.meta.url), 'utf8')
  const cache = join(cacheDir, 'dx-map-reader.wasm')
  const key = createHash('sha256').update(compiler).update(client).digest()
  try {
    const record = readFileSync(cache)
    const wasm = record.subarray(64)
    if (record.subarray(0, 32).equals(key) &&
        record.subarray(32, 64).equals(createHash('sha256').update(wasm).digest())) {
      return new WebAssembly.Module(wasm)
    }
  } catch { /* Missing or unusable cached reader. */ }
  const wasm = compileMoonBit(work, client)
  const module = new WebAssembly.Module(wasm)
  const temp = cache + '.' + randomUUID()
  try {
    mkdirSync(cacheDir, {recursive: true})
    writeFileSync(temp, Buffer.concat([key, createHash('sha256').update(wasm).digest(), wasm]))
    renameSync(temp, cache)
  } catch {
    rmSync(temp, {force: true})
  }
  return module
}

/** Recovers trap offsets from reference WAT and records their source positions. */
export function mapTraps({work, binary, mapping, sourceIndex, api, bytes, bodies, mapped, segments}) {
  const {wat: probeWat, traps} = trapProbe(readFileSync(join(work, 'command.wat'), 'utf8'))
  if (traps.length) {
    const probe = assembleWat(work, probeWat)
    let count = 0
    if (probe.length !== binary.length) throw new Error('Trap probe changed module size')
    for (let offset = 0; offset < binary.length; offset++) {
      if (probe[offset] === binary[offset]) continue
      const trap = traps[count]
      if (!trap || binary[offset] !== trap.original || probe[offset] !== trap.changed) {
        throw new Error('Invalid trap probe at byte ' + offset)
      }
      trap.offset = offset
      trap.end = offset + 1
      // Include both the type and table indexes of an indirect call.
      for (let i = 0; i < trap.indexes; i++) {
        while (binary[trap.end++] & 0x80) {}
      }
      count++
    }
    if (count !== traps.length) throw new Error('Missing trap instruction')
  }

  let cursor = 0
  for (const [ordinal, path, line, column] of mapping) {
    const index = sourceIndex(path)
    const [start, end] = api.locate(bytes, bodies, ordinal)
    while (cursor < traps.length && traps[cursor].offset < start) cursor++
    if (traps[cursor]?.offset !== start) mapped(start, index, line, column)
    while (cursor < traps.length && traps[cursor].offset < end) {
      const trap = traps[cursor++]
      mapped(trap.offset, index, trap.line, trap.column)
      if (trap.end < end && traps[cursor]?.offset !== trap.end) {
        mapped(trap.end, index, line, column)
      }
    }
    if (!api.unmapped(segments, end)) throw new Error('Invalid function end at byte ' + end)
  }
}

/** Creates the reference checker with per-revision position caching. */
export function checkSession(entry) {
  // Map insertion order follows the compiler's reads.
  // Stop at the first edit: the new import graph may no longer reach the remaining paths.
  let snapshot
  let reads
  const compiler = createCompilerSession(path => {
    if (typeof reads.get(path) !== 'string') reads.set(path, readFile(path))
    return reads.get(path)
  }, undefined, (path, present) => {
    // A stale lockfile can produce a diagnostic without its contents being read.
    if (!reads.has(path)) reads.set(path, present)
  })

  // Keep recent hits and misses for one verified snapshot.
  // Cursor positions are unbounded even in a tiny file, so evict older entries.
  const answers = new Map()
  const capacity = 64
  function check(position) {
    const key = position && position.kind + ':' + position.line + ':' + position.column
    reads = new Map()
    try {
      if (snapshot) {
        let unchanged = true
        for (const [path, previous] of snapshot.inputs) {
          // A probe may never have led to a read.
          // Optional inputs that disappeared need resolution again before attempting to read them.
          const probe = typeof previous === 'boolean'
          if (!probe && (path.endsWith('/dx.lib') || path.endsWith('/dx.lock')) && !existsSync(path)) {
            unchanged = false
            break
          }
          const source = probe ? existsSync(path) : readFile(path)
          if (!probe) reads.set(path, source)
          if (source !== previous) {
            unchanged = false
            break
          }
        }
        if (unchanged) {
          if (!position) return snapshot.reply
          const hit = answers.get(key)
          if (hit) {
            answers.delete(key)
            answers.set(key, hit)
            return hit
          }
        } else answers.clear()
      }
      snapshot = undefined
      if (position) {
        const value = queryPosition(compiler, entry, position.kind, position.line, position.column)
        const reply = {ok: true, [position.kind]: value || null}
        snapshot = {inputs: reads, reply: {ok: true}}
        if (answers.size === capacity) answers.delete(answers.keys().next().value)
        answers.set(key, reply)
        return reply
      }
      const diagnostic = compiler.check(entry)
      // Only completed checks reach here.
      // Filesystem and UTF-8 exceptions leave no reusable result, so repairs are always observed.
      const reply = diagnostic ? {ok: false, diagnostic} : {ok: true}
      snapshot = {inputs: reads, reply}
      return reply
    } finally {
      if (!snapshot) answers.clear()
      reads = undefined
    }
  }
  return check
}

/** Rebuilds the reference compiler on demand for a stream of build requests. */
export function buildSession(entry, plain, format) {
  const sources = new Set()
  let selected, compiler

  function compile() {
    // Recheck the compiler on every edit.
    // Never run a previously selected compiler when the current build fails.
    const bytes = compilerBinary({recover: true})
    if (!selected?.equals(bytes)) {
      compiler = createCompilerSession(path => {
        sources.add(path)
        return readFile(path)
      }, bytes)
      selected = bytes
    }
    sources.clear()
    const source = readFile(entry)
    if (plain) return compiler.compile_module(entry, source)
    return format === 'wat'
      ? compiler.compile_command(entry, source)
      : compiler.compile_command_fixture(entry, source)
  }

  return work => {
    const result = compile()
    if (result.startsWith('wasm:')) {
      writeFileSync(join(work, 'command.wasm'), Buffer.from(result.slice(5), 'base64'), {flag: 'wx'})
    } else {
      writeFileSync(join(work, 'command.wat'), result + '\n', {flag: 'wx'})
      if (format === 'wasm') {
        const assembler = fileURLToPath(new URL('./assemble-command.sh', import.meta.url))
        execFileSync('bash', ['-eu', assembler, work, ''], {stdio: 'pipe'})
      }
    }
    return [entry, ...sources]
  }
}

/** Compiles reference test modules and records their source snapshots. */
export function suiteCompiler(binary, compiler, save) {
  const hash = data => createHash('sha256').update(data).digest('hex')
  const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})
  let session, inputs
  function read(file) {
    const bytes = readFileSync(file)
    inputs[resolve(file)] = hash(bytes)
    try { return decoder.decode(bytes) }
    catch { throw new Error(file + ': invalid UTF-8') }
  }
  return function compile({entry, path, file, list, block}) {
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
}
