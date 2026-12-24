import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {localCommand} from './local-compiler.mjs'
import {readdirSync, statSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {decodeSource, isTestFile, readFile, readSourceBytes} from './check-source.mjs'
import {documentationReader} from './documentation.mjs'
import {bundledDiscovery, preparedDiscovery} from './test-discovery.mjs'
import {isUtf8} from 'node:buffer'
import {availableParallelism} from 'node:os'
import {compileTests, compileTestSource} from './test-compiler.mjs'
import {testRunner} from './test-runtime.mjs'
import {largeTest, testHeap} from './standalone.mjs'

const usage = 'Usage: dx test [--compiler FILE.wasm [--workspace DIR]] [--list] [--markdown] [--filter TEXT] [--seed N] [--cases N] [--jobs N] [FILE | DIR ... | - | --stdin-file FILE.dx | --stdin-file FILE.md | --stdio FILE.dx]'
function invalidUsage() {
  console.error(usage)
  process.exit(2)
}
let stdin, session
let list = false
let markdown = false
let filter = ''
let firstSeed = 0
let cases = 100
const memoryJobs = Math.floor(process.availableMemory() / 2 ** 30)
let jobs = Math.max(1, Math.min(12, availableParallelism(), memoryJobs))
const paths = []
const args = process.argv.slice(2)
const options = {}
if (args[0] === '--compiler' && args[1]) options.compiler = resolve(args.splice(0, 2)[1])
if (args[0] === '--workspace' && args[1]) options.workspace = args.splice(0, 2)[1]
for (let i = 0; i < args.length; i++) {
  const arg = args[i]
  if (arg === '--list') list = true
  else if (arg === '--markdown') markdown = true
  else if (arg === '--stdio') {
    if (session) invalidUsage()
    session = args.filter((_, index) => index !== i)
  } else if (arg === '-' || arg === '--stdin-file') {
    if (stdin || (arg === '--stdin-file' && !/\.(?:dx|[mM][dD])$/.test(args[i + 1]))) invalidUsage()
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
if (session && (list || stdin || paths.length !== 1 || !paths[0].endsWith('.dx'))) invalidUsage()

if (session) {
  options.lastSuite = {}
  options.lastCompiler = {}
  const {protocolLines, standaloneSession} = await import('./standalone-session.mjs')
  let worker, previous
  options.compileSuite = async ({compiler, workspace, digest}, {entry, heap, selection, list}) => {
    // A compiler can be replaced in place while a test session is open.
    const identity = JSON.stringify([compiler, digest, entry, heap])
    if (identity !== previous) {
      worker?.close()
      worker = standaloneSession(compiler, entry, workspace, {heap})
      previous = identity
    }
    const query = list ? 'test-list' : selection ? 'tests --filter ' + JSON.stringify(selection) : 'tests'
    const reply = await worker.request(query)
    // An explicit compiler can support standalone listings while declining this session request.
    if (!reply.ok && list && /^expected check, (?:check-source JSON, )?build, module, bindings, [^:]+ or --select QUERY$/.test(reply.diagnostic)) return
    if (!reply.ok) throw new Error(reply.diagnostic)
    return list ? reply : Buffer.from(reply.wasm, 'base64')
  }
  try {
    for await (const line of protocolLines(process.stdin)) {
      const reply = {status: 0, stdout: '', stderr: ''}
      if (line === 'test' || line === 'list') reply.status = await test(line === 'list', reply)
      else {
        reply.status = 2
        reply.stderr = 'expected test or list\n'
      }
      if (!process.stdout.write(JSON.stringify(reply) + '\n')) await once(process.stdout, 'drain')
    }
  } finally {
    worker?.close()
  }
} else {
  process.exitCode = await test(list)
}

// A WASI guest can use all three standard streams.
// Give it the ordinary command with closed stdin before instantiating any guest code.
async function isolated({compiler, workspace}, reply) {
  const args = [process.argv[1], '--compiler', compiler]
  if (workspace) args.push('--workspace', workspace)
  const child = spawn(process.execPath, [...process.execArgv, ...args, ...session], {stdio: ['ignore', 'pipe', 'pipe']})
  child.stdout.setEncoding('utf8').on('data', text => { reply.stdout += text })
  child.stderr.setEncoding('utf8').on('data', text => { reply.stderr += text })
  const [status] = await once(child, 'close')
  return status ?? 1
}

// A request starts with fresh discovery, compiler selection, test instances and counts.
async function test(list, reply) {
  const output = reply ? {
    log(line) { reply.stdout += line + '\n' },
    error(line) { reply.stderr += line + '\n' },
  } : console
  const standalone = {...options, isolateWasi: !!reply}
  const files = new Map()
  let walker, includesDirectory = false
  function discover(path) {
    const info = statSync(path)
    if (session && !info.isFile()) throw new Error(path + ': expected one regular file')
    if (!info.isDirectory()) {
      const entry = resolve(path)
      files.set(entry, path)
      if (!standalone.lowMemory) standalone.largeTests ||= largeTest(entry, info)
      return
    }
    includesDirectory = true
    if (!markdown && walker === undefined) walker = bundledDiscovery() ?? preparedDiscovery(standalone.seedDigest) ?? null
    if (walker) {
      walker(path, discover)
      return
    }
    const entries = readdirSync(path, {withFileTypes: true})
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    for (const entry of entries) {
      const name = entry.name
      if (name.startsWith('.') || name === '_build' || name === 'node_modules') continue
      if (entry.isDirectory() || (entry.isFile() && (markdown ? /\.md$/i.test(name) : isTestFile(name)))) {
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
      output.log(matches.map(([name, , line, column]) => `${file}:${line}:${column} ${name}`).join('\n'))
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
        output.log(`ok ${file} · ${name}${suffix}`)
      } else {
        failed++
        output.error(`${file}:${line}:${column}: FAIL ${name} (${result.reason})\n  ${source.slice(start, end)}${result.details}${result.replay}`)
      }
    })
  }

  function* suites() {
    let reader
    const documentation = file => reader ??= documentationReader(standalone.compiler, testHeap(file, true, standalone))
    for (const file of files.values()) {
      try {
        if (/\.md$/i.test(file)) {
          const source = stdin ? decodeSource(file, readSourceBytes(0)) : readFile(file)
          for (const [index, line, start, end] of documentation(file).examples(source, 'test')) {
            // Preserve diagnostic and test body locations without temporary files.
            yield {file, block: {index, source: '\n'.repeat(line) + source.slice(start, end)}}
          }
        } else {
          let source, bytes
          if (file.endsWith('.dx')) {
            if (includesDirectory) {
              bytes = readSourceBytes(file)
              // Validate raw input even when a listing does not need its source text.
              if (!isUtf8(bytes) || bytes.includes('@example')) source = decodeSource(file, bytes)
            } else source = readFile(file)
          }
          // Only the documentation reader can decide whether the marker is in a comment.
          const example = source && /@example[\r\n]/.test(source) && documentation(file).exampleSource(source)
          yield example ? {file, block: {index: 0, source: example}} : {file, source, bytes}
        }
      } catch (error) {
        yield {file, error: error.message}
      }
    }
  }

  try {
    if (!standalone.compiler) Object.assign(standalone, localCommand(standalone.lastCompiler))
    if (!standalone.compiler) throw new Error('Missing lib/dx.wasm.')
    standalone.lowMemory = jobs > memoryJobs
    if (stdin && /\.md$/i.test(stdin)) {
      standalone.unsaved = true
      files.set(resolve(stdin), stdin)
    } else if (stdin) {
      const suite = compileTestSource(stdin, readFile(0), list, standalone, filter)
      const message = await run(stdin === '-' ? '<stdin>' : stdin, suite, standalone.lowMemory ? 1 : jobs)
      if (message !== undefined) throw new Error(message)
      await runner.flush()
    } else {
      for (const path of paths.length ? paths : ['.']) discover(path)
    }
    if (files.size) {
      const broken = new Set()
      const suitesToRun = compileTests(suites(), list, jobs, standalone, filter)
      for await (const {file, result, error, workers, more, requiresWasi} of suitesToRun) {
        if (requiresWasi) return await isolated(standalone, reply)
        // Suite errors belong to this file, while the worker pool can fail on an earlier suite.
        const message = error ?? result.error ?? await run(file, result, workers)
        if (!more || message !== undefined) await runner.flush()
        if (message !== undefined) {
          broken.add(file)
          output.error(message.includes(file) ? message : file + ": " + message)
        }
      }
      errors = broken.size
    }
    if (!selected && !errors) {
      output.error(filter ? 'No tests match ' + JSON.stringify(filter) : 'No tests found')
      return 1
    }
    if (!list && selected) output.log(`${selected - failed} passed, ${failed} failed, ${errors} file error${errors === 1 ? '' : 's'}`)
    return errors || failed ? 1 : 0
  } catch (error) {
    output.error(error.message)
    return 1
  } finally {
    await runner.close()
  }
}
