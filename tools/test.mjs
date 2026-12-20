import {localCommand} from './local-compiler.mjs'
import {readdirSync, statSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {isTestFile, readFile} from './check-source.mjs'
import {catalogReader} from './documentation.mjs'
import {availableParallelism} from 'node:os'
import {compileTests, compileTestSource} from './test-compiler.mjs'
import {testRunner} from './test-runtime.mjs'
import {largeTest, testHeap} from './standalone.mjs'

const usage = 'Usage: dx test [--compiler FILE.wasm [--workspace DIR]] [--list] [--filter TEXT] [--seed N] [--cases N] [--jobs N] [FILE | DIR ... | - | --stdin-file FILE.dx]'
function invalidUsage() {
  console.error(usage)
  process.exit(2)
}
let stdin
let list = false
let filter = ''
let firstSeed = 0
let cases = 100
const memoryJobs = Math.floor(process.availableMemory() / 2 ** 30)
let jobs = Math.max(1, Math.min(12, availableParallelism(), memoryJobs))
const paths = []
const args = process.argv.slice(2)
const standalone = {}
if (args[0] === '--compiler' && args[1]) standalone.compiler = resolve(args.splice(0, 2)[1])
if (args[0] === '--workspace' && args[1]) standalone.workspace = resolve(args.splice(0, 2)[1])
for (let i = 0; i < args.length; i++) {
  const arg = args[i]
  if (arg === '--list') list = true
  else if (arg === '-' || arg === '--stdin-file') {
    if (stdin || (arg === '--stdin-file' && !args[i + 1]?.endsWith('.dx'))) invalidUsage()
    stdin = arg === '-' ? '-' : args[++i]
  } else if (arg === '--filter' && i + 1 < args.length) filter = args[++i]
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
  } else if (arg.startsWith('-')) invalidUsage()
  else paths.push(arg)
}
if (stdin && paths.length) invalidUsage()

const files = new Map()
function discover(path) {
  const info = statSync(path)
  if (!info.isDirectory()) {
    const entry = resolve(path)
    files.set(entry, path)
    if (!standalone.lowMemory) standalone.largeTests ||= largeTest(entry, info)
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

const runner = testRunner()
let selected = 0
let failed = 0
let errors = 0
const matchesFilter = ([name]) => name.includes(filter)

async function run(file, {module, tests, moduleBytes, source}, workers) {
  const matches = tests.filter(matchesFilter)
  if (!matches.length) return
  if (list) {
    console.log(matches.map(([name, , line, column]) => `${file}:${line}:${column} ${name}`).join('\n'))
    selected += matches.length
    return
  }
  let index = 0
  const labels = matches.map(([, label]) => label)
  return runner.run({module, moduleBytes, labels, firstSeed, cases}, workers, result => {
    const [name, , line, column, start, end] = matches[index++]
    selected++
    if (result.ok) {
      const suffix = result.property ? ` (${cases} ${cases === 1 ? 'case' : 'cases'})` : ''
      console.log(`ok ${file} · ${name}${suffix}`)
    } else {
      failed++
      console.error(`${file}:${line}:${column}: FAIL ${name} (${result.reason})\n  ${source.slice(start, end)}${result.details}${result.replay}`)
    }
  })
}

function* suites() {
  let reader
  const documentation = file => reader ??= catalogReader(standalone.compiler, testHeap(file, true, standalone))
  for (const file of files.values()) {
    try {
      if (/\.md$/i.test(file)) {
        const source = readFile(file)
        for (const [index, line, start, end] of documentation(file).examples(source, 'test')) {
          // Preserve diagnostic and test body locations without temporary files.
          yield {file, block: {index, source: '\n'.repeat(line) + source.slice(start, end)}}
        }
      } else {
        const source = file.endsWith('.dx') ? readFile(file) : undefined
        // A runnable example needs a marker line followed by a fence.
        // Leave comment and fence recognition to the dX reader.
        const example = source && /@example[\r\n]/.test(source) && documentation(file).exampleSource(source)
        yield example ? {file, block: {index: 0, source: example}} : {file, source}
      }
    } catch (error) {
      yield {file, error: error.message}
    }
  }
}

try {
  if (!standalone.compiler) Object.assign(standalone, localCommand())
  standalone.lowMemory = jobs > memoryJobs
  if (stdin) {
    const suite = compileTestSource(stdin, readFile(0), list, standalone, filter)
    const message = await run(stdin === '-' ? '<stdin>' : stdin, suite, standalone.lowMemory ? 1 : jobs)
    if (message !== undefined) throw new Error(message)
    await runner.flush()
  } else {
    for (const path of paths.length ? paths : ['.']) discover(path)
  }
  if (files.size) {
    const broken = new Set()
    for await (const {file, result, error, workers, more} of compileTests(suites(), list, jobs, standalone, filter)) {
      // Suite errors belong to this file, while the worker pool can fail on an earlier suite.
      const message = error ?? result.error ?? await run(file, result, workers)
      if (!more || message !== undefined) await runner.flush()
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
} finally {
  await runner.close()
}
