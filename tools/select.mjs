import {compileStandalone, sourceDiagnostic, takeCompiler, withSourceLayout} from './standalone.mjs'
import {localCompiler} from './local-compiler.mjs'
import {standaloneReader, writePreview} from './reader.mjs'
import {once} from 'node:events'
import {protocolLines} from './standalone-session.mjs'
import {basename, join} from 'node:path'
import {
  closeSync, fchmodSync, lstatSync, openSync, readdirSync, readFileSync, readSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs'
import {randomUUID} from 'node:crypto'

const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})

/**
 * Reads strict UTF-8 and preserves a leading byte order mark.
 */
export function sourceText(path) {
  return decoder.decode(readFileSync(path))
}

/**
 * Replaces a regular file with a single link and retains its read, write and execute bits.
 * Checks the original text again before renaming the temporary file over it.
 */
export function replaceFile(path, before, after) {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.nlink !== 1) throw new Error('Refusing to replace a link or special file')
  const temp = path + '.' + randomUUID()
  const fd = openSync(temp, 'wx', 0o600)
  try {
    try {
      writeFileSync(fd, after)
      // Creation applies the caller's umask, so restore the permission bits after writing.
      fchmodSync(fd, stat.mode & 0o777)
    } finally {
      closeSync(fd)
    }
    if (sourceText(path) !== before) throw new Error('File changed during edit')
    renameSync(temp, path)
  } catch (error) {
    unlinkSync(temp)
    throw error
  }
}

// Directory searches enter source files by default.
// Only run an adapter for a directly requested file or an explicit filename filter.
/**
 * Enumerates structural query candidates in sorted directory order.
 * Skips hidden entries, build output and installed Node dependencies.
 * @param after Relative path components of the last file already printed for a directory query.
 */
export function* files(paths, file, metadata, after) {
  function* visit(path, directory, nested, boundary) {
    if (directory) {
      const entries = readdirSync(path, {withFileTypes: true})
      entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === '_build' || entry.name === 'node_modules') continue
        // Skip the already published prefix, even if a previous entry disappeared.
        if (boundary && entry.name <= boundary[0]) {
          if (entry.name === boundary[0] && entry.isDirectory() && boundary.length > 1) {
            yield* visit(join(path, entry.name), true, true, boundary.slice(1))
          }
          continue
        }
        if (entry.isDirectory() || entry.isFile()) yield* visit(join(path, entry.name), entry.isDirectory(), true)
      }
    } else if ((file === undefined || basename(path) === file) &&
        (!nested || metadata || basename(path) === 'dx.lib' || /\.(dx|sexp)$/.test(path) || (file && viewKind(file)))) {
      yield path
    }
  }
  for (const root of paths) {
    yield* visit(root, root !== '-' && lstatSync(root).isDirectory(), false, after)
    after = undefined
  }
}

const usage = 'Usage: dx select [--compiler FILE.wasm] {--stdio | [--json|--forms|--spans|--source] [--check [--workspace DIR]] [--write] QUERY} FILE...'

function viewKind(path) {
  if (path.endsWith('.json')) return 'JSON'
  if (path.endsWith('.csv')) return 'CSV'
  if (path.endsWith('.md')) return 'Markdown'
}

function document(session, path, raw, skipped, store) {
  const view = viewKind(path) ? session.dataDocument(path, raw) : null
  const source = view?.source ?? raw
  const miss = skipped(source)
  const roots = view?.roots ?? session.document(path, source, !store || miss)
  if (miss && !view) session.validate(roots)
  const item = {label: view ? path + '#sexp' : path, source, roots, units: source.length + (view ? raw.length : 0)}
  store?.(item)
  return miss ? null : item
}

/**
 * Reuses parsed documents across read-only requests over the same paths.
 * Compares complete file contents before each reuse and bounds both paths and UTF-16 units.
 */
export function selectionSession(session, paths, {maxUnits = 8 * 1024 * 1024, maxFiles = 1024} = {}) {
  const entries = new Map()
  const scratch = Buffer.allocUnsafe(64 * 1024)
  // Compare through EOF without allocating a new buffer for every unchanged file.
  function read(path, old) {
    if (path === '-') return readFileSync(0)
    if (!old) return readFileSync(path)
    const fd = openSync(path, 'r')
    try {
      let at = 0
      for (;;) {
        const n = readSync(fd, scratch)
        if (!n) return at === old.length ? old : Buffer.from(old.subarray(0, at))
        const chunk = scratch.subarray(0, n)
        if (!chunk.equals(old.subarray(at, at + n))) {
          // Keep the verified prefix and read the remaining bytes from the same descriptor.
          return Buffer.concat([old.subarray(0, at), chunk, readFileSync(fd)])
        }
        at += n
      }
    } finally {
      closeSync(fd)
    }
  }
  let size = 0
  function remove(path) {
    size -= entries.get(path).units
    entries.delete(path)
  }
  return query => {
    const request = session.compileRequest(query)
    const missing = new Set(entries.keys())
    const matches = []
    function cached(path) {
      missing.delete(path)
      const old = entries.get(path)
      const bytes = read(path, old?.bytes)
      if (old?.bytes === bytes) return request.skipped(old.source, old.roots) ? null : old
      const raw = decoder.decode(bytes)
      if (old) remove(path)
      return document(session, path, raw, request.skipped, item => {
        // Eviction on overflow would discard every hit on the next ordered scan.
        if (entries.size < maxFiles && size + item.units <= maxUnits) {
          entries.set(path, {...item, bytes})
          size += item.units
        }
      })
    }
    execute(session, request, paths, {cached}, match => matches.push(match))
    // Only a completed scan can tell us which paths have disappeared from its scope.
    if (!request.metadata) for (const path of missing) {
      if (request.file === undefined || basename(path) === request.file) remove(path)
    }
    return matches
  }
}

