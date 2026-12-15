import {takeCompiler} from './standalone.mjs'
import {localCompiler} from './local-compiler.mjs'
import {rangesOf, standaloneReader} from './reader.mjs'
import {spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {basename, join} from 'node:path'
import {lstatSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {createCompilerSession} from './compiler-session.mjs'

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
  let [selector] = roots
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
  const table = parseTable(selector, query)
  if (table) return {table, replacement, file}
  if (session.compileSelector) {
    const expression = scoped ?? query.slice(selector.start, selector.end)
    return {replacement, file, ...session.compileSelector(expression)}
  }
  return {replacement, file, ...bootstrapSelector(selector, query)}
}

// The reference compiler exposes ranges only.
function bootstrapSelector(selector, query) {
  let required = ''
  const parts = []
  function visit(expr, direct) {
    const [, ...args] = expr.children
    if (expr.head === 'child' || expr.head === 'inside') {
      if (args.length < 2) throw new Error(expr.head + ' needs at least two selectors')
      args.forEach((arg, i) => visit(arg, i === 0 ? direct : expr.head === 'child'))
    } else if (expr.head === 'form' && args.length <= 2 && (!args.length || args[0].atom !== null) && !args[1]?.group) {
      const [head, name] = args.map(arg => arg.atom)
      // Only unquoted tokens must occur verbatim in the source.
      for (const token of [head, name]) if (token?.length > required.length) required = token
      parts.push({direct, match: node => node.group && (head === undefined || node.head === head) &&
        (name === undefined || (name === null ? node.children[1]?.literal === args[1].literal : node.name === name))})
    } else if ((expr.head === 'at' || expr.head === 'path') && args.length === 1) {
      const offset = Number(args[0].atom)
      if (!/^\d+$/.test(args[0].atom) || offset > 2147483647) throw new Error('Expected a nonnegative decimal i32 offset')
      const covers = node => node.start <= offset && offset < node.end
      parts.push({direct, match: expr.head === 'path' ? covers : node => covers(node) && !node.children.some(covers)})
    } else if (expr.head === 'atom' && args.length === 1 && args[0].atom !== null) {
      if (args[0].atom.length > required.length) required = args[0].atom
      parts.push({direct, match: node => node.atom === args[0].atom})
    } else {
      throw new Error('Invalid selector: ' + query.slice(expr.start, expr.end))
    }
  }
  let enclosing
  if (selector.head === 'enclosing') {
    const [, scope, target] = selector.children
    if (selector.children.length !== 3 || scope.head !== 'form') {
      throw new Error('Expected (enclosing (form ...) SELECTOR)')
    }
    visit(scope, false)
    enclosing = parts.pop().match
    selector = target
  }
  visit(selector, false)
  return {parts, enclosing, required}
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

// Resolve columns from a written struct.
// Never evaluate a constructor, initializer or predicate while inspecting a data module.
function parseTable(expr, query) {
  const filters = []
  let column
  if (expr.head === 'column') {
    const [, rows, field] = expr.children
    if (expr.children.length !== 3 || !field.atom) throw new Error('Expected (column ROWS FIELD)')
    column = field.atom
    expr = rows
  }
  while (expr.head === 'where') {
    const [, rows, field, value] = expr.children
    if (expr.children.length !== 4 || !field.atom) throw new Error('Expected (where ROWS FIELD VALUE)')
    filters.push({field: field.atom, value: shape(value, query)})
    expr = rows
  }
  if (expr.head !== 'rows' && !column && !filters.length) return
  if (expr.head !== 'rows' || expr.children.length !== 2 || !expr.children[1].atom) {
    throw new Error('Expected (rows STRUCT)')
  }
  return {name: expr.children[1].atom, filters, column}
}

// Compare written tokens and delimiters, ignoring comments and separators.
function shape(node, source) {
  if (!node.group) return source.slice(node.start, node.end)
  return source[node.start] + node.children.map(child => shape(child, source)).join(' ') + source[node.end - 1]
}

function selectRows(roots, source, table) {
  const {name, filters, column} = table
  const declarations = roots.filter(n => n.head === 'struct' && n.children[1]?.atom === name)
  const fields = declarations[0]?.children[2]
  if (declarations.length !== 1 || !fields || source[fields.start] !== '[') {
    throw new Error('Expected one local struct declaration for ' + name)
  }
  const names = fields.children.map(n => n.head)
  if (names.some((field, i) => !field || field === 'mut' || fields.children[i].children.length !== 2) ||
      new Set(names).size !== names.length) throw new Error('Expected distinct immutable fields in ' + name)
  function index(field) {
    const i = names.indexOf(field)
    if (i === -1) throw new Error('Unknown column ' + name + '.' + field)
    return i + 2
  }
  const conditions = filters.map(({field, value}) => ({at: index(field), value}))
  const output = column && index(column)
  const rows = select(roots, [{match: n => n.head === 'new' && n.children[1]?.atom === name}])
  const hits = []
  for (const row of rows) {
    const cells = row.children
    if (cells.length !== names.length + 2 || source[cells[2]?.start] === '{') {
      throw new Error('Expected ' + names.length + ' positional fields for ' + name)
    }
    if (conditions.every(({at, value}) => shape(cells[at], source) === value)) {
      hits.push(output ? cells[output] : row)
    }
  }
  return hits.sort((a, b) => a.start - b.start)
}

function select(roots, parts, enclosing) {
  const pending = roots.slice().reverse()
  const chain = parts.length > 1
  const stack = []
  const hits = []
  const owners = new Set()
  while (pending.length) {
    const node = pending.pop()
    // The dX reader gives nested, non-overlapping sibling ranges in source order.
    // Keep one frame per open group, even for very deeply nested input.
    while (stack.length && stack.at(-1).end <= node.start) stack.pop()
    const outer = stack.at(-1)
    const matches = chain && parts.map(({match, direct}, i) =>
      (i === 0 || (direct ? outer?.matches : outer?.seen)?.[i - 1]) && match(node))
    if (chain ? matches.at(-1) : parts[0].match(node)) {
      if (!enclosing) hits.push(node)
      else if (outer?.owner) owners.add(outer.owner)
    }
    if (node.children.length) {
      if (chain || enclosing) {
        const seen = chain && matches.map((value, i) => value || outer?.seen[i])
        const owner = enclosing && enclosing(node) ? node : outer?.owner
        stack.push({end: node.end, matches, seen, owner})
      }
      for (let i = node.children.length - 1; i >= 0; i--) pending.push(node.children[i])
    }
  }
  // An inner match can precede the first direct hit in its outer scope.
  return enclosing ? [...owners].sort((a, b) => a.start - b.start) : hits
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

const usage = 'Usage: dx select [--compiler FILE.wasm] {--stdio | [--json|--forms|--spans] [--write] QUERY} FILE...'

function readSource(session, label, source, indexed) {
  return indexed ? session.document(label, source) : tree(session, label, source)
}

// Re-read every selected file and compare its complete text before reusing a tree.
// Limit both the number of paths and the total number of retained source units.
function cachedTrees(session) {
  const maxUnits = 4 * 1024 * 1024
  const entries = new Map()
  let size = 0
  function remove(path) {
    size -= entries.get(path).source.length
    entries.delete(path)
  }
  return (path, source, indexed) => {
    const old = entries.get(path)
    if (old) remove(path)
    const roots = old?.source === source && old.indexed === indexed ? old.roots : readSource(session, path, source, indexed)
    if (source.length <= maxUnits) {
      entries.set(path, {source, roots, indexed})
      size += source.length
      while (size > maxUnits || entries.size > 512) remove(entries.keys().next().value)
    }
    return roots
  }
}

/**
 * Runs a structural query and prints matches or previews edits.
 * Only `--write` applies replacements.
 */
export function run(args, session, print = console.log) {
  let json = false, forms = false, spans = false, write = false
  while (args[0]?.startsWith('--')) {
    const flag = args.shift()
    if (flag === '--json') json = true
    else if (flag === '--forms') forms = true
    else if (flag === '--spans') spans = true
    else if (flag === '--write') write = true
    else throw new Error(usage)
  }
  const [query, ...paths] = args
  if (!paths.length || (write && paths.length !== 1)) throw new Error(usage)
  if (spans && (forms || json || write)) throw new Error(usage)
  if (forms && json) throw new Error('--forms requires a read-only query without --json')
  return execute(session, query, paths, {forms, spans, write}, (hit, path) => {
    if (forms || spans) return print(hit)
    if (json) return print(JSON.stringify(hit))
    if (hit.line === undefined) return print(hit.path)
    const suffix = hit.replacement === undefined ? '' : ' => ' + hit.replacement
    print(`${path}:${hit.line}:${hit.column}: ${hit.text}${suffix}`)
  })
}

// Table views and the bootstrap matcher supply ranges without a dX document.
function patchRanges(session, path, source, hits, replacement) {
  let end = 0, updated = ''
  const expected = new Set()
  for (const hit of hits) {
    if (hit.start < end) throw new Error('Overlapping matches in ' + path)
    updated += source.slice(end, hit.start)
    expected.add(updated.length)
    updated += replacement
    end = hit.end
  }
  updated += source.slice(end)
  const ranges = rangesOf(session, path, updated)
  for (const [a, b] of ranges) if (b - a === replacement.length) expected.delete(a)
  if (expected.size) throw new Error('Replacement would merge with adjacent syntax')
  return updated
}

function execute(session, query, paths, {forms, spans, write, cached}, emit) {
  const {parts, table, replacement, file, metadata, enclosing, required, plan} = parse(session, query)
  if (spans && (metadata || replacement !== undefined)) throw new Error('--spans requires a read-only query over source forms')
  if (forms && replacement !== undefined) throw new Error('--forms requires a read-only query')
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
    const source = adapted ? jsonTree(path, raw, session.compiler) : raw
    const label = adapted ? path + '#sexp' : path
    const roots = cached ? cached(label, source, !!plan) : readSource(session, label, source, !!plan)
    // Parse even the files we can skip so malformed input always produces a diagnostic.
    if (required && !source.includes(required)) continue
    const {nodes, updated} = plan ? session.matches(plan, roots, source, replacement, write)
      : {nodes: table ? selectRows(roots, source, table) : select(roots, parts, enclosing)}
    if (forms || spans) {
      const file = spans ? JSON.stringify(label) : null
      for (const {start, end} of nodes) emit(spans ? `(span ${file} ${start} ${end})` : source.slice(start, end))
      count += nodes.length
      continue
    }
    const hits = records(label, source, nodes)
    count += hits.length
    if (replacement !== undefined && hits.length) {
      const edited = plan ? updated : patchRanges(session, path, source, hits, replacement)
      for (const hit of hits) hit.replacement = replacement
      if (write && source !== edited) replaceFile(path, source, edited)
    }
    for (const hit of hits) emit(hit, path)
  }
  return count
}

async function serve(session, paths) {
  if (!paths.length || paths.some(path => path === '-' || path.startsWith('--'))) throw new Error(usage)
  const cached = cachedTrees(session)
  for await (const query of createInterface({input: process.stdin, crlfDelay: Infinity})) {
    let reply
    try {
      const matches = []
      execute(session, query, paths, {cached}, match => matches.push(match))
      reply = {ok: true, matches}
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
    const session = compiler ? standaloneReader(compiler) : createCompilerSession(sourceText)
    if (args[0] === '--stdio') await serve(session, args.slice(1))
    else if (!run(args, session)) process.exitCode = 1
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
