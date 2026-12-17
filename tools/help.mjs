import {existsSync, readFileSync, readdirSync} from 'node:fs'
import {readFile, SourceError} from './check-source.mjs'
import {builtins} from './builtin-help.mjs'
import {declarations, moduleHeader} from './documentation.mjs'

const commands = {
  run: 'Run a script, build target or Wasm command.',
  build: 'Compile a command or library with optional Wasm or WAT output to stdout (-o -).',
  check: 'Check types and diagnostics.',
  eval: 'Evaluate expressions interactively or from the command line.',
  test: 'Discover and run tests and documentation examples.',
  deps: 'List dependencies.',
  fetch: 'Fetch dependencies and check the lockfile.',
  fmt: 'Format or check dX files and Markdown examples.',
  search: 'Find literal text in files with optional Unicode case folding (-i or --ignore-case).',
  select: 'Query or edit source forms.',
  fix: 'Preview or apply delimiter repairs.',
  type: 'Inspect the type at a source location.',
  definition: 'Locate a declaration.',
  references: 'Find uses of a binding.',
  rename: 'Rename a binding and its references.',
  bindings: 'List bindings in a source file.',
  calls: 'Inspect calls in a source file.',
  effects: 'Explain host access for one or more functions.',
  inspect: 'Inspect a Wasm command and its requested permissions.',
  locate: 'Map Wasm offsets to source positions.',
  recover: 'Recover dX from Wasm (- for stdin) or WAT (--wat - for stdin, requires wasm-tools).',
  upgrade: 'Update a managed installation to the latest release.',
  help: 'Browse commands, standard library documentation and local modules.',
}
const root = new URL('../std/', import.meta.url)
const [synopsis, ...args] = process.argv.slice(2)
const usage = synopsis.split('\n')[0].replace(/^Usage: dx /, '').split(' | dx ')
const sexp = args[0] === '--sexp'
const topics = sexp ? args.slice(1) : args
const modules = readdirSync(root).filter(name => name.endsWith('.dx') && !name.endsWith('.test.dx'))
  .map(name => name.slice(0, -3)).sort()

function fail(message) {
  console.error(message)
  process.exit(2)
}

// An unbuilt checkout must also answer help queries before the first compiler download.
function checkoutCatalog(source) {
  const members = []
  for (const {head, markdown, tail, fields, row, offset, nameOffset} of declarations(source, true)) {
    // Match the public declaration kinds in pkg/documentation/declaration.dx.
    if (fields.length < 2 || !['fn', 'struct', 'enum', 'struct/opaque', 'enum/opaque', 'type/alias',
      'trait', 'trait/view', 'import/fn', 'import/values', 'memory'].includes(head)) continue
    if (head === 'fn' && fields.length < 4) continue
    const symbol = fields[1].match(/^[ (]*([^\s()]+)/)?.[1] ?? ''
    const limit = head === 'fn' ? fields.length - 1 : head.endsWith('/opaque') ? 2 : fields.length
    const signature = '(' + fields.slice(0, limit).join(' ') + ')'
    members.push({symbol, signature, doc: markdown || tail, line: row + 1, offset, nameOffset})
  }
  return {header: moduleHeader(source)?.markdown, members}
}

function catalogReader() {
  const path = new URL('../lib/catalog.wasm', import.meta.url)
  if (!existsSync(path)) return checkoutCatalog
  const api = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(path))).exports
  function reserve(units) {
    const bytes = units * 2
    const extra = bytes - api.memory.buffer.byteLength
    if (extra > 0) api.memory.grow(Math.ceil(extra / 65536))
    return Buffer.from(api.memory.buffer, 0, bytes)
  }
  return source => {
    reserve(source.length).write(source, 'utf16le')
    const result = api.catalog(source.length)
    const buffer = reserve(api.length(result))
    api['copy-text'](result)
    return JSON.parse(buffer.toString('utf16le'))
  }
}

