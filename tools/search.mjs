import {localCompiler} from './local-compiler.mjs'
import {existsSync, lstatSync, readdirSync, readFileSync} from 'node:fs'
import {normalize} from 'node:path'
import {fileURLToPath} from 'node:url'
import {takeCompiler, toolModule} from './standalone.mjs'

/**
 * Finds a literal term across repository files.
 * @param resume Supplies the sorted walker and the last relative path printed by the command.
 * @returns The number of matching lines or paths with `-l`.
 */
export function search(args, print, resume) {
  const compiler = takeCompiler(args) ?? localCompiler()
  let list = false, fold = false
  while (['-l', '-i', '--ignore-case'].includes(args[0])) {
    if (args.shift() === '-l') list = true
    else fold = true
  }
  if (args[0] === '--') args.shift()
  const [term, ...paths] = args
  if (!term || /[\r\n]/.test(term)) throw new Error('Usage: dx search [--compiler FILE.wasm] [-i] [-l] [--] TERM [PATH ...]')
  if (fold && !term.isWellFormed()) throw new Error('Unpaired UTF-16 surrogate in search term')
  const implicit = !paths.length
  if (implicit) {
    paths.push('.')
    if (existsSync('.claude/skills')) paths.push('.claude/skills')
  }
  // Keep one callback per matching line or file when a caller supplies a printer.
  const batch = !list && !print
  print ??= console.log
  const profile = process.env.DX_SEARCH_PROFILE === '1'
  const ready = performance.now()
  const [prepare, match] = fold ? ['folded-pattern', 'scan-folded'] : ['pattern', 'scan']
  const module = toolModule(compiler, fileURLToPath(new URL('./search.dx', import.meta.url)),
    [prepare, match, 'path-text', 'path-size', 'write-path', 'walk', 'add-entry'])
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
    visit(path) { scan(normalize(fromPath(path))) },
    hit(line, start, end) {
      if (list) return print(current)
      const text = Buffer.from(api.memory.buffer, start, end - start).toString()
      print(line ? `${current}:${line}:${text}` : text)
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
  function copy(bytes, offset, padding = 0) {
    const size = offset + bytes.length + padding
    // The optional output batch may be skipped at the signed offset limit.
    if (padding && size > 0x7fffffff) return 0
    reserve(size)
    new Uint8Array(api.memory.buffer, offset, bytes.length).set(bytes)
    return bytes.length
  }
  const instantiated = performance.now()
  const needle = Buffer.from(term)
  copy(needle, 0)
  const pattern = api[prepare](needle.length)
  const scanLines = api[match]
  function scan(path) {
    current = path
    const bytes = readFileSync(current === '-' ? 0 : current)
    if (bytes.includes(0)) return
    const width = batch ? copy(Buffer.from(current + ':'), needle.length + bytes.length, 65536) : 0
    copy(bytes, needle.length)
    count += scanLines(pattern, bytes.length, list, width)
  }
  for (root of paths) {
    if (resume) {
      const skills = implicit && resume.path.startsWith('.claude/skills/')
      if (skills && root === '.') continue
      const last = skills ? resume.path.slice('.claude/skills/'.length) : resume.path
      for (const path of resume.files([root], undefined, true, last.split('/'))) scan(path)
      resume = undefined
    } else if (root !== '-' && lstatSync(root).isDirectory()) api.walk(toPath(root))
    else scan(root)
  }
  if (profile) console.error(JSON.stringify({
    startup: ready, matcher: loaded - ready,
    instance: instantiated - loaded, scan: performance.now() - instantiated,
  }))
  return count
}

if (import.meta.main) {
  try {
    const [progress, ...args] = process.argv.slice(2)
    const resume = progress && {path: JSON.parse(progress), files: (await import('./select.mjs')).files}
    if (!search(args, undefined, resume) && !resume) process.exitCode = 1
  } catch (error) {
    console.error(error.message)
    process.exitCode = error.exitCode ?? 2
  }
}
