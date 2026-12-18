import {localCompiler} from './local-compiler.mjs'
import {readdirSync, statSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {isTestFile, readFile} from './check-source.mjs'
import {catalogReader} from './documentation.mjs'
import {availableParallelism} from 'node:os'
import {compileTests} from './test-compiler.mjs'

const usage = 'Usage: dx test [--compiler FILE.wasm [--workspace DIR]] [--list] [--filter TEXT] [--seed N] [--cases N] [--jobs N] [FILE | DIR ...]'
let list = false
let filter = ''
let firstSeed = 0
let cases = 100
const memoryJobs = Math.floor(process.availableMemory() / 2 ** 30)
let jobs = Math.max(1, Math.min(8, availableParallelism(), memoryJobs))
const paths = []
const args = process.argv.slice(2)
const standalone = {}
if (args[0] === '--compiler' && args[1]) standalone.compiler = resolve(args.splice(0, 2)[1])
if (args[0] === '--workspace' && args[1]) standalone.workspace = resolve(args.splice(0, 2)[1])
for (let i = 0; i < args.length; i++) {
  const arg = args[i]
  if (arg === '--list') list = true
  else if (arg === '--filter' && i + 1 < args.length) filter = args[++i]
  else if (arg === '--seed' || arg === '--cases' || arg === '--jobs') {
    const raw = args[++i]
    const n = Number(raw)
    const min = arg === '--seed' ? -2147483648 : 1
    if (!/^-?[0-9]+$/.test(raw) || n < min || n > 2147483647) {
      console.error(`${arg} expects an integer in ${min}..2147483647`)
      process.exit(2)
    }
    if (arg === '--seed') firstSeed = n
    else if (arg === '--jobs') jobs = n
    else cases = n
  } else if (arg === '--help' || arg === '-h') {
    console.log(usage)
    process.exit(0)
  } else if (arg === '--') {
    paths.push(...args.slice(i + 1))
    break
  } else if (arg.startsWith('-')) {
    console.error(usage)
    process.exit(2)
  } else paths.push(arg)
}

const files = new Map()
function discover(path) {
  if (!statSync(path).isDirectory()) {
    files.set(resolve(path), path)
    return
  }
  const entries = readdirSync(path, {withFileTypes: true})
  entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
  for (const entry of entries) {
    const name = entry.name
    if (name.startsWith('.') || name === '_build' || name === 'node_modules') continue
    if (entry.isDirectory() || (entry.isFile() && isTestFile(name))) {
      discover(join(path, name))
    }
  }
}

async function instantiate(module, wasi) {
  if (!wasi) return new WebAssembly.Instance(module)
  const {WASI} = await import('node:wasi')
  const host = new WASI({version: 'preview1', args: ['dx-test'], env: {}, preopens: {}, returnOnExit: true})
  const imports = host.getImportObject()
  imports.wasi_snapshot_preview1.proc_exit = code => { throw new Error('exit ' + code) }
  const instance = new WebAssembly.Instance(module, imports)
  host.initialize(instance)
  return instance
}

function readText(exports, value, start, end) {
  const unit = exports['dx.failure:unit']
  let text = ''
  for (let i = start; i < end; i++) text += String.fromCharCode(unit(value, i))
  return text
}

function textDifference(exports, actual, expected) {
  const length = exports['dx.failure:length']
  const unit = exports['dx.failure:unit']
  const shared = Math.min(length(actual), length(expected))
  let at = 0
  while (at < shared && unit(actual, at) === unit(expected, at)) at++
  if (at === length(actual) && at === length(expected)) {
    return '\n  both values display as ' + excerpt(actual)
  }
  // A pair of supplementary scalars can share just their high surrogate.
  if (at && (unit(actual, at - 1) & 0xfc00) === 0xd800) at--
  function excerpt(value) {
    const size = length(value)
    let start = Math.max(0, at - 80)
    if (start && (unit(value, start) & 0xfc00) === 0xdc00) start--
    let end = Math.min(size, at + 80)
    if (end < size && (unit(value, end) & 0xfc00) === 0xdc00) end++
    const text = readText(exports, value, start, end)
    return (start ? '…' : '') + JSON.stringify(text) + (end < size ? '…' : '')
  }
  return '\n  expected: ' + excerpt(expected) + '\n    actual: ' + excerpt(actual) +
    '\n  first difference at UTF-16 offset ' + at
}

function number(value) {
  return Object.is(value, -0) ? '-0' : String(value)
}

function comparison(exports) {
  for (const kind of ['i32', 'i64', 'f32', 'f64', 'bool', 'text']) {
    const read = exports['dx.failure:' + kind]
    if (!read) continue
    const [tag, actual, expected] = read()
    if (tag) {
      if (kind === 'text' && tag === 2) {
        const report = readText(exports, actual, 0, exports['dx.failure:length'](actual))
        return '\n  validation: ' + report
      }
      if (kind === 'bool') return '\n  expected: ' + Boolean(expected) + '\n    actual: ' + Boolean(actual)
      if (kind === 'text') return textDifference(exports, actual, expected)
      return '\n  expected: ' + number(expected) + '\n    actual: ' + number(actual)
    }
  }
  return ''
}

let selected = 0
let failed = 0
let errors = 0
let documentation
function* entries(file) {
  if (!/\.md$/i.test(file)) {
    const input = file.endsWith('.dx') && readFile(file)
    if (!input || !input.includes('@example')) {
      yield undefined
      return
    }
    documentation ??= catalogReader(standalone.compiler)
    const source = documentation.exampleSource(input)
    yield source === undefined ? undefined : {index: 0, source}
    return
  }
  const source = readFile(file)
  documentation ??= catalogReader(standalone.compiler)
  let index = 0
  for (const block of documentation.codeBlocks(source)) {
    if (block.language !== 'dx') continue
    const body = source.slice(block.start, block.end)
    index++
    if (!body.includes('test')) continue
    // Preserve diagnostic and test body locations without temporary files.
    yield {index, source: '\n'.repeat(block.line) + body}
  }
}

const matchesFilter = ([name]) => name.includes(filter)

async function run(file, {module, tests}) {
  const matches = tests.filter(matchesFilter)
  if (!matches.length) return
  if (list) {
    for (const [name, , line, column] of matches) console.log(`${file}:${line}:${column} ${name}`)
    selected += matches.length
    return
  }
  const wasi = WebAssembly.Module.imports(module).some(i => i.module === 'wasi_snapshot_preview1')
  for (const [name, label, line, column, expression] of matches) {
    selected++
    let property = false
    let count = 1
    for (let i = 0; i < count; i++) {
      const seed = (firstSeed + i) | 0
      let reason = 'returned false'
      let details = ''
      try {
        const instance = await instantiate(module, wasi)
        const check = instance.exports[label]
        // The test ABI has either no arguments or a single i32 seed.
        property = check.length === 1
        count = property ? cases : 1
        if ((property ? check(seed) : check()) === 1) {
          if (i + 1 === count) {
            const suffix = property ? ` (${count} ${count === 1 ? 'case' : 'cases'})` : ''
            console.log(`ok ${file} · ${name}${suffix}`)
          }
          continue
        }
        details = comparison(instance.exports)
      } catch (error) {
        reason = error.message ?? String(error)
      }
      failed++
      const replay = property ? `\n  case ${i + 1} of ${count}, replay with --seed ${seed} --cases 1` : ''
      console.error(`${file}:${line}:${column}: FAIL ${name} (${reason})\n  ${expression}${details}${replay}`)
      break
    }
  }
}

function* suites() {
  for (const file of files.values()) {
    try {
      for (const block of entries(file)) yield {file, block}
    } catch (error) {
      yield {file, error: error.message}
    }
  }
}

try {
  standalone.compiler ??= localCompiler()
  standalone.lowMemory = jobs > memoryJobs
  for (const path of paths.length ? paths : ['.']) discover(path)
  if (files.size) {
    const broken = new Set()
    for await (const {file, result, error} of compileTests(suites(), list, jobs, standalone, matchesFilter)) {
      let message = error ?? result.error
      if (message === undefined) {
        try { await run(file, result) }
        catch (err) { message = err.message }
      }
      if (message !== undefined) {
        broken.add(file)
        console.error(message.includes(file) ? message : file + ": " + message)
      }
    }
    errors = broken.size
  }
  if (!selected && !errors) {
    console.error(filter ? 'No tests match ' + JSON.stringify(filter) : 'No tests found')
    process.exitCode = 1
  }
  if (!list && selected) console.log(`${selected - failed} passed, ${failed} failed, ${errors} file error${errors === 1 ? '' : 's'}`)
  if (errors || failed) process.exitCode = 1
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
