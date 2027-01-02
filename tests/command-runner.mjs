// Exercise the suite driver against small stand-ins, including a silent failure and a second job that completes before the first one.
import assert from 'node:assert/strict'
import {localCompiler} from '../tools/local-compiler.mjs'
import {compilerSession} from '../tools/standalone-session.mjs'
import {emissionGroups, standaloneEditGroups} from './command-group.mjs'
import {execFileSync, spawn, spawnSync} from 'node:child_process'
import {constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

execFileSync(process.execPath, ['--test', 'tests/bootstrap-worker.test.mjs', 'tests/editable-copy.test.mjs'],
  {cwd: new URL('../', import.meta.url), stdio: 'inherit'})

// Compare the shell previews with the complete command tables before running any compiler.
for (const mode of [[], ['--native'], ['--compiler', 'lib/dx.wasm'], ['--native', '--compiler', 'lib/dx.wasm']]) {
  assert.deepEqual(execFileSync('bash', ['tests/commands.sh', ...mode, '--list']),
    execFileSync(process.execPath, ['tests/commands.mjs', ...mode, '--list']))
}

// Compare both ordered inventories with the groups the mixed runner can execute.
for (const args of [['--list'], ['--adapter', 'lib/dx.wasm', '--list']]) {
  assert.deepEqual(execFileSync('bash', ['tests/run-wasm.sh', ...args]),
    execFileSync(process.execPath, ['tests/focused.mjs', ...args]))
}

const cwd = mkdtempSync(join(realpathSync(tmpdir()), 'dx suite driver-'))
try {
  const dir = join(cwd, 'tests/commands')
  mkdirSync(dir, {recursive: true})
  for (const name of ['bootstrap-worker.mjs', 'commands.mjs', 'commands.sh', 'command-group.mjs', 'command-groups.txt']) {
    copyFileSync(new URL(name, import.meta.url), join(cwd, 'tests', name))
  }
  writeFileSync(join(dir, 'paths.sh'), 'sleep 0.1\necho first\necho diagnostic >&2\n')
  writeFileSync(join(dir, 'lines.sh'), 'exit 7\n')
  writeFileSync(join(dir, 'display.sh'), 'echo last\n')
  const env = {...process.env, PATH: cwd + ':' + process.env.PATH}
  function run(...args) {
    return spawnSync(process.execPath, ['tests/commands.mjs', ...args], {cwd, env, encoding: 'utf8'})
  }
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
  const available = run(...selected, '--list').stdout.trim().split('\n')
  assert.ok(available.includes('command-runner'))
  assert.ok(available.includes('script'))
  assert.ok(available.includes('offline-help'))
  assert.ok(available.includes('environment'))
  assert.ok(available.includes('run-map'))
  for (const name of Object.keys(standaloneEditGroups)) assert.ok(available.includes(name), name)
  for (const name of emissionGroups) assert.ok(available.includes(name + '-emission'), name)
  const native = run(...selected, '--native', '--list').stdout.trim().split('\n')
  const linuxAmd64 = process.platform === 'linux' && process.arch === 'x64'
  const linuxGroups = ['checkout-commands', 'eval-terminal', 'check-session', 'test-host', 'capabilities']
  for (const group of ['component-host', 'process-host', 'terminal-input', 'tcp', 'listener', ...linuxGroups]) {
    assert.ok(!available.includes(group), group)
    assert.equal(native.includes(group), linuxAmd64 || !linuxGroups.includes(group), group)
  }
  assert.deepEqual(listing.stdout.trim().split('\n'), available)
  assert.equal(run('self-host').status, 2)
  // A complete run builds one adapter that every emission worker can read.
  mkdirSync(join(cwd, 'tools'))
  writeFileSync(join(cwd, 'tools/bootstrap.sh'), `#!/usr/bin/env bash
    set -euC
    if [[ $1 == --command ]]; then
      [[ $3 == lib/dx.wasm && -z \${DX_COMPILER+x} && -z \${NO_SEED+x} ]] || exit 1
      cp 'compiler file.wasm' "$2"
      printf '%s' "$2" >| built-command
      exit 0
    fi
    [[ $1 == --module && $3 == "$DX_COMPILER" ]] || exit 1
    printf '%s' "$3" > built
    printf '%s' "$3" > "$2"
  `, {flag: 'wx', mode: 0o755})
  writeFileSync(join(cwd, 'tests/signatures.mjs'), `
    import {readFileSync} from 'node:fs'
    const args = process.argv.slice(2)
    if (args.includes('--adapter') && readFileSync(args.at(-1), 'utf8') !== args[1]) process.exit(1)
    console.log(JSON.stringify(args))
  `, {flag: 'wx'})
  const compiler = join(cwd, 'compiler file.wasm')
  // An inherited compiler selection must not silently change either runner's default.
  env.DX_COMPILER = 'stale.wasm'
  writeFileSync(join(cwd, 'tools/local-compiler.mjs'), `
    export function localCompiler() {
      if (process.env.DX_COMPILER) throw new Error('inherited selection')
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
  writeFileSync(join(cwd, 'tests/run-wasm.sh'), 'node tests/focused.mjs "$@"\n', {flag: 'wx'})
  writeFileSync(join(cwd, 'tests/focused.mjs'), `
    console.log(JSON.stringify([...process.argv.slice(2)]))
  `, {flag: 'wx'})
  const exportsRun = run(...selected, '--jobs', '3', 'command-exports')
  assert.equal(exportsRun.status, 0, exportsRun.stderr)
  assert.deepEqual(JSON.parse(exportsRun.stdout.split('\n')[0]), ['--exports', '--compiler', compiler, '--jobs', '3'])
  copyFileSync(new URL('run-wasm.sh', import.meta.url), join(cwd, 'tests/run-wasm.sh'))
  copyFileSync(join(cwd, 'tests/focused.mjs'), join(cwd, 'tests/build-session.mjs'), constants.COPYFILE_EXCL)
  if (linuxAmd64) {
    const split = run(...selected, '--native', '--jobs', '1', 'check-session', 'build-session')
    assert.equal(split.status, 0, split.stderr)
    assert.deepEqual(split.stdout.trim().split('\n'), [
      JSON.stringify(['--compiler', compiler, '--native-check', '1']),
      JSON.stringify(['--compiler', compiler, '--native', '1']), 'dX command checks passed',
    ])
    copyFileSync(join(cwd, 'tests/focused.mjs'), join(cwd, 'tests/test-host.mjs'), constants.COPYFILE_EXCL)
    const host = run(...selected, '--native', '--jobs', '2', '--timings', 'test-host')
    assert.equal(host.status, 0, host.stderr)
    assert.deepEqual(JSON.parse(host.stdout.split('\n')[0]), ['--timings', '--jobs', '2'])
  } else {
    const build = run(...selected, '--native', '--jobs', '2', 'build-session')
    assert.equal(build.status, 0, build.stderr)
    assert.deepEqual(JSON.parse(build.stdout.split('\n')[0]), ['--compiler', compiler, '--native', '2'])
    assert.equal(run(...selected, '--native', 'test-host').status, 2)
  }
  function wasm(...args) {
    return spawnSync('bash', ['tests/run-wasm.sh', ...args], {cwd, env, encoding: 'utf8'})
  }
  function builtCommand() {
    const path = readFileSync(join(cwd, 'built-command'), 'utf8')
    assert.ok(!existsSync(path))
    return path
  }
  // A mixed request must reach the shared scheduler intact when a group gains a dX driver.
  const mixedWasm = ['text', 'wasm-interface']
  function scheduled(...args) {
    const result = wasm(...args)
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }
  assert.deepEqual(scheduled(...mixedWasm), ['--compiler', builtCommand(), ...mixedWasm])
  for (const extra of [[], ['0'], ['x'], ['1', '--list'], ['2', '--jobs', '1']]) {
    assert.equal(wasm(...selected, '--jobs', ...extra).status, 2)
  }
  for (const driver of [selected, ['--adapter', compiler]]) {
    const groups = [...driver, '--jobs', '2', 'wasm-interface', 'gc-recovery']
    assert.deepEqual(JSON.parse(wasm(...groups).stdout), groups)
  }
  assert.equal(wasm('--adapter', compiler, '--jobs', '1').status, 2)
  assert.equal(wasm('--runtime', ...selected, '--jobs', '1').status, 2)
  assert.deepEqual(scheduled(...selected, ...mixedWasm), [...selected, ...mixedWasm])
  writeFileSync(join(cwd, 'tests/runtime.mjs'), `
    console.log(JSON.stringify([...process.argv.slice(3)]))
  `, {flag: 'wx'})
  assert.deepEqual(JSON.parse(wasm('--runtime').stdout), ['--compiler', builtCommand()])
  mkdirSync(join(cwd, 'verify'))
  // A mutation run includes the baseline and replaces the ordinary standalone invocation.
  writeFileSync(join(cwd, 'verify/effect.sh'), 'printf "standalone %s\\n" "$@"\n', {flag: 'wx'})
  for (const options of [[], ['--mutate']]) {
    const result = run(...selected, ...options, 'effect-model', 'effect-model')
    assert.equal(result.status, 0, result.stderr)
    const expected = ['--compiler', compiler, ...options].map(arg => 'standalone ' + arg)
    assert.deepEqual(result.stdout.trim().split('\n'), [...expected, 'dX command checks passed'])
  }
  const skipped = run('--mutate', 'paths')
  assert.equal(skipped.status, 2)
  assert.match(skipped.stderr, /--mutate requires the effect-model group/)
  // Forward the optimization flag with either compiler selection.
  const driverArgs = join(cwd, 'driver-args')
  writeFileSync(join(cwd, 'verify/abi.sh'), '#!/bin/bash\nprintf "%s\\n" "$@" > driver-args\n', {flag: 'wx', mode: 0o755})
  for (const args of [[], selected]) {
    const result = wasm('--abi', ...args, '--optimized')
    assert.equal(result.status, 0, result.stderr)
    const expected = args.length ? selected : ['--compiler', builtCommand()]
    assert.equal(readFileSync(driverArgs, 'utf8'), ['all', ...expected, '--optimized', ''].join('\n'))
    assert.equal(result.stdout, '')
  }
  const driver = join(cwd, 'verify/abi.sh')
  const original = readFileSync(driver, 'utf8')
  writeFileSync(driver, original + 'exit 9\n')
  assert.equal(wasm('--abi', ...selected).status, 9)
  writeFileSync(driver, original)
  for (const prefix of [[], ['--runtime'], ['--modules']]) assert.equal(wasm(...prefix, ...selected, '--optimized').status, 2)
  assert.equal(wasm('--abi', ...selected, '--optimized', 'extra').status, 2)
  // The parallel runtime checks split the interface suite once and share the private compiler copy.
  copyFileSync(new URL('cli-files.mjs', import.meta.url), join(cwd, 'tests/cli-files.mjs'), constants.COPYFILE_EXCL)
  writeFileSync(join(cwd, 'tools/standalone.mjs'), 'export function takeCompiler(args) { return args.splice(0, 2)[1] }', {flag: 'wx'})
  const modules = [
    'bytes', 'atomic-recovery', 'simd-recovery', 'wide-recovery', 'start-recovery', 'frequency-recovery', 'record-recovery', 'array-global-recovery',
    'aggregate-recovery', 'catch-recovery', 'table-recovery', 'reference-recovery', 'cast-recovery', 'name-recovery', 'concrete-recovery',
    'signature-recovery', 'dependency-recovery', 'packed-recovery', 'boxed-recovery', 'private-recovery', 'layout-recovery', 'recursive-recovery', 'numeric-array-recovery', 'function-array-recovery',
    'array-boundary-recovery', 'inheritance-recovery', 'transfer-recovery',
    'callback-entry-recovery', 'callback-group-recovery', 'callback-subtype-recovery',
    'callback-field-recovery', 'callback-tail-recovery', 'callback-limit-recovery',
  ]
  const inventory = modules.map(name => name + ' module\n').join('')
  writeFileSync(join(cwd, 'tests/wasm-groups.txt'), inventory + 'second focused\nthird command\n', {flag: 'wx'})
  // The full scheduler owns each shared driver alongside its reader workers.
  for (const group of modules) {
    mkdirSync(join(cwd, 'tests/wasm', group), {recursive: true})
    for (const file of ['check.dx', 'run.sh']) writeFileSync(join(cwd, 'tests/wasm', group, file), '', {flag: 'wx'})
  }
  writeFileSync(join(cwd, 'tests/wasm/group.sh'), `test "$2" = --compiler && test -f "$3" || exit 9
    exec node tests/runtime.mjs ignored "$2" "$3" "$1"`, {flag: 'wx'})
  for (const jobs of ['1', '2', '4']) {
    const work = join(cwd, 'runtime ' + jobs)
    const result = spawnSync(process.execPath, ['--input-type=module', '--eval', `
      import {runFixtures} from './tests/cli-files.mjs'
      const [work, compiler, jobs] = process.argv.slice(1)
      await runFixtures(work, ['runtime'], compiler, jobs)
    `, work, compiler, jobs], {cwd, env, encoding: 'utf8'})
    assert.equal(result.status, 0, result.stderr)
    const calls = result.stdout.split('\n').filter(line => line.startsWith('[')).map(line => JSON.parse(line))
    const command = ['--compiler', join(work, 'cli-driver.wasm')]
    assert.deepEqual(calls, jobs === '1' ? [command] : [
      [...command, '--core'],
      ['--interface-worker', ...command, '--jobs', String(Number(jobs) - 1), 'wasm-interface'],
      ...modules.map(name => [...command, name]),
    ])
  }
  {
    // Continuation recovery must run even with no standalone CLI fixtures.
    const recovery = join(cwd, 'recovery checks')
    const scheduled = spawnSync(process.execPath, ['tests/cli-files.mjs', recovery, ...selected],
      {cwd, env, encoding: 'utf8'})
    assert.equal(scheduled.status, 0, scheduled.stderr)
    const requests = scheduled.stdout.split('\n').filter(line => line.startsWith('[')).map(line => JSON.parse(line))
    assert.deepEqual(requests, [
      ['--compiler', join(recovery, 'cli-driver.wasm'), 'continuation-recovery'],
    ])
  }
  const adapterArgs = ['--adapter', compiler]
  env.NO_SEED = '1'
  assert.deepEqual(JSON.parse(wasm('--runtime', ...adapterArgs).stdout), [...adapterArgs])
  const sharedList = modules.join('\n') + '\n'
  assert.equal(wasm('--shared', '--list').stdout, sharedList)
  assert.equal(wasm('--list').stdout, sharedList + 'second\nthird\n')
  assert.equal(wasm(...adapterArgs, '--list').stdout, sharedList + 'second\n')
  assert.equal(wasm('text').status, 1)
  // Run the real nested scheduler against empty fixtures and count shared driver invocations.
  copyFileSync(new URL('focused.mjs', import.meta.url), join(cwd, 'tests/focused.mjs'))
  writeFileSync(join(cwd, 'tests/fixture.mjs'), 'export function moduleCompiler() {} export function memoryFixtures() {}', {flag: 'wx'})
  writeFileSync(join(cwd, 'tests/binary-emission.mjs'), 'export function checkBinaryEmission() {}', {flag: 'wx'})
  writeFileSync(join(cwd, 'tests/wasm-sections.mjs'), `
    export const interfaceChecks = {
      'gc-recovery'() { console.log('reader gc') },
      'callback-recovery'() { console.log('reader callback') },
    }
    export function interfaceFixture() {}
    export function checkFunctionInterface(compile, work, checks = interfaceChecks) {
      for (const check of Object.values(checks)) check()
    }
    export function checkFunctionSections() {}
    export function checkWasmSections() {}`, {flag: 'wx'})
  writeFileSync(join(cwd, 'tests/wasm/group.sh'), `echo "driver $1"
    if [[ $TMPDIR == */"$1" ]]; then echo "pooled $1"; fi
    if [[ $1 == "$FAIL_DRIVER" ]]; then exit 9; fi`)
  // A smaller pool can reuse the reader slots after the reader finishes.
  for (const [jobs, drivers] of [[1, 0], [2, 2], [3, 3], [5, 5], [6, 3]]) {
    const nested = wasm(...selected, '--jobs', String(jobs), 'wasm-interface', 'callback-recovery', 'callback-entry-recovery')
    assert.equal(nested.status, 0, nested.stderr)
    const lines = nested.stdout.split('\n')
    assert.deepEqual(lines.filter(line => line.startsWith('reader ')).sort(), ['reader callback', 'reader gc'])
    const dispatched = lines.filter(line => line.startsWith('driver '))
    assert.deepEqual(dispatched.sort(), modules.slice(1).map(name => 'driver ' + name).sort())
    const pooled = lines.filter(line => line.startsWith('pooled '))
    assert.deepEqual(pooled.sort(), drivers ? modules.slice(1).map(name => 'pooled ' + name).sort() : [])
    const pools = Array.from(nested.stdout.matchAll(/^Independent checks with (\d+) worker/gm), m => Number(m[1]))
    assert.deepEqual(pools.sort(), drivers ? [Math.min(2, jobs - 1), drivers] : [])
  }
  const aggregates = wasm(...selected, '--jobs', '2', 'gc-recovery')
  assert.equal(aggregates.status, 0, aggregates.stderr)
  assert.deepEqual(aggregates.stdout.split('\n').filter(line => line.startsWith('driver ')).sort(),
    ['driver aggregate-recovery', 'driver array-boundary-recovery', 'driver array-global-recovery', 'driver boxed-recovery', 'driver cast-recovery', 'driver catch-recovery',
      'driver concrete-recovery', 'driver dependency-recovery', 'driver function-array-recovery', 'driver inheritance-recovery', 'driver layout-recovery', 'driver name-recovery', 'driver numeric-array-recovery', 'driver packed-recovery',
      'driver private-recovery', 'driver record-recovery', 'driver recursive-recovery', 'driver reference-recovery', 'driver signature-recovery', 'driver table-recovery', 'driver transfer-recovery'])
  env.FAIL_DRIVER = 'callback-entry-recovery'
  for (const group of ['callback-recovery', 'wasm-interface']) {
    const failedDriver = wasm(...selected, '--jobs', '2', group)
    assert.equal(failedDriver.status, 1, failedDriver.stderr)
    assert.match(failedDriver.stderr, /callback-entry-recovery check failed with 9/)
  }
  delete env.FAIL_DRIVER
  const repeated = wasm(...selected, '--jobs', '2', 'callback-recovery', 'bytes', 'bytes')
  assert.equal(repeated.status, 0, repeated.stderr)
  assert.equal(repeated.stdout.match(/^driver bytes$/gm)?.length, 2)
  assert.equal(run('--list').stdout, listing.stdout)
  assert.match(run('environment').stderr, /tools\/seed\.sh/)
  delete env.NO_SEED
  const focused = run(...selected, 'core-emission')
  assert.deepEqual(JSON.parse(focused.stdout.split('\n')[0]), ['--compiler', compiler, '--core'])
  assert.ok(!existsSync(join(cwd, 'built')))
  const all = ['--jobs', '2', '--mutate', 'effect-model', ...emissionGroups.map(name => name + '-emission')]
  function checkAdapter(...options) {
    const result = run(...selected, ...options, ...all)
    assert.equal(result.status, 0, result.stderr)
    const lines = result.stdout.trim().split('\n')
    assert.deepEqual(lines.slice(0, 3), ['standalone --compiler', 'standalone ' + compiler, 'standalone --mutate'])
    const calls = lines.slice(3, -1).map(line => JSON.parse(line))
    const adapter = calls[0].at(-1)
    assert.deepEqual(calls, [
      ...emissionGroups.map(name => ['--compiler', compiler, '--' + name, '--adapter', adapter]),
    ])
    return adapter
  }
  assert.ok(!existsSync(checkAdapter()))
  assert.equal(readFileSync(join(cwd, 'built'), 'utf8'), compiler)
  rmSync(join(cwd, 'built'))
  assert.ok(!existsSync(checkAdapter('--native')))
  assert.equal(readFileSync(join(cwd, 'built'), 'utf8'), compiler)
  // A prebuilt adapter bypasses the exclusive bootstrap stub and remains owned by its caller.
  const shared = join(cwd, 'shared adapter.wasm')
  writeFileSync(shared, compiler, {flag: 'wx'})
  const args = ['--shared-adapter', 'shared adapter.wasm']
  assert.equal(checkAdapter(...args), shared)
  assert.equal(readFileSync(shared, 'utf8'), compiler)
  assert.equal(run(...args, 'paths').status, 2)
  assert.equal(run(...selected, '--shared-adapter', 'missing.wasm', 'paths').status, 2)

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

  // Only the batch session should fail after any selected dX generators have loaded.
  const command = process.env.DX_COMPILER || localCompiler()
  assert.ok(command)
  execFileSync('bash', ['tests/effect-witness.sh', command], {cwd: new URL('../', import.meta.url), stdio: 'inherit'})
  const starts = join(cwd, 'starts')
  writeFileSync(starts, '', {flag: 'wx'})
  writeFileSync(join(cwd, 'wasmtime'), `#!/bin/bash
if [[ " $* " != *" session -- --batch "* ]]; then
  PATH="$ORIGINAL_PATH" exec wasmtime "$@"
fi
IFS= read -r line || exit 8
printf '%s\\n' "$line" >> "$STARTS"
if [[ "$STARTS" == */partial ]]; then
  # Send a malformed reply and consume the rest of the request file.
  printf '{\\n'
  cat >> "$STARTS"
  echo 'compiler failed during shutdown' >&2
else
  echo 'compiler failed before its first reply' >&2
fi
exit 7
`, {mode: 0o700, flag: 'wx'})
  // Failing before the first reply must stop the queue and release waiting workers.
  const failure = spawnSync('bash', ['verify/effect.sh', '--compiler', command,
    '--jobs', '1', '--model', 'callbacks', '--model', 'methods'], {
    cwd: new URL('../', import.meta.url), env: {...env, STARTS: starts, ORIGINAL_PATH: process.env.PATH},
    encoding: 'utf8', timeout: 15000,
  })
  assert.ifError(failure.error)
  assert.equal(failure.status, 1, failure.stderr)
  assert.match(failure.stderr, /compiler failed before its first reply/)
  const requests = readFileSync(starts, 'utf8')
  const first = /^inspect-source (".*")\teffects root\n$/.exec(requests)
  assert.ok(first, requests)
  assert.match(JSON.parse(first[1]), /\(export\/fn root /)

  // A malformed reply must fail the batch even if the child fails while closing.
  const partial = join(cwd, 'partial')
  const broken = spawnSync('bash', ['verify/effect.sh',
    '--compiler', command, '--jobs', '1', '--model', 'methods'], {
    cwd: new URL('../', import.meta.url), env: {...env, STARTS: partial, ORIGINAL_PATH: process.env.PATH},
    encoding: 'utf8', timeout: 15000,
  })
  assert.ifError(broken.error)
  assert.equal(broken.status, 1, broken.stderr)
  assert.match(broken.stderr, /unexpected effects root reply/)
  assert.match(broken.stderr, /compiler failed during shutdown/)
  const pending = readFileSync(partial, 'utf8').split('\n').filter(line => line.endsWith('\tcheck'))
  assert.ok(pending.length > 0)

  // A later write can fail after the compiler has already printed its diagnostic.
  const previousPath = process.env.PATH
  const previousStarts = process.env.STARTS
  process.env.PATH = env.PATH
  process.env.STARTS = starts
  try {
    const session = compilerSession(['session', '--', '--batch'])
    const diagnostic = /compiler failed before its first reply/
    await assert.rejects(Promise.all([session.exchange('first'), session.exchange('x'.repeat(2 ** 20))]), diagnostic)
    await assert.rejects(session.finish(), diagnostic)
  } finally {
    process.env.PATH = previousPath
    if (previousStarts === undefined) delete process.env.STARTS
    else process.env.STARTS = previousStarts
  }
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
