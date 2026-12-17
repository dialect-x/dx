import {compileStandalone, sourceDiagnostic, takeCompiler, withSourceLayout} from './standalone.mjs'
import {localCompiler} from './local-compiler.mjs'
import {rangesOf, standaloneReader} from './reader.mjs'
import {spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {basename, join} from 'node:path'
import {lstatSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'

/**
 * Reads strict UTF-8 and preserves a leading byte order mark.
 */
export function sourceText(path) {
  return new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(readFileSync(path))
}

/**
 * Replaces a regular file with a single link.
 * Checks the original text again before renaming the temporary file over it.
 */
export function replaceFile(path, before, after) {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.nlink !== 1) throw new Error('Refusing to replace a link or special file')
  const temp = path + '.' + randomUUID()
  writeFileSync(temp, after, {flag: 'wx', mode: stat.mode & 0o777})
  try {
    if (sourceText(path) !== before) throw new Error('File changed during edit')
    renameSync(temp, path)
  } catch (error) {
    unlinkSync(temp)
    throw error
  }
}

// The compiler emits children before parents.
// Keep only written forms so queries never see synthetic list/map heads introduced by reader sugar.
function tree(session, path, source) {
  const roots = []
  for (const [start, end] of rangesOf(session, path, source)) {
    const group = '([{'.includes(source[start])
    const children = []
    if (group) {
      while (roots.length && roots.at(-1).start > start) children.push(roots.pop())
      children.reverse()
    }
    const atom = group || source[start] === '"' ? null : source.slice(start, end)
    const head = source[start] === '(' ? children[0]?.atom : null
    const name = children[1]?.atom ?? children[1]?.children[0]?.atom
    const literal = source[start] === '"' ? JSON.parse(source.slice(start, end)) : undefined
    roots.push({start, end, group, atom, head, name, literal, children})
  }
  return roots
}

function parse(session, query) {
  const roots = tree(session, '<selector>', query)
  if (roots.length !== 1) throw new Error('Expected one selector or patch')
  const [root] = roots
  if (root.head === 'patch') {
    const clauses = root.children.slice(1)
    if (!clauses.length || clauses.some(item => item.head !== 'replace')) {
      throw new Error('Expected (patch (replace SELECTOR FORM) ...)')
    }
    const rules = clauses.map(item => parseClause(query, item))
    const file = rules[0].file
    if (rules.some(rule => !rule.expression || rule.file !== file)) {
      throw new Error('A patch requires source selectors with the same file scope')
    }
    return {file, ...session.compilePatch(rules)}
  }
  const rule = parseClause(query, root)
  if (!rule.expression) return rule
  const compiled = rule.replacement === undefined ? session.compileSelector(rule.expression) : session.compilePatch([rule])
  return {file: rule.file, ...compiled}
}

function parseClause(query, selector) {
  let replacement
  if (selector.head === 'replace') {
    if (selector.children.length !== 3) throw new Error('Expected (replace SELECTOR FORM)')
    const [, target, value] = selector.children
    selector = target
    replacement = query.slice(value.start, value.end)
  }
  let file, scoped
  if (selector.head === 'inside' && selector.children[1]?.head === 'file') {
    const [, scope, ...rest] = selector.children
    if (!rest.length) throw new Error('Expected a selector inside file')
    file = fileName(scope)
    if (rest.length > 1) scoped = '(inside ' + query.slice(rest[0].start, rest.at(-1).end) + ')'
    selector = rest.length === 1 ? rest[0] : {...selector, children: [selector.children[0], ...rest]}
  } else if (selector.head === 'file') {
    if (replacement !== undefined) throw new Error('File selectors are read-only')
    return {file: fileName(selector), metadata: true}
  }
  const expression = scoped ?? query.slice(selector.start, selector.end)
  return {replacement, file, expression}
}

function fileName(expr) {
  if (expr.children.length === 1) return undefined
  if (expr.children.length !== 2 || expr.children[1].literal === undefined) {
    throw new Error('Expected (file) or (file "basename")')
  }
  return expr.children[1].literal
}

// Directory searches enter source files by default.
// Only run an adapter for a directly requested file or an explicit filename filter.
/**
 * Enumerates structural query candidates in sorted directory order.
 * Skips hidden entries, build output and installed Node dependencies.
 */
export function* files(paths, file, metadata) {
  function* visit(path, directory, nested) {
    if (directory) {
      const entries = readdirSync(path, {withFileTypes: true})
      entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === '_build' || entry.name === 'node_modules') continue
        if (entry.isDirectory() || entry.isFile()) yield* visit(join(path, entry.name), entry.isDirectory(), true)
      }
    } else if ((file === undefined || basename(path) === file) &&
        (!nested || metadata || basename(path) === 'dx.lib' || /\.(dx|sexp)$/.test(path) || (file && file.endsWith('.json')))) {
      yield path
    }
  }
  for (const root of paths) yield* visit(root, root !== '-' && lstatSync(root).isDirectory(), false)
}

function jsonTree(path, input, compiler) {
  const dx = fileURLToPath(new URL('../dx', import.meta.url))
  const script = fileURLToPath(new URL('./json-sexp.dx', import.meta.url))
  const output = spawnSync(dx, ['run', ...(compiler ? ['--compiler', compiler] : []), script], {input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024})
  if (output.error) throw output.error
  if (output.status !== 0) throw new Error(path + ': ' + output.stderr.trim())
  return output.stdout
}

