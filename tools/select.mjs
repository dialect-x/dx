import {compileStandalone, sourceDiagnostic, takeCompiler, withSourceLayout} from './standalone.mjs'
import {localCompiler} from './local-compiler.mjs'
import {standaloneReader, writePreview} from './reader.mjs'
import {basename} from 'node:path'
import {
  closeSync, fchmodSync, lstatSync, openSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs'
import {randomUUID} from 'node:crypto'

const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})

/**
 * Reads strict UTF-8 and preserves a leading byte order mark.
 */
function sourceText(path) {
  return decoder.decode(readFileSync(path))
}

/**
 * Replaces a regular file with a single link and retains its read, write and execute bits.
 * Checks the original text again before renaming the temporary file over it.
 */
function replaceFile(path, before, after) {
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
// Mirror repository-path/directory-label when the host enumerates a directory.
function directoryPrefix(path) {
  const parts = path.split('/').filter(part => part && part !== '.')
  return (path.startsWith('/') ? '/' : '') + (parts.length ? parts.join('/') + '/' : '')
}

const sourceFile = path => /\.(dx|sexp)$/.test(path) || basename(path) === 'dx.lib'

/**
 * Enumerates structural query candidates in sorted directory order.
 * Skips hidden entries, build output and installed Node dependencies.
 * @param all Includes every visible file for metadata or an explicitly named data view.
 */
export function* files(paths, file, all) {
  function* visit(path, directory, nested) {
    if (directory) {
      const entries = readdirSync(path, {withFileTypes: true})
      const prefix = nested ? path + '/' : directoryPrefix(path)
      entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === '_build' || entry.name === 'node_modules') continue
        if (entry.isDirectory() || entry.isFile()) yield* visit(prefix + entry.name, entry.isDirectory(), true)
      }
    } else if ((file === undefined || basename(path) === file) &&
        (!nested || all || sourceFile(path))) {
      yield path
    }
  }
  for (const root of paths) {
    yield* visit(root, root !== '-' && lstatSync(root).isDirectory(), false)
  }
}

/**
 * Runs a structural query and prints matches or previews edits.
 * Only `--write` applies replacements.
 */
export function run(args, session, print) {
  const {request, mode, paths, workspace, write, check} = session.command(args)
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
  print ??= mode === 'source' ? writePreview : line
  const emit = mode === 'details' ? hit => print(JSON.stringify(hit)) : print
  return execute(session, request, paths, {mode, batch, write, check, workspace}, emit, flush)
}

function execute(session, request, paths, {mode, batch, write, check, workspace}, emit, flush) {
  const {patch, file, metadata} = request
  const revised = mode === 'source'
  if ((check || revised) && paths[0] !== '-' && !lstatSync(paths[0]).isFile()) {
    throw new Error('Expected one regular file or -')
  }
  if (write && (paths[0] === '-' || !lstatSync(paths[0]).isFile())) throw new Error('Cannot write a directory, link or stream')
  let count = 0
  const all = metadata || (file !== undefined && !!session.viewKind(file))
  for (const path of files(paths, file, all)) {
    count += scan(path)
    // Publish this file before the next input can block or fail.
    flush?.()
  }
  return count

  function scan(path) {
    if (metadata) {
      emit(mode === 'forms' ? JSON.stringify(path) : mode === 'details' ? {path} : path)
      return 1
    }
    const adapted = patch && !sourceFile(path) && session.viewKind(path)
    if (adapted) throw new Error(adapted + ' views are read-only')
    const input = session.document(path, sourceText(path === '-' ? 0 : path),
      {groups: request.groups, room: -1})
    if (!input) return 0
    const {source} = input
    if (mode === 'spans') return session.spans(request, input, batch, emit)
    const {count, nodes, updated, render} = session.matches(request, input, write || check || revised, mode, batch)
    if (!count) return 0
    if (mode === 'forms') {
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

if (import.meta.main) {
  try {
    const args = process.argv.slice(2)
    const compiler = takeCompiler(args) ?? localCompiler()
    const session = standaloneReader(compiler)
    if (!run(args, session)) process.exitCode = 1
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