let readCatalog
function catalog(source) {
  readCatalog ??= catalogReader()
  return readCatalog(source)
}

function library(name) {
  const {header, members} = catalog(readFileSync(new URL(name + '.dx', root), 'utf8'))
  return {header, members: members.concat(builtins(name))}
}

// Keep declarations as queryable forms and quote prose so examples cannot create matches.
function moduleForm(name, header, members, locations = false) {
  const lines = ['(module ' + JSON.stringify(name)]
  if (header) lines.push('  (doc ' + JSON.stringify(header) + ')')
  for (const {symbol, signature, doc, call, line, offset, nameOffset} of members) {
    lines.push('  (member ' + JSON.stringify(name + '/' + symbol),
      '    ' + (call ? '(builtin ' + signature + ')' : signature))
    if (locations) lines.push(`    (location ${line} ${offset} ${nameOffset})`)
    lines.push('    (doc ' + JSON.stringify(doc) + '))')
  }
  return lines.join('\n') + ')'
}

function showLibrary(name, symbol) {
  if (!modules.includes(name)) fail('Unknown module std/' + name + '. Try dx help std.')
  showModule('std/' + name, library(name), symbol, '(import std/' + name + ')', 'std/' + name)
}

function showFile(path, symbol) {
  try {
    const name = path === '-' ? '<stdin>' : path
    const source = readFile(path === '-' ? 0 : path)
    showModule(name, catalog(source), symbol, name, '--file ' + JSON.stringify(path), true)
  } catch (error) {
    if (error instanceof SourceError) fail(error.message)
    throw error
  }
}

function showModule(name, mod, symbol, heading, topic, locations = false) {
  const members = symbol ? mod.members.filter(item => item.symbol === symbol) : mod.members
  if (symbol && !members.length) fail('Unknown symbol ' + symbol + '. Try dx help ' + topic + '.')
  if (sexp) return console.log(moduleForm(name, mod.header, members, locations))
  if (symbol) {
    for (const item of members) {
      if (item.call) console.log('Built-in operation (no import required)\n')
      console.log(item.signature + '\n\n' + item.doc)
    }
    return
  }
  console.log(heading + '\n')
  if (mod.header) console.log(mod.header + '\n')
  let builtIn = false
  for (const item of members) {
    if (item.call && !builtIn) {
      console.log('\nBuilt-in operations (no import required)\n')
      builtIn = true
    }
    console.log(item.signature + '\n  ' + item.doc.split('\n')[0])
  }
}

