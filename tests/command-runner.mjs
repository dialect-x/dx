// Exercise the suite driver against small stand-ins, including a silent failure and a second job that completes before the first one.
import assert from 'node:assert/strict'
import {checkPhases} from './self-host-phases.mjs'
import {emissionGroups} from './emission-group.mjs'
import {standaloneEditGroups} from './session-edits.mjs'
import {spawn, spawnSync} from 'node:child_process'
import {copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const cwd = mkdtempSync(join(tmpdir(), 'dx suite driver-'))
try {
  const dir = join(cwd, 'tests/commands')
  mkdirSync(dir, {recursive: true})
  for (const name of ['commands.mjs', 'reference.mjs', 'emission-group.mjs', 'session-edits.mjs']) {
    copyFileSync(new URL(name, import.meta.url), join(cwd, 'tests', name))
  }
  writeFileSync(join(dir, 'paths.sh'), 'sleep 0.1\necho first\necho diagnostic >&2\n')
  writeFileSync(join(dir, 'lines.sh'), 'exit 7\n')
  writeFileSync(join(dir, 'display.sh'), 'echo last\n')
  // Model a clean build's recursive tool call.
  // Bound its wait so a regression in the build lock reports a failure instead of hanging.
  writeFileSync(join(cwd, 'moon'), `#!/bin/sh
case "$1" in
  build) exec node -e "const r = require('node:child_process').spawnSync('moon', ['tool', 'embed'], {timeout: 3000}); process.exit(r.status ?? 1)" ;;
  tool) test "$2" = embed ;;
  *) exit 1 ;;
esac
`, {mode: 0o700})
  writeFileSync(join(dir, 'formats.sh'), 'moon build\n')
  const env = {...process.env, PATH: cwd + ':' + process.env.PATH}
  function run(...args) {
    return spawnSync(process.execPath, ['tests/commands.mjs', ...args], {cwd, env, encoding: 'utf8'})
  }
  const reference = (...args) => run('--reference', ...args)
  const listing = run('--list')
  assert.equal(listing.status, 0, listing.stderr)
  assert.equal(run('--jobs', '0').status, 2)
  assert.equal(run('unknown').status, 2)
  assert.equal(listing.stdout.includes('process-host'), false)
  assert.equal(run('--native', '--list').stdout.includes('process-host'), true)
  writeFileSync(join(cwd, 'compiler file.wasm'), '', {flag: 'wx'})
  writeFileSync(join(dir, 'environment.sh'), 'printf "%s\\n" "$DX_COMPILER"\n', {flag: 'wx'})
  const selected = ['--compiler', 'compiler file.wasm']
  assert.equal(run('--compiler', 'missing.wasm', 'paths').status, 2)
  assert.equal(run(...selected, 'self-host').status, 2)
  const available = run(...selected, '--list').stdout.trim().split('\n')
  assert.ok(available.includes('command-runner'))
  assert.ok(available.includes('script'))
  assert.ok(available.includes('environment'))
  assert.ok(available.includes('run-map'))
  for (const name of Object.keys(standaloneEditGroups)) assert.ok(available.includes(name), name)
  for (const name of emissionGroups) assert.ok(available.includes(name + '-emission'), name)
  for (const group of ['process-host', 'capabilities']) {
    assert.ok(!available.includes(group))
    assert.ok(run(...selected, '--native', '--list').stdout.trim().split('\n').includes(group))
  }
  assert.ok(!available.includes('command-cache'))
  assert.deepEqual(listing.stdout.trim().split('\n'), available)
  assert.ok(reference('--list').stdout.split('\n').includes('command-cache'))
  assert.equal(reference(...selected, '--list').status, 2)
  assert.equal(reference('--compare', 'compiler file.wasm', '--list').status, 2)
  assert.equal(run('self-host').status, 2)
  // A complete run builds one adapter that every emission worker can read.
  mkdirSync(join(cwd, 'tools'))
  writeFileSync(join(cwd, 'tools/bootstrap.mjs'), `
    import {writeFileSync} from 'node:fs'
    const [mode, path, seed] = process.argv.slice(2)
    if (mode !== '--module' || seed !== process.env.DX_COMPILER) process.exit(1)
    writeFileSync('built', seed, {flag: 'wx'})
    writeFileSync(path, seed, {flag: 'wx'})
  `, {flag: 'wx'})
  writeFileSync(join(cwd, 'tests/signatures.mjs'), `
    import {readFileSync} from 'node:fs'
    const args = process.argv.slice(2)
    if (args.includes('--adapter') && readFileSync(args.at(-1), 'utf8') !== args[1]) process.exit(1)
    console.log(JSON.stringify(args))
  `, {flag: 'wx'})
  const compiler = join(cwd, 'compiler file.wasm')
  // An inherited reference selection must not silently change either runner's default.
  env.DX_MOONBIT = '1'
  env.DX_COMPILER = 'stale.wasm'
  writeFileSync(join(cwd, 'tools/local-compiler.mjs'), `
    export function localCompiler() {
      if (process.env.DX_MOONBIT || process.env.DX_COMPILER) throw new Error('inherited selection')
      if (process.env.NO_SEED) return
      return process.cwd() + '/compiler file.wasm'
    }
    if (import.meta.main) {
      const compiler = localCompiler()
      if (!compiler) process.exit(1)
      console.log(compiler)
    }
  `, {flag: 'wx'})
  assert.equal(run('environment').stdout, compiler + '\ndX command checks passed\n')
  assert.deepEqual(JSON.parse(run('core-emission').stdout.split('\n')[0]), ['--compiler', compiler, '--core'])
  copyFileSync(new URL('run-wasm.sh', import.meta.url), join(cwd, 'tests/run-wasm.sh'))
  writeFileSync(join(cwd, 'tests/focused.mjs'), `
    console.log(JSON.stringify([process.env.DX_MOONBIT, ...process.argv.slice(2)]))
  `, {flag: 'wx'})
  function wasm(...args) {
    return spawnSync('bash', ['tests/run-wasm.sh', ...args], {cwd, env, encoding: 'utf8'})
  }
  assert.deepEqual(JSON.parse(wasm('text').stdout), [null, '--compiler', compiler, 'text'])
  assert.deepEqual(JSON.parse(wasm(...selected, 'text').stdout), [null, ...selected, 'text'])
  assert.deepEqual(JSON.parse(wasm('--reference', 'text').stdout), ['1', 'text'])
  assert.equal(wasm('--reference', ...selected, 'text').status, 2)
  assert.equal(wasm(...selected, '--reference').status, 2)
  writeFileSync(join(cwd, 'tests/runtime.mjs'), `
    console.log(JSON.stringify([process.env.DX_MOONBIT, ...process.argv.slice(3)]))
  `, {flag: 'wx'})
  assert.deepEqual(JSON.parse(wasm('--runtime').stdout), [null, '--compiler', compiler])
  assert.deepEqual(JSON.parse(wasm('--runtime', '--reference').stdout), ['1'])
  const adapterArgs = ['--adapter', compiler]
  assert.equal(wasm('--runtime', '--reference', ...adapterArgs).status, 2)
  env.NO_SEED = '1'
  assert.deepEqual(JSON.parse(wasm('--runtime', ...adapterArgs).stdout), [null, ...adapterArgs])
  assert.deepEqual(JSON.parse(wasm('--list').stdout), [null, '--list'])
  assert.equal(wasm('text').status, 1)
  assert.equal(run('--list').stdout, listing.stdout)
  assert.match(run('environment').stderr, /node tools\/seed\.mjs/)
  delete env.NO_SEED
  assert.deepEqual(JSON.parse(reference('signatures').stdout.split('\n')[0]), ['--cross'])
  const focused = run(...selected, 'core-emission')
  assert.deepEqual(JSON.parse(focused.stdout.split('\n')[0]), ['--compiler', compiler, '--core'])
  assert.ok(!existsSync(join(cwd, 'built')))
  const complete = run(...selected, '--jobs', '2', ...emissionGroups.map(name => name + '-emission'))
  assert.equal(complete.status, 0, complete.stderr)
  const calls = complete.stdout.split('\n').slice(0, emissionGroups.length).map(line => JSON.parse(line))
  const adapter = calls[0].at(-1)
  assert.deepEqual(calls, emissionGroups.map(name => ['--compiler', compiler, '--' + name, '--adapter', adapter]))
  assert.ok(!existsSync(adapter))

  const direct = run(...selected, '--jobs', '2', 'environment', 'display')
  assert.equal(direct.status, 0, direct.stderr)
  assert.equal(direct.stdout, join(cwd, 'compiler file.wasm') + '\nlast\ndX command checks passed\n')
  // A failing standalone job must retain ordered output and report its exit code.
  for (const jobs of ['1', '2']) {
    const result = run(...selected, '--jobs', jobs, 'paths', 'lines', 'display', 'paths')
    assert.equal(result.status, 1)
    assert.equal(result.stdout, 'first\nlast\n')
    assert.equal(result.stderr, 'diagnostic\nlines failed (7)\n')
  }
  const parallel = spawnSync('bash', ['-c', 'command -v flock']).status === 0
  for (const jobs of parallel ? ['1', '2'] : ['1']) {
    const result = reference('--jobs', jobs, 'paths', 'lines', 'display', 'paths', 'formats')
    assert.equal(result.status, 1)
    assert.equal(result.stdout, 'first\nlast\n')
    assert.equal(result.stderr, 'diagnostic\nlines failed (7)\n')
  }
  const order = ['traits', 'runtime', 'scripts', 'launcher', 'compare', 'suites', 'sessions']
  const seen = []
  const phases = Object.fromEntries(order.map(name => [name, () => seen.push(name)]))
  await checkPhases(phases, 1)
  assert.deepEqual(seen, order)
  seen.length = 0
  const failure = new Error('runtime failed')
  await assert.rejects(checkPhases({...phases, async runtime() {
    assert.deepEqual(seen, ['traits'])
    throw failure
  }, async scripts() {
    await new Promise(resolve => setImmediate(resolve))
    seen.push('scripts')
  }}, 2), error => error instanceof AggregateError && error.errors[0] === failure)
  assert.deepEqual(seen, ['traits', 'scripts', 'launcher', 'compare'])

  seen.length = 0
  await checkPhases(phases, 2)
  assert.deepEqual(seen, order)
  seen.length = 0
  await assert.rejects(checkPhases({...phases, async runtime() {
    throw failure
  }, async suites() {
    assert.deepEqual(seen, ['traits'])
    await new Promise(resolve => setImmediate(resolve))
    seen.push('suites')
  }}, 3), error => error instanceof AggregateError && error.errors[0] === failure)
  assert.deepEqual(seen, ['traits', 'scripts', 'launcher', 'compare', 'suites', 'sessions'])

  // The last worker must overlap comparison without racing the launcher or fixture cleanup.
  seen.length = 0
  await checkPhases({...phases, async compare() {
    seen.push('compare')
    await new Promise(resolve => setImmediate(resolve))
    assert.ok(seen.includes('sessions'))
  }, async sessions() {
    for (const group of ['suites', 'launcher', 'compare']) assert.ok(seen.includes(group))
    seen.push('sessions')
  }}, 3)
  assert.equal(seen.filter(name => name === 'sessions').length, 1)

  seen.length = 0
  await assert.rejects(checkPhases({...phases, async launcher() {
    throw failure
  }}, 3), error => error instanceof AggregateError && error.errors.length === 1 && error.errors[0] === failure)
  assert.deepEqual(seen, ['traits', 'runtime', 'suites', 'scripts'])

  seen.length = 0
  await assert.rejects(checkPhases({...phases, async sessions() {
    throw failure
  }, async compare() {
    await new Promise(resolve => setImmediate(resolve))
    seen.push('compared')
  }}, 3), error => error instanceof AggregateError && error.errors[0] === failure)
  assert.equal(seen.at(-1), 'compared')

  writeFileSync(join(cwd, 'tests/self-host.mjs'), `
if (process.argv.includes('--jobs') && !process.env.DX_TEST_LOCK) process.exit(1)
console.log(process.argv.slice(2).join(' '))
`, {flag: 'wx'})
  assert.equal(reference('--jobs', '1', 'self-host').stdout, '\ndX command checks passed\n')
  if (parallel) {
    const single = reference('--jobs', '2', '--timings', 'self-host')
    assert.equal(single.status, 0, single.stderr)
    assert.match(single.stdout, /^--jobs 2 --timings\n/)
    assert.equal(reference('--jobs', '4', 'self-host').stdout, '--jobs 3\ndX command checks passed\n')
    assert.equal(reference('--jobs', '2', 'self-host', 'display').stdout, '\nlast\ndX command checks passed\n')
    // The longer job can finish only once the driver reports the shorter job's failure.
    writeFileSync(join(dir, 'clock.sh'), `for i in {1..100}; do
  if test -f released; then exit 0; fi
  sleep 0.05
done
exit 8
`, {flag: 'wx'})
    const child = spawn(process.execPath, ['tests/commands.mjs', '--timings', '--jobs', '2', 'clock', 'lines'], {cwd, env})
    let log = ''
    let released = false
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', chunk => {
      log += chunk
      if (!released && log.includes('lines failed (7)')) {
        released = true
        writeFileSync(join(cwd, 'released'), '', {flag: 'wx'})
      }
    })
    const status = await new Promise((resolve, reject) => {
      child.once('error', reject)
      child.once('close', resolve)
    })
    assert.equal(status, 1)
    assert.match(log, /^lines [0-9.]+s\nlines failed \(7\)\nclock [0-9.]+s\ntotal [0-9.]+s\n$/)
  }
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
