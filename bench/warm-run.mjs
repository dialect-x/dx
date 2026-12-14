// Alternate cached launches with their individual stages.
// These timings overlap (e.g. validation includes Node startup), so do not add the medians together.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {cpus, platform, arch, tmpdir} from 'node:os'
import {delimiter, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'

const {values, positionals} = parseArgs({allowPositionals: true, options: {
  'runs-only': {type: 'boolean'}, grants: {type: 'boolean'}, compiler: {type: 'string'}
}})
const [count = '15', baseline] = positionals
const samples = Number(count)
const cwd = fileURLToPath(new URL('../', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx-warm-'))
const standalone = values.compiler === undefined ? process.env.DX_COMPILER : resolve(values.compiler)
const options = {cwd, encoding: 'utf8', env: {...process.env, DX_CACHE_DIR: join(work, 'cache')}}
if (standalone) options.env.DX_COMPILER = standalone
else options.env.DX_MOONBIT = '1'
const run = (cmd, ...args) => execFileSync(cmd, args, options)
const version = cmd => run(cmd, '--version').split('\n')[0]
const engine = ['run', '-W', 'gc=y,function-references=y,tail-call=y,stack-switching=y,wide-arithmetic=y,custom-page-sizes=y']
try {
  assert.ok(Number.isSafeInteger(samples) && samples > 0)
  // A standalone run must work without MoonBit even during setup.
  // The bootstrap shell path may use Node to warm the cache before timing.
  const blocked = standalone ? 'moon' : 'node'
  writeFileSync(join(work, blocked), `#!/bin/sh\necho "Unexpected ${blocked} fallback in warm launch" >&2\nexit 71\n`,
    {mode: 0o755, flag: 'wx'})
  const guardedPath = work + delimiter + process.env.PATH
  if (standalone) options.env.PATH = guardedPath
  console.log({platform: platform(), arch: arch(), cpu: cpus()[0].model, node: process.version,
    wasmtime: version('wasmtime'), ...(standalone ? {standalone} : {moon: version('moon')}), samples})
  const cases = [
    ['hello', 'examples/hello.dx', ['hello'], 'hello\n'],
    ['completion', 'tools/test-report.dx', ['--dx-complete', 'list', 'pro'], 'protocols\0']
  ]
  const tasks = values['runs-only'] ? [] : [['node', () => run(process.execPath, '-e', ''), '']]
  const lookup = () => run('moon', 'run', 'src/cmd/dx', '--target', 'wasm-gc', '--release', '--build-only', '--quiet')
  const build = standalone ? null : lookup()
  const artifact = standalone || JSON.parse(build).artifacts_path[0]
  // Build history can affect a no-op lookup.
  // This file is optional and toolchain-specific, so use it only as context for the measurements.
  const database = standalone ? null : statSync(join(cwd, '_build', '.moon_db'), {throwIfNoEntry: false})
  console.log({...(database && {moonDatabaseBytes: database.size}), compilerBytes: statSync(artifact).size})
  const hash = createHash('sha256').update(readFileSync(artifact)).digest('hex')
  if (!standalone) tasks.push(['compiler lookup', lookup, build])
  tasks.push(['compiler hash', () => run('sha256sum', '--', artifact).slice(0, 64), hash])
  for (const [name, entry, args, expected] of cases) {
    tasks.push([name + ' full', () => run('./dx', 'run', entry, ...args), expected])
    if (baseline) tasks.push([name + ' baseline', () => run(baseline, 'run', entry, ...args), expected])
    if (values['runs-only']) continue
    const wasm = join(work, name + '.wasm')
    if (standalone) {
      run('./dx', 'build', entry, '-o', wasm)
    } else {
      const wat = join(work, name + '.wat')
      const compile = () => run(process.execPath, 'tools/compile-command.mjs', join(cwd, entry), work)
      const source = compile()
      writeFileSync(wat, source)
      run('wasm-tools', 'parse', wat, '-o', wasm)
      tasks.push([name + ' Node cache', compile, source],
        [name + ' Node validation', () => run(process.execPath, 'tools/compile-command.mjs', join(cwd, entry), work, '', build), source],
        [name + ' WAT engine', () => run('wasmtime', ...engine, wat, ...args), expected])
    }
    tasks.push([name + ' Wasm engine', () => run('wasmtime', ...engine, wasm, ...args), expected])
    // Keep compilation, CLI assembly and WAT formatting in the measurements.
    // Verify the outputs against the same warm command on every iteration.
    for (const format of ['wasm', 'wat']) {
      const output = join(work, name + '-build.' + format)
      const buildWith = launcher => {
        run(launcher, 'build', entry, '--format', format, '-o', output)
        return createHash('sha256').update(readFileSync(output)).digest('hex')
      }
      const digest = buildWith(baseline ?? './dx')
      const label = name + ' build ' + format
      tasks.push([label, () => buildWith('./dx'), digest])
      if (baseline) tasks.push([label + ' baseline', () => buildWith(baseline), digest])
    }
  }
  if (values.grants) {
    const dir = join(work, 'grant dir')
    mkdirSync(dir)
    writeFileSync(join(dir, 'hello'), '', {flag: 'wx'})
    for (const [name, args] of [
      ['directory', ['--read-dir', dir, 'examples/list-directory.dx']],
      ['process', ['--allow-run', '/bin/echo', 'examples/capture.dx', '/bin/echo', 'hello']],
    ]) {
      tasks.push([name + ' full', () => run('./dx', 'run', ...args), 'hello\n'])
      if (baseline) tasks.push([name + ' baseline', () => run(baseline, 'run', ...args), 'hello\n'])
    }
  }
  const times = Object.fromEntries(tasks.map(([key]) => [key, []]))
  for (let round = -1; round < samples; round++) {
    if (round === 0) options.env.PATH = guardedPath
    for (const [key, invoke, expected] of tasks) {
      const start = performance.now()
      const actual = invoke()
      const elapsed = performance.now() - start
      assert.equal(actual, expected)
      if (round >= 0) times[key].push(elapsed)
    }
    tasks.reverse()
  }
  for (const [key, values] of Object.entries(times)) {
    values.sort((a, b) => a - b)
    const median = (values[Math.floor((samples - 1) / 2)] + values[Math.floor(samples / 2)]) / 2
    console.log(key, median.toFixed(1), 'ms median')
  }
} finally {
  rmSync(work, {recursive: true, force: true})
}
