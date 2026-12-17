import {localCompiler} from './local-compiler.mjs'
import {existsSync, lstatSync, readdirSync, readFileSync} from 'node:fs'
import {normalize} from 'node:path'
import {fileURLToPath} from 'node:url'
import {takeCompiler, toolModule} from './standalone.mjs'

/**
 * Finds a literal term across repository files.
 * @returns The number of matching lines or paths with `-l`.
 */
export function search(args, print = console.log) {
  const compiler = takeCompiler(args) ?? localCompiler()
  let list = false, fold = false
  while (['-l', '-i', '--ignore-case'].includes(args[0])) {
    if (args.shift() === '-l') list = true
    else fold = true
  }
  const encoding = fold ? 'utf16le' : 'utf8'
  if (args[0] === '--') args.shift()
  const [term, ...paths] = args
  if (!term || /[\r\n]/.test(term)) throw new Error('Usage: dx search [--compiler FILE.wasm] [-i] [-l] [--] TERM [PATH ...]')
  if (!paths.length) {
    paths.push('.')
    if (existsSync('.claude/skills')) paths.push('.claude/skills')
  }
  const profile = process.env.DX_SEARCH_PROFILE === '1'
  const ready = performance.now()
  const module = toolModule(compiler, fileURLToPath(new URL('./search.dx', import.meta.url)),
    [...(fold ? ['folded-pattern', 'scan-folded'] : ['pattern', 'scan']), 'path-text', 'path-size', 'write-path', 'walk', 'add-entry'])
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
      count++
      print(list ? current : `${current}:${line}:${Buffer.from(api.memory.buffer, start, end - start).toString(encoding)}`)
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
  const needle = Buffer.from(term, encoding)
  copy(needle, 0)
  const pattern = fold ? api['folded-pattern'](needle.length) : api.pattern(needle.length)
  function scan(path) {
    current = path
    const bytes = readFileSync(current === '-' ? 0 : current)
    if (bytes.includes(0)) return
    const data = fold ? Buffer.from(bytes.toString(), encoding) : bytes
    copy(data, needle.length)
    if (fold) api['scan-folded'](pattern, needle.length, data.length, list)
    else api.scan(pattern, data.length, list)
  }
  for (root of paths) {
    if (root !== '-' && lstatSync(root).isDirectory()) api.walk(toPath(root))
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
    if (!search(process.argv.slice(2))) process.exitCode = 1
  } catch (error) {
    console.error(error.message)
    process.exitCode = error.exitCode ?? 2
  }
}
