import {createHash} from 'node:crypto'
import {existsSync, lstatSync, mkdirSync, readdirSync, mkdtempSync, readFileSync, renameSync, rmSync} from 'node:fs'
import {join, normalize} from 'node:path'
import {fileURLToPath} from 'node:url'
import {compilerBinary, createCompilerSession} from './compiler-session.mjs'
import {compileStandalone, takeCompiler} from './standalone.mjs'
import {assembleWat} from './moonbit.mjs'

function matcher(binary) {
  const source = readFileSync(new URL('./search.dx', import.meta.url), 'utf8')
  const dependencies = JSON.stringify({
    repository: readFileSync(new URL('./repository.dx', import.meta.url), 'utf8'),
  })
  const key = createHash('sha256').update(binary).update(source).update('\0').update(dependencies).digest('hex')
  const dir = fileURLToPath(new URL('../_build/dx-search/', import.meta.url))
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

/**
 * Finds a literal term across repository files.
 * @returns The number of matching lines or paths with `-l`.
 */
export function search(args, print = console.log) {
  const compiler = takeCompiler(args)
  const list = args[0] === '-l'
  if (list) args.shift()
  if (args[0] === '--') args.shift()
  const [term, ...paths] = args
  if (!term || /[\r\n]/.test(term)) throw new Error('Usage: dx search [--compiler FILE.wasm] [-l] TERM [PATH ...]')
  if (!paths.length) {
    paths.push('.')
    if (existsSync('.claude/skills')) paths.push('.claude/skills')
  }
  const profile = process.env.DX_SEARCH_PROFILE === '1'
  const ready = performance.now()
  const binary = compiler ? null : compilerBinary()
  const checked = performance.now()
  const module = compiler
    ? new WebAssembly.Module(compileStandalone(compiler, fileURLToPath(new URL('./search.dx', import.meta.url)),
      'emit', {names: ['pattern', 'scan', 'path-text', 'path-size', 'write-path', 'walk', 'add-entry']}))
    : matcher(binary)
  const loaded = performance.now()
  let root, current, count = 0
  const api = new WebAssembly.Instance(module, {search: {
    list(path, items) {
      const dir = fromPath(path)
      for (const entry of readdirSync(dir === root ? dir : normalize(dir), {withFileTypes: true})) {
        if (entry.isDirectory() || entry.isFile()) {
          api['add-entry'](items, toPath(entry.name), entry.isDirectory())
        }
      }
    },
    requested(path) { return paths.includes(normalize(fromPath(path))) },
    visit(path) { scan(normalize(fromPath(path))) },
    hit(line, start, end) {
      count++
      print(list ? current : `${current}:${line}:${Buffer.from(api.memory.buffer, start, end - start).toString()}`)
    },
  }}).exports
  function reserve(size) {
    if (size > 0x7fffffff) throw new Error('Search input too large: ' + current)
    const extra = size - api.memory.buffer.byteLength
    if (extra > 0) api.memory.grow(Math.ceil(extra / 65536))
  }
  function toPath(path) {
    copy(Buffer.from(path, 'utf16le'), needle.length)
    return api['path-text'](needle.length, path.length)
  }
  function fromPath(path) {
    const size = api['path-size'](path) * 2
    reserve(needle.length + size)
    api['write-path'](path, needle.length)
    return Buffer.from(api.memory.buffer, needle.length, size).toString('utf16le')
  }
  function copy(bytes, offset) {
    reserve(offset + bytes.length)
    new Uint8Array(api.memory.buffer, offset, bytes.length).set(bytes)
  }
  const instantiated = performance.now()
  const needle = Buffer.from(term)
  copy(needle, 0)
  const pattern = api.pattern(needle.length)
  function scan(path) {
    current = path
    const bytes = readFileSync(current === '-' ? 0 : current)
    if (bytes.includes(0)) return
    copy(bytes, needle.length)
    api.scan(pattern, bytes.length, list)
  }
  for (root of paths) {
    if (root !== '-' && lstatSync(root).isDirectory()) api.walk(toPath(root))
    else scan(root)
  }
  if (profile) console.error(JSON.stringify({
    startup: ready, compilerWait: checked - ready, matcher: loaded - checked,
    instance: instantiated - loaded, scan: performance.now() - instantiated,
  }))
  return count
}

if (import.meta.main) {
  try {
    if (!search(process.argv.slice(2))) process.exitCode = 1
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