function help() {
  const [topic, arg, member] = topics
  if (topic === '--file') {
    if (!arg || topics.length > 3 || member === '') fail('Usage: dx help [--sexp] --file FILE [SYMBOL]')
    return showFile(arg, member)
  }
  if (sexp && topic !== 'std' && !topic?.startsWith('std/') && topic !== '--search') {
    fail('Usage: dx help --sexp {std[/MODULE[/SYMBOL]] | --search TERM | --file FILE [SYMBOL]}')
  }
  if (!topics.length || (topics.length === 1 && ['-h', '--help'].includes(topic))) {
    console.log('Usage: dx COMMAND [OPTIONS]\n')
    for (const [name, summary] of Object.entries(commands)) console.log('  ' + name.padEnd(13) + summary)
    console.log('\ndx help COMMAND\ndx help std\ndx help std/array\ndx help std/array/map\ndx help --file FILE [SYMBOL]\ndx help --search TERM\ndx help --sexp std')
    return
  }
  if (topic === '--search' && arg && topics.length === 2) {
    const term = arg.toLowerCase()
    let hits = 0
    for (const name of modules) {
      const {header, members} = library(name)
      const found = members.filter(({symbol, doc}) =>
        ('std/' + name + '/' + symbol + ' ' + doc).toLowerCase().includes(term))
      if (!found.length) continue
      hits += found.length
      if (sexp) console.log(moduleForm('std/' + name, header, found))
      else for (const {symbol, doc} of found) console.log('std/' + name + '/' + symbol + '  ' + doc.split('\n')[0])
    }
    if (!hits) fail('No standard library documentation matches ' + arg + '.')
    return
  }
  if (topic === 'std' && topics.length === 1) {
    if (sexp) return modules.forEach(name => showLibrary(name))
    console.log('Use dx help std/MODULE or dx help std/MODULE/SYMBOL.\n')
    for (const name of modules) console.log('std/' + name)
    return
  }
  if (topic === 'std' && arg && topics.length <= 3) return showLibrary(arg, member)
  const path = /^std\/([^/]+)(?:\/(.+))?$/.exec(topic)
  if (path && topics.length <= (path[2] ? 1 : 2)) return showLibrary(path[1], path[2] ?? arg)
  if (topics.length !== 1 || !Object.hasOwn(commands, topic)) fail('Unknown help topic. Try dx help.')
  console.log(commands[topic] + '\n')
  if (topic === 'upgrade') return console.log('dx upgrade  (quick installs only)')
  if (topic === 'help') {
    console.log('dx help [COMMAND | [--sexp] {std[/MODULE[/SYMBOL]] | --search TERM | --file FILE [SYMBOL]}]')
    console.log('Use --file - to read source from stdin. Local help reads declarations without resolving imports.')
    return
  }
  if (topic === 'eval') {
    console.log("Try dx eval '(i31/from-i32 -1)' or omit the expression for an interactive session.")
    console.log('Each expression starts with fresh bindings and can use builtins without imports.')
    console.log(`Try dx eval --import std/path '(path/resolve "src/lib" "../main.dx")' to use a standard module.`)
    console.log('Repeat --import for more standard modules.')
    console.log('Workspace imports and host calls are unavailable.')
    console.log('Use --type to check an expression and print its inferred type without running it.')
    console.log('Use --stdio for one JSON reply per input line and put --timeout MS before --stdio.')
    console.log('Pair fields, array elements, variant payloads and SIMD bytes share a 16-slot budget per result.')
    console.log('Nullable integers, text and arrays display null when absent.\n')
  }
  if (['check', 'type', 'definition', 'references', 'rename', 'effects', 'bindings', 'calls'].includes(topic)) {
    console.log('Use - to read dX from stdin. Use --workspace DIR for local imports.\n')
  }
  if (topic === 'check') {
    console.log('With --stdio FILE, send check for the saved file or check-source followed by a JSON string for one unsaved revision.')
    console.log('Append a checker query after the JSON string to inspect the revision, for example type --with-definition --select (atom main).')
    console.log('Use rename POSITION NAME for a checked preview in the source field without writing a file.')
    console.log('Use patch (replace QUERY FORM) ... to check simultaneous edits and return the revised source.')
    console.log('Each line receives one JSON reply.\n')
  }
  if (topic === 'fmt') console.log('Use - to format dX from stdin and write to stdout or --check - to check without printing the source.\n')
  if (topic === 'select') {
    console.log('Use --source to print the complete revised file or pass - to read source from stdin.')
    console.log('Use --check to type-check the patch before printing it or applying it with --write.\n')
  }
  if (topic === 'type') {
    console.log('Use --with-definition to get type and definition together for each offset or selected atom.')
    console.log('Use --sexp with --select to query written names, spans, types and function results.\n')
  }
  if (topic === 'build') {
    console.log('Use --module - to read dX from stdin and write to stdout unless -o FILE is given.')
    console.log('Standard imports work directly. Use --workspace DIR before --module for local imports.\n')
  }
  if (topic === 'run') {
    console.log('Start a script with #!/usr/bin/env dx and run chmod +x FILE to execute it directly.')
    console.log('Use a .dx filename or an extensionless name with a shebang.\n')
  }
  for (const line of usage) {
    const [modes] = line.split(' ')
    if (modes.replace(/[{}]/g, '').split('|').includes(topic)) console.log('dx ' + topic + line.slice(modes.length))
  }
}
help()