/**
 * Runs a structural query and prints matches or previews edits.
 * Only `--write` applies replacements.
 * @param after Resumes a directory query after the given relative path components.
 */
export function run(args, session, print, after) {
  let json = false, forms = false, spans = false, revised = false, write = false, check = false, workspace
  while (args[0]?.startsWith('--')) {
    const flag = args.shift()
    if (flag === '--json') json = true
    else if (flag === '--forms') forms = true
    else if (flag === '--spans') spans = true
    else if (flag === '--source') revised = true
    else if (flag === '--write') write = true
    else if (flag === '--check') check = true
    else if (flag === '--workspace' && !workspace && args[0] && !args[0].startsWith('--')) workspace = args.shift()
    else throw new Error(usage)
  }
  const [query, ...paths] = args
  if (!paths.length || ((write || check || revised) && paths.length !== 1) || (workspace && !check)) throw new Error(usage)
  if (revised && (forms || spans || json || write)) throw new Error(usage)
  if (spans && (forms || json || write)) throw new Error(usage)
  if (forms && json) throw new Error('--forms requires a read-only query without --json')
  // A supplied callback receives one match at a time, including multiline forms.
  const batch = !print
  let output
  function flush() {
    // Preserve console.log's handling of consumers that close the pipe early.
    if (output !== undefined) console.log(output)
    output = undefined
  }
  function line(text) {
    output = output === undefined ? text : output + '\n' + text
    if (output.length >= 32768) flush()
  }
  print ??= revised ? writePreview : line
  const emit = json ? hit => print(JSON.stringify(hit)) : print
  const options = {json, forms, spans, batch, revised, write, check, workspace, after}
  return execute(session, session.compileRequest(query), paths, options, emit, flush)
}

function execute(session, request, paths, {json, forms, spans, batch, revised, write, check, workspace, cached, after}, emit, flush) {
  const {patch, file, metadata, skipped} = request
  const mode = revised ? 'source' : forms ? 'forms' : json || cached ? 'details' : 'preview'
  if (spans && (metadata || patch)) throw new Error('--spans requires a read-only query over source forms')
  if (forms && patch) throw new Error('--forms requires a read-only query')
  if (check && !patch) throw new Error('--check requires a patch')
  if (revised && !patch) throw new Error('--source requires a patch')
  if ((check || revised) && paths[0] !== '-' && !lstatSync(paths[0]).isFile()) {
    throw new Error('Expected one regular file or -')
  }
  if (write && !patch) throw new Error('--write requires a patch')
  if (write && (paths[0] === '-' || !lstatSync(paths[0]).isFile())) throw new Error('Cannot write a directory, link or stream')
  let count = 0
  for (const path of files(paths, file, metadata, after)) {
    count += scan(path)
    // Publish this file before the next input can block or fail.
    flush?.()
  }
  return count

  function scan(path) {
    if (metadata) {
      emit(forms ? JSON.stringify(path) : json || cached ? {path} : path)
      return 1
    }
    const adapted = viewKind(path)
    if (adapted && patch) throw new Error(adapted + ' views are read-only')
    const input = cached ? cached(path) : document(session, path, sourceText(path === '-' ? 0 : path), skipped)
    if (!input) return 0
    const {source} = input
    if (spans) return session.spans(request, input, batch, emit)
    const {count, nodes, updated, render} = session.matches(request, input, write || check || revised, mode, batch)
    if (!count) return 0
    if (forms) {
      for (const [start, end] of nodes) emit(source.slice(start, end))
      return count
    }
    if (check) {
      withSourceLayout(path, workspace, layout => {
        try {
          compileStandalone(session.compiler, path, layout.stdin ? 'check' : 'check-source', {layout, source: updated})
        } catch (error) {
          throw new Error(sourceDiagnostic(error.message, layout))
        }
      })
    }
    if (revised) emit(updated)
    else {
      if (write && source !== updated) replaceFile(path, source, updated)
      if (render) render(emit)
      else for (const hit of nodes) emit(hit)
    }
    return count
  }
}

async function serve(session, paths) {
  if (!paths.length || paths.some(path => path === '-' || path.startsWith('--'))) throw new Error(usage)
  const select = selectionSession(session, paths)
  for await (const query of protocolLines(process.stdin)) {
    let reply
    try {
      reply = {ok: true, matches: select(query)}
    } catch (error) {
      reply = {ok: false, diagnostic: error.message}
    }
    if (!process.stdout.write(JSON.stringify(reply) + '\n')) await once(process.stdout, 'drain')
  }
}

if (import.meta.main) {
  try {
    const [progress, ...args] = process.argv.slice(2)
    const compiler = takeCompiler(args) ?? localCompiler()
    const session = standaloneReader(compiler)
    if (args[0] === '--stdio') await serve(session, args.slice(1))
    else {
      const after = progress ? JSON.parse(progress).split('/') : undefined
      if (!run(args, session, undefined, after) && !after) process.exitCode = 1
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