function records(path, source, hits) {
  let line = 1, column = 1, index = 0
  return hits.map(({start, end, head, name}) => {
    while (index < start) {
      const c = source.codePointAt(index)
      if (c === 13 || c === 10) {
        if (c !== 10 || source[index - 1] !== '\r') line++
        column = 1
      } else column++
      index += c > 65535 ? 2 : 1
    }
    return {path, line, column, start, end, text: source.slice(start, end), ...(head ? {head, name} : {})}
  })
}

const usage = 'Usage: dx select [--compiler FILE.wasm] {--stdio | [--json|--forms|--spans|--source] [--check [--workspace DIR]] [--write] QUERY} FILE...'

function document(session, path, raw) {
  const adapted = path.endsWith('.json')
  const source = adapted ? jsonTree(path, raw, session.compiler) : raw
  const label = adapted ? path + '#sexp' : path
  return {raw, label, source, roots: session.document(label, source), units: source.length + (adapted ? raw.length : 0)}
}

/**
 * Reuses parsed documents across read-only requests over the same paths.
 * Compares complete file contents before each reuse and bounds both paths and UTF-16 units.
 */
export function selectionSession(session, paths, {maxUnits = 8 * 1024 * 1024, maxFiles = 1024} = {}) {
  const entries = new Map()
  let size = 0
  function remove(path) {
    size -= entries.get(path).units
    entries.delete(path)
  }
  return query => {
    const request = parse(session, query)
    const missing = new Set(entries.keys())
    const matches = []
    function cached(path, raw) {
      missing.delete(path)
      const old = entries.get(path)
      if (old?.raw === raw) return old
      if (old) remove(path)
      const item = document(session, path, raw)
      // Eviction on overflow would discard every hit on the next ordered scan.
      if (entries.size < maxFiles && size + item.units <= maxUnits) {
        entries.set(path, item)
        size += item.units
      }
      return item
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
 */
export function run(args, session, print) {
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
  print ??= revised ? text => process.stdout.write(text) : console.log
  return execute(session, parse(session, query), paths, {forms, spans, revised, write, check, workspace}, (hit, path) => {
    if (revised || forms || spans) return print(hit)
    if (json) return print(JSON.stringify(hit))
    if (hit.line === undefined) return print(hit.path)
    const suffix = hit.replacement === undefined ? '' : ' => ' + hit.replacement
    print(`${path}:${hit.line}:${hit.column}: ${hit.text}${suffix}`)
  })
}

function execute(session, request, paths, {forms, spans, revised, write, check, workspace, cached}, emit) {
  const {replacement, file, metadata, required, plan} = request
  if (spans && (metadata || replacement !== undefined)) throw new Error('--spans requires a read-only query over source forms')
  if (forms && replacement !== undefined) throw new Error('--forms requires a read-only query')
  if (check && replacement === undefined) throw new Error('--check requires a replace patch')
  if (revised && replacement === undefined) throw new Error('--source requires a replace patch')
  if ((check || revised) && paths[0] !== '-' && !lstatSync(paths[0]).isFile()) {
    throw new Error('Expected one regular file or -')
  }
  if (write && replacement === undefined) throw new Error('--write requires a replace patch')
  if (write && (paths[0] === '-' || !lstatSync(paths[0]).isFile())) throw new Error('Cannot write a directory, link or stream')
  let count = 0
  for (const path of files(paths, file, metadata)) {
    if (metadata) {
      emit(forms ? JSON.stringify(path) : {path})
      count++
      continue
    }
    const adapted = path.endsWith('.json')
    if (adapted && replacement !== undefined) throw new Error('JSON views are read-only')
    const raw = sourceText(path === '-' ? 0 : path)
    const {label, source, roots} = cached ? cached(path, raw) : document(session, path, raw)
    // Parse even the files we can skip so malformed input always produces a diagnostic.
    if (required && !source.includes(required)) continue
    const {nodes, updated} = session.matches(plan, roots, source, replacement, write || check || revised)
    if (forms || spans) {
      const file = spans ? JSON.stringify(label) : null
      for (const {start, end} of nodes) emit(spans ? `(span ${file} ${start} ${end})` : source.slice(start, end))
      count += nodes.length
      continue
    }
    if (!nodes.length) continue
    count += nodes.length
    if (check) {
      withSourceLayout(path, workspace, layout => {
        try {
          compileStandalone(session.compiler, path, layout.stdin ? 'check' : 'check-source', {layout, source: updated})
        } catch (error) {
          throw new Error(sourceDiagnostic(error.message, layout))
        }
      })
    }
    if (revised) {
      emit(updated, path)
      continue
    }
    const hits = records(label, source, nodes)
    if (replacement !== undefined) {
      for (const [i, hit] of hits.entries()) hit.replacement = replacement[nodes[i].rule]
      if (write && source !== updated) replaceFile(path, source, updated)
    }
    for (const hit of hits) emit(hit, path)
  }
  return count
}

async function serve(session, paths) {
  if (!paths.length || paths.some(path => path === '-' || path.startsWith('--'))) throw new Error(usage)
  const select = selectionSession(session, paths)
  for await (const query of createInterface({input: process.stdin, crlfDelay: Infinity})) {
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
    const args = process.argv.slice(2)
    const compiler = takeCompiler(args) ?? localCompiler()
    const session = standaloneReader(compiler)
    if (args[0] === '--stdio') await serve(session, args.slice(1))
    else if (!run(args, session)) process.exitCode = 1
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
