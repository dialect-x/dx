import {command} from './compiler.mjs'
// Alternate cached launches with their individual stages.
// These timings overlap (e.g. validation includes Node startup), so do not add the medians together.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {cpus, platform, arch, tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'

const {values, positionals} = parseArgs({allowPositionals: true, options: {
  'runs-only': {type: 'boolean'}, grants: {type: 'boolean'}, streams: {type: 'boolean'}, compiler: {type: 'string'}
}})
const [count = '15', previous] = positionals
const samples = Number(count)
const cwd = fileURLToPath(new URL('../', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx-warm-'))
const standalone = values.compiler === undefined ? command() : resolve(values.compiler)
const options = {cwd, encoding: 'utf8', env: {...process.env, DX_COMPILER: standalone}}
const run = (cmd, ...args) => execFileSync(cmd, args, options)
// Both launchers read the same entry but their cached proofs name different standard library roots.
function launcher(path, cache) {
  const env = {...options.env, DX_BENCH_VALUE: 'hello', DX_CACHE_DIR: join(work, cache)}
  return (args, input) => execFileSync(path, args, {...options, env, input})
}
const current = launcher('./dx', 'current')
const baseline = previous && launcher(previous, 'baseline')
const version = cmd => run(cmd, '--version').split('\n')[0]
const engine = ['run', '-W', 'gc=y,function-references=y,tail-call=y,stack-switching=y,wide-arithmetic=y,custom-page-sizes=y']
try {
  assert.ok(Number.isSafeInteger(samples) && samples > 0)
  console.log({platform: platform(), arch: arch(), cpu: cpus()[0].model, node: process.version,
    wasmtime: version('wasmtime'), standalone, samples})
  const cases = [
    ['hello', 'app/hello.dx', ['hello'], 'hello\n'],
    ['completion', 'tools/test-report.dx', ['--dx-complete', 'list', 'pro'], 'protocols\0']
  ]
  const tasks = values['runs-only'] ? [] : [['node', () => run(process.execPath, '-e', ''), '']]
  const artifact = standalone
  console.log({compilerBytes: statSync(artifact).size})
  const hash = createHash('sha256').update(readFileSync(artifact)).digest('hex')
  tasks.push(['compiler hash', () => run('sha256sum', '--', artifact).slice(0, 64), hash])
  for (const [name, entry, args, expected] of cases) {
    tasks.push([name + ' full', () => current(['run', entry, ...args]), expected])
    if (baseline) tasks.push([name + ' baseline', () => baseline(['run', entry, ...args]), expected])
    if (values['runs-only']) continue
    const wasm = join(work, name + '.wasm')
    current(['build', entry, '-o', wasm])
    tasks.push([name + ' Wasm engine', () => run('wasmtime', ...engine, wasm, ...args), expected])
    // Keep compilation, CLI assembly and WAT formatting in the measurements.
    // Verify the outputs against the same warm command on every iteration.
    for (const format of ['wasm', 'wat']) {
      const output = join(work, name + '-build.' + format)
      const buildWith = launch => {
        launch(['build', entry, '--format', format, '-o', output])
        return createHash('sha256').update(readFileSync(output)).digest('hex')
      }
      const digest = buildWith(baseline ?? current)
      const label = name + ' build ' + format
      tasks.push([label, () => buildWith(current), digest])
      if (baseline) tasks.push([label + ' baseline', () => buildWith(baseline), digest])
    }
  }
  if (values.streams) {
    for (const [name, args, record, output] of [
      ['csv-columns', ['-c1'], 'a,"hello,🙂"\r\n', '["hello,🙂"]\n'],
      ['json-field', ['k'], '{"k":"hello,🙂"}\n', '"hello,🙂"\n'],
    ]) {
      const entry = 'app/' + name + '.dx'
      const input = record.repeat(1024)
      const expected = output.repeat(1024)
      const launch = invoke => invoke(['run', entry, ...args], input)
      const start = performance.now()
      const first = launch(current)
      const elapsed = performance.now() - start
      assert.equal(first, expected)
      console.log(name, elapsed.toFixed(1), 'ms first run')
      tasks.push([name + ' full', () => launch(current), expected])
      if (baseline) tasks.push([name + ' baseline', () => launch(baseline), expected])
      if (values['runs-only']) continue
      const wasm = join(work, name + '.wasm')
      current(['build', entry, '-o', wasm])
      console.log(name, statSync(wasm).size, 'bytes')
      tasks.push([name + ' Wasm engine', () =>
        execFileSync('wasmtime', [...engine, wasm, ...args], {...options, input}), expected])
    }
  }
  if (values.grants) {
    const dir = join(work, 'grant dir')
    mkdirSync(dir)
    writeFileSync(join(dir, 'hello'), '', {flag: 'wx'})
    for (const [name, args] of [
      ['directory', ['--read-dir', dir, 'app/list-directory.dx']],
      ['process', ['--allow-run', '/bin/echo', 'app/capture.dx', '/bin/echo', 'hello']],
      ['process environment', ['--env', 'DX_BENCH_VALUE', '--allow-run', '/usr/bin/printenv',
        'app/capture.dx', '/usr/bin/printenv', 'DX_BENCH_VALUE']],
    ]) {
      tasks.push([name + ' full', () => current(['run', ...args]), 'hello\n'])
      if (baseline) tasks.push([name + ' baseline', () => baseline(['run', ...args]), 'hello\n'])
    }
  }
  const times = Object.fromEntries(tasks.map(([key]) => [key, []]))
  for (let round = -1; round < samples; round++) {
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
