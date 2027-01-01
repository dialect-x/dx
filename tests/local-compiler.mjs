import assert from 'node:assert/strict'
import {execFile, execFileSync, spawn, spawnSync} from 'node:child_process'
import {cpSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync} from 'node:fs'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {join, relative, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {workerData} from 'node:worker_threads'
import {encodeArtifact, hash, readArtifact} from '../tools/artifact.mjs'
import {bootstrapHeap, compilerArgs, compilerHeaps, largeTest} from '../tools/standalone.mjs'
import {protocolLines} from '../tools/standalone-session.mjs'
import {bootstrapJobs, engineCache, linkEngineCache, runPool, runWorkerCheck} from './bootstrap-worker.mjs'
import {copyForEdits} from './editable-copy.mjs'

const [, , flag, seed, focus] = process.argv
if (flag !== '--compiler' || !seed || ![undefined, '--explicit', '--cold'].includes(focus) || process.argv.length > 5) {
  throw new Error('Usage: node tests/local-compiler.mjs --compiler FILE.wasm [--explicit | --cold]')
}
const repo = fileURLToPath(new URL('../', import.meta.url))
// A matching basename in a user project must not change its compiler heap.
function checkHeap(dir, file, query, mib, options, names = []) {
  const args = compilerArgs(seed, {root: resolve(repo, dir), file, stdin: file === '<stdin>'}, query, names, options)
  assert.deepEqual(args.filter(arg => arg.startsWith('gc-heap-initial-size=')), ['gc-heap-initial-size=' + mib * 2 ** 20])
  return args.slice(0, args.indexOf('--dir'))
}
const bootstrapMiB = Number(bootstrapHeap.split('=')[1]) / 2 ** 20
assert.ok(bootstrapMiB === 512 || bootstrapMiB === 1536)
const sessionMiB = bootstrapMiB === 1536 ? 128 : 64
checkHeap('compiler', 'lookup.dx', 'build-inputs', bootstrapMiB)
checkHeap('compiler', 'adapter.dx', 'module', bootstrapMiB)
for (const query of ['check', 'check-inputs', 'mapped-build', 'session']) {
  const project = query === 'session' ? 32 : 128
  for (const entry of ['lookup.dx', 'adapter.dx']) {
    checkHeap('compiler', entry, query, bootstrapMiB)
    checkHeap('app', entry, query, project)
  }
  const inspection = query === 'check' || query === 'check-inputs'
  checkHeap('compiler', 'symbol.dx', query, inspection ? bootstrapMiB : project, {lowMemory: false})
}
checkHeap('app', 'lookup.dx', 'build-inputs', 128)
checkHeap('app', 'lookup.dx', 'session', bootstrapMiB, {heap: bootstrapHeap})
checkHeap('app', 'lookup.dx', 'session', sessionMiB, {lowMemory: false}, ['check'])
checkHeap('app', 'lookup.dx', 'session', 64, {lowMemory: true}, ['check'])
checkHeap('compiler', 'lookup.dx', 'session', bootstrapMiB, {}, ['check'])
const largeCompilerMiB = bootstrapMiB === 1536 ? bootstrapMiB : 256
checkHeap('compiler', 'body.dx', 'session', largeCompilerMiB, {}, ['check'])
checkHeap('compiler', 'body.dx', 'session', 256, {lowMemory: true}, ['check'])
checkHeap('compiler', 'missing.dx', 'session', 256, {inputBytes: 64 * 1024}, ['check'])
checkHeap('compiler', 'program.test.dx', 'session', bootstrapMiB, {}, ['check'])
checkHeap('compiler', 'program.test.dx', 'session', 32)
checkHeap('app/compiler', 'body.dx', 'session', sessionMiB, {lowMemory: false}, ['check'])
checkHeap('app/compiler', 'program.test.dx', 'session', sessionMiB, {lowMemory: false}, ['check'])
checkHeap('compiler', 'body.dx', 'session', 32)
const builder = {builder: true, lowMemory: false}
checkHeap('app', 'lookup.dx', 'session', 128, builder)
checkHeap('compiler', 'lookup.dx', 'session', bootstrapMiB, builder)
checkHeap('compiler', 'body.dx', 'session', largeCompilerMiB, builder)
checkHeap('compiler', 'missing.dx', 'session', 128, builder)
checkHeap('compiler', 'body.dx', 'session', 32, {...builder, lowMemory: true})
checkHeap('compiler', 'body.dx', 'session', 32, {}, ['--', '--batch', 'other.dx'])
checkHeap('compiler', 'body.dx', 'session', bootstrapMiB, {...builder, lowMemory: true, heap: bootstrapHeap})
checkHeap('app', 'lookup.dx', 'session', 32, {...builder, lowMemory: true})
checkHeap('app', 'lookup.dx', 'session', 32, {lowMemory: false}, ['--', '--batch', 'other.dx'])
checkHeap('app', 'lookup.dx', 'session', bootstrapMiB, {...builder, heap: bootstrapHeap})
for (const query of ['check', 'check-inputs', 'check-source', 'inspect', 'type-at', 'definition-at',
  'references', 'rename', 'bindings', 'bindings-with-origins', 'calls', 'calls-with-bindings', 'effects']) {
  checkHeap('compiler', 'pipeline.dx', query, bootstrapMiB, {lowMemory: false})
  checkHeap('compiler', 'pipeline.dx', query, 128, {lowMemory: true})
  checkHeap('app/compiler', 'pipeline.dx', query, 128, {lowMemory: false})
}
checkHeap('compiler', '<stdin>', 'check', bootstrapMiB, {lowMemory: false})
checkHeap('compiler', '<stdin>', 'type-at', 128, {lowMemory: true})
checkHeap('compiler', 'pipeline.dx', 'module', 128, {lowMemory: false})
checkHeap('compiler', 'pipeline.dx', 'check', bootstrapMiB, {heap: bootstrapHeap, lowMemory: true})
checkHeap('compiler', 'lookup.dx', 'calls-with-bindings', 128, {lowMemory: true})
checkHeap('compiler', 'lookup.dx', 'check-source', 512, {lowMemory: true})
checkHeap('app', 'lookup.dx', 'session', bootstrapMiB, {heap: bootstrapHeap}, ['check'])
const large = {inputBytes: 32 * 1024, lowMemory: false}
checkHeap('app', 'entry.dx', 'session', sessionMiB, {...large, inputBytes: large.inputBytes - 1}, ['check'])
checkHeap('app', 'entry.dx', 'session', 256, large, ['check'])
checkHeap('app', 'entry.dx', 'session', 64, {...large, lowMemory: true}, ['check'])
checkHeap('app', 'entry.dx', 'session', bootstrapMiB, {...large, heap: bootstrapHeap}, ['check'])
checkHeap('app', 'entry.dx', 'session', 32, large)
checkHeap('compiler', 'body.dx', 'session', largeCompilerMiB, large, ['check'])
for (const query of ['tests', 'test-list']) {
  checkHeap('compiler', 'rename.test.dx', query, bootstrapMiB)
  checkHeap('compiler', 'rename.test.dx', query, 128, {block: true})
  checkHeap('app', 'rename.test.dx', query, 128)
  checkHeap('compiler', 'lookup.dx', query, 128)
  checkHeap('app', 'rename.test.dx', query, 128, {block: true})
  checkHeap('app', 'notes.md', query, 128, {block: true})
  checkHeap('app', 'notes.md', query, 32, {block: true, lowMemory: true})
  checkHeap('app', 'notes.md', query, bootstrapMiB, {block: true, heap: bootstrapHeap, lowMemory: true})
  checkHeap('app', 'rename.test.dx', query, bootstrapMiB, {heap: bootstrapHeap})
  checkHeap('app', 'rename.test.dx', query, 32, {lowMemory: true})
  checkHeap('compiler', 'rename.test.dx', query, 512, {lowMemory: true})
  checkHeap('compiler', 'rename.test.dx', query, bootstrapMiB, {largeTests: true})
  checkHeap('app', 'rename.test.dx', query, 256, {largeTests: true})
  checkHeap('app', 'rename.test.dx', query, 32, {largeTests: true, lowMemory: true})
  checkHeap('app', 'rename.test.dx', query, bootstrapMiB, {largeTests: true, heap: bootstrapHeap})
}

// The launcher's warm path requires physical checkout and workspace names.
const home = workerData?.home ?? realpathSync.native(mkdtempSync(join(tmpdir(), 'dx development ')))
const work = workerData?.work ?? home
const root = join(work, 'source')
const bin = join(work, 'bin')
const app = join(work, 'app')
const local = join(root, 'lib/dx.wasm')
const dx = join(root, 'dx')
const env = {HOME: home, PATH: bin + ':' + process.env.PATH, ...engineCache(),
  ENGINE: workerData?.engine ?? execFileSync('bash', ['-c', 'type -P wasmtime'], {encoding: 'utf8'}).trim()}
const directLinux = process.platform === 'linux' && ['x64', 'arm64'].includes(process.arch)
const hasChecksum = spawnSync('bash', ['-c', 'type -P sha256sum'], {env}).status === 0
const hasWasmTools = spawnSync('bash', ['-c', 'type -P wasm-tools'], {env}).status === 0
const helperProofs = hasChecksum && hasWasmTools
const proofsAvailable = process.platform === 'linux' && hasChecksum
const canBootstrap = process.platform === 'linux' && helperProofs
function check(status, pattern, extra = {}, flags = [], file = 'app.dx', launcher = dx) {
  const result = spawnSync(launcher, ['check', ...flags, file], {cwd: app, encoding: 'utf8', env: {...env, ...extra}})
  assert.equal(result.status, status, result.stderr)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, pattern)
}
// A warm repair must still follow edits to the tool and recover its own broken source.
function checkSourcePreviews(launches) {
  const tool = join(root, 'tools/preview.dx')
  const dependency = join(root, 'tools/preview-label.dx')
  const options = {...env, DX_CACHE_DIR: mkdtempSync(join(work, 'preview cache '))}
  const run = (args, input) => execFileSync(dx, args, {cwd: app, encoding: 'utf8', env: options, input})
  const input = '(export/fn answer [] i32/T 42'
  const fixed = input + ')'
  const log = join(options.DX_CACHE_DIR, 'engine.log')
  options.SESSION_LOG = log
  writeFileSync(launches, '')
  assert.equal(run(['fix', '-'], input), fixed)
  const native = process.arch === 'x64' && spawnSync('bash', ['-c', 'type -P wasm-tools'], {env}).status === 0
  if (native) {
    // The checkout compiler is broken here, so both tools must build directly from the seed.
    const cache = mkdtempSync(join(work, 'format cache '))
    execFileSync(dx, ['fmt', '--check', 'app.dx'], {cwd: app, env: {...env, DX_CACHE_DIR: cache}})
    assert.equal(readFileSync(launches, 'utf8'), '')
  }
  delete options.SESSION_LOG
  const calls = readFileSync(log, 'utf8')
  const build = calls.split('\n').find(line => / --entry preview\.dx build-inputs(?: -- --proof |$)/.test(line))
  const mib = bootstrapMiB === 1536 ? bootstrapMiB : 128
  assert.ok(build?.includes(' -O gc-heap-initial-size=' + mib * 2 ** 20 + ' '), calls)
  writeFileSync(launches, '')
  assert.equal(run(['fmt', '-'], fixed), fixed)
  assert.equal(run(['fmt', '--check', 'app.dx']), '')
  const guide = join(app, 'preview.md')
  writeFileSync(guide, ']\n~~~dx\n(f\n  x)\n~~~', {flag: 'wx'})
  assert.equal(run(['fmt', '--check', 'preview.md']), '')
  assert.equal(run(['fmt', '--check', 'app.dx', 'preview.md']), '')
  const script = join(app, 'preview-tool')
  writeFileSync(script, '#!/usr/bin/env dx\n' + fixed, {flag: 'wx'})
  assert.equal(run(['fmt', '--check', 'preview-tool', 'preview.md']), '')
  rmSync(guide)
  assert.equal(run(['fix', '-'], input), fixed)
  assert.equal(readFileSync(launches, 'utf8'), '')
  // Read-only checks accept an unusual filename even with an embedded NUL in the source.
  writeFileSync(script, '#\0!/usr/bin/env dx\n' + fixed)
  assert.equal(run(['fmt', '--check', 'preview-tool']), '')
  assert.equal(readFileSync(launches, 'utf8'), '')
  rmSync(script)

  writeFileSync(dependency, '(export/fn label [] text/T "one")', {flag: 'wx'})
  writeFileSync(tool, '(import std/cli) (import preview-label) (fn main [] unit/T (cli/print (preview-label/label)))')
  writeFileSync(launches, '')
  assert.equal(run(['fix', '-'], input), 'one')
  if (native) assert.equal(readFileSync(launches, 'utf8'), '')
  assert.equal(run(['fix', '--compiler', local, '-'], input), fixed)
  writeFileSync(dependency, '(export/fn label [] text/T "two")')
  utimesSync(dependency, 1, 1)
  writeFileSync(launches, '')
  assert.equal(run(['fix', '-'], input), 'two')
  if (native) assert.equal(readFileSync(launches, 'utf8'), '')

  // A failed preview build must leave stdin intact for the independent repair entry.
  writeFileSync(launches, '')
  writeFileSync(tool, input)
  assert.equal(run(['fix', '-'], input), fixed)
  assert.equal(run(['fix', tool]), fixed)
  assert.equal(readFileSync(tool, 'utf8'), input)
  assert.equal(readFileSync(launches, 'utf8'), '')
}
try {
  if (!workerData) linkEngineCache(home)
  const cold = workerData?.cold || focus === '--cold'
  for (const dir of [root, bin, app, join(root, 'lib')]) mkdirSync(dir)
  if (!cold) mkdirSync(join(root, 'compiler'))
  // The same project check and build share Wasmtime's code cache on either side of the size threshold.
  const saved = join(work, 'project.dx')
  writeFileSync(saved, ' '.repeat(large.inputBytes - 1), {flag: 'wx'})
  const project = checkHeap(work, 'project.dx', 'check-inputs', 128, {lowMemory: false})
  const resident = checkHeap(work, 'project.dx', 'session', sessionMiB, {lowMemory: false}, ['check'])
  if (sessionMiB === 128) assert.deepEqual(resident, project)
  writeFileSync(saved, ' '.repeat(large.inputBytes))
  for (const query of ['check', 'check-inputs', 'check-source', 'inspect', 'build-inputs', 'mapped-build', 'module-inputs']) {
    checkHeap(work, 'project.dx', query, 256, {lowMemory: false})
    checkHeap(work, 'project.dx', query, 128, {lowMemory: true})
  }
  checkHeap(work, 'project.dx', 'session', 256, {lowMemory: false}, ['check'])
  checkHeap(work, 'project.dx', 'session', 32)
  checkHeap(work, 'project.dx', 'session', 256, builder)
  checkHeap(work, 'project.dx', 'session', 32, {...builder, lowMemory: true})
  checkHeap(work, 'project.dx', 'tests', 128, {lowMemory: false})
  checkHeap(work, 'project.dx', 'test-list', 128, {lowMemory: false})
  checkHeap(work, 'project.dx', '--help', 128, {lowMemory: false})
  checkHeap(work, 'project.dx', 'check', bootstrapMiB, {heap: bootstrapHeap})
  symlinkSync(saved, join(work, 'link.dx'))
  checkHeap(work, 'link.dx', 'inspect', 128, {lowMemory: false})
  renameSync(saved, join(work, '<stdin>'))
  checkHeap(work, '<stdin>', 'check', 128, {lowMemory: false})
  cpSync(join(repo, 'dx'), dx, {errorOnExist: true, force: false})
  copyForEdits(join(repo, 'tools'), join(root, 'tools'), ['preview.dx', 'select.dx'])
  copyForEdits(join(repo, 'std'), join(root, 'std'))
  writeFileSync(join(app, 'app.dx'), '(fn main [] unit/T ())', {flag: 'wx'})
  const shim = (name, script) => writeFileSync(join(bin, name), '#!/bin/bash\n' + script, {mode: 0o755, flag: 'wx'})
  shim('wasmtime', `if [[ -n $STOP_COMPILER ]]; then kill -TERM $$; fi
if [[ -n $CHECK_LOCALE && -n $LANG ]]; then echo "Unexpected LANG=$LANG" >&2; exit 1; fi
if [[ -n $MOVE_WORKSPACE && $* == *' inspect -- '* ]]; then
  mv "$MOVE_WORKSPACE" "$MOVE_WORKSPACE.old" || exit 1
fi
if [[ -n $SESSION_LOG ]]; then echo "$*" >> "$SESSION_LOG"; fi
if [[ -n $TEXT_BUILD && $* == *' build-inputs -- --proof '* ]]; then
  read -r sum _ < <(printf '(module)' | sha256sum)
  echo "dx-run-v1 $sum" >&2
  printf '(module)'
  exit
fi
if [[ -n $EDIT_CHECKED && $* == *'-inputs -- --proof '* ]]; then
  "$ENGINE" "$@" || exit 1
  printf '%s' '(export/fn unused [] i32/T 4x)' > "$EDIT_CHECKED"
  exit
fi
if [[ -n $NO_HELP && $* == *' --help' ]]; then
  echo "unrecognized compiler option" >&2
  exit 2
fi
if [[ ( $* == *'build-inputs'* || $* == *'mapped-build'* ) && -n $NO_REBUILD ]]; then
  echo "unexpected rebuild" >&2
  exit 1
fi
# The session framer and the private Wasmtime validation pass have their own options.
if [[ -n $EXPECTED_HEAP && $1 != compile && " $* " != *" -O gc-heap-initial-size=$EXPECTED_HEAP "* &&
      " $* " != *" --entry session-line.dx build-inputs "* && $* != *" --entry session-line.dx build" &&
      $* != */session-line.wasm ]]; then
  echo "Expected compiler heap $EXPECTED_HEAP in $*" >&2
  exit 1
fi
exec "$ENGINE" "$@"`)
  if (cold) {
    if (!canBootstrap) throw new Error('Cold checkout checks require Linux, sha256sum and wasm-tools')
    writeFileSync(local, readFileSync(seed), {flag: 'wx'})
    copyForEdits(join(repo, 'compiler'), join(root, 'compiler'))
    checkCold(trackLaunches(shim))
    if (!workerData) console.log('Cold checkout checks passed')
  } else if (workerData || focus === '--explicit') {
    checkExplicit()
    if (!workerData) console.log('Explicit compiler selection checks passed')
  } else {
    const jobs = bootstrapJobs()
    if (jobs === 1) {
      checkExplicit()
      await checkCheckout(shim, 1)
    } else {
      // Explicit checks need an unseeded copy while the checkout edits its compiler and library.
      const copy = name => ({home, work: mkdtempSync(join(work, name + ' ')), engine: env.ENGINE})
      // Keep cold rebuilds sequential in a private checkout while the other checks edit their sources.
      await runWorkerCheck(import.meta.url, copy('explicit'), () => canBootstrap && jobs >= 6
        ? runWorkerCheck(import.meta.url, {...copy('cold'), cold: true}, () => checkCheckout(shim, jobs - 2, true))
        : checkCheckout(shim, jobs - 1))
    }
    console.log('Local compiler selection and rebuild checks passed')
  }
} finally {
  if (!workerData) rmSync(work, {recursive: true, force: true})
}

function checkMappedCache(direct) {
  const cache = mkdtempSync(join(work, 'mapped cache '))
  const guest = join(cache, 'guest.dx')
  writeFileSync(guest, '(fn main [] unit/T ())', {flag: 'wx'})
  writeFileSync(local, readFileSync(resolve(seed)), {flag: 'wx'})
  try {
    const build = (output, extra = {}) => execFileSync(dx, ['build', '--source-map', guest, '-o', output],
      {cwd: cache, stdio: 'pipe', env: {...env, ...direct, DX_CACHE_DIR: cache, ...extra}})
    build('first.wasm')
    const tools = join(cache, 'dx-run-v1')
    const mapper = join(tools, readdirSync(tools).find(name => name.endsWith('.wasm')))
    const original = readFileSync(mapper)
    mkdirSync(join(cache, 'out'))
    const next = join(cache, 'out', 'second.wasm')
    build(next, {NO_REBUILD: '1'})
    const wasm = readFileSync(next)
    const map = readFileSync(next + '.map')
    assert.deepEqual(JSON.parse(map).sources, ['../guest.dx'])
    const urls = WebAssembly.Module.customSections(new WebAssembly.Module(wasm), 'sourceMappingURL')
    assert.ok(Buffer.from(urls[0]).toString().endsWith('second.wasm.map'))
    // A valid guest record cannot authorize a damaged mapper.
    writeFileSync(mapper, 'invalid')
    build(next)
    assert.deepEqual(readFileSync(mapper), original)
    assert.deepEqual(readFileSync(next), wasm)
    assert.deepEqual(readFileSync(next + '.map'), map)
    writeFileSync(guest, '(fn main [] unit/T bad)')
    assert.throws(() => build(next), error => error.status === 1 && /unbound name 'bad'/.test(error.stderr))
    assert.deepEqual(readFileSync(next), wasm)
    assert.deepEqual(readFileSync(next + '.map'), map)
  } finally {
    rmSync(local)
  }
}

function checkExplicit() {
  // Manifest queries should share the compiler code prepared for ordinary project checks.
  const graph = mkdtempSync(join(work, 'library '))
  writeFileSync(join(graph, 'lib.dx'), '(library "example" (target app (command "main.dx")))', {flag: 'wx'})
  writeFileSync(join(graph, 'main.dx'), '(fn main [] unit/T ())', {flag: 'wx'})
  const manifest = {cwd: graph, encoding: 'utf8', env: {...env, EXPECTED_HEAP: String(128 * 2 ** 20)}}
  const report = execFileSync(dx, ['deps', '--compiler', resolve(seed), '--json'], manifest)
  assert.equal(JSON.parse(report).root, 'example')
  execFileSync(dx, ['check', '--compiler', resolve(seed), '--target', 'app'], manifest)
  const fetch = spawnSync(dx, ['fetch', '--compiler', resolve(seed)], manifest)
  assert.equal(fetch.status, 1)
  assert.match(fetch.stderr, /No direct Git dependencies/)
  // Model the same available memory for the Bash launcher and the JavaScript fallback.
  const sessionProbe = join(root, 'session-probe')
  const memory = join(root, 'session-proc')
  const portableSession = process.platform === 'darwin' || directLinux
  // A Mac missing either proof tool builds its private helpers directly.
  const plainHelpers = process.platform === 'darwin' && !helperProofs
  if (portableSession) {
    mkdirSync(join(memory, 'self'), {recursive: true})
    mkdirSync(join(memory, 'worker'))
    for (const name of ['memory.high', 'memory.max']) writeFileSync(join(memory, 'worker', name), 'max\n', {flag: 'wx'})
    writeFileSync(join(memory, 'self/cgroup'), '0::/worker\n', {flag: 'wx'})
    const script = readFileSync(dx, 'utf8')
    const paths = 'local proc=/proc cgroups=/sys/fs/cgroup'
    assert.ok(script.includes(paths))
    writeFileSync(sessionProbe, script.replace(paths, 'local proc="$repo/session-proc" cgroups="$repo/session-proc"'),
      {mode: 0o755, flag: 'wx'})
  }
  const sessionLauncher = bytes => {
    if (!portableSession) return dx
    writeFileSync(join(memory, 'meminfo'), 'MemAvailable: ' + Math.floor(bytes / 1024) + ' kB\n')
    return sessionProbe
  }
  const memoryBudget = bytes => '--import=data:text/javascript,' + encodeURIComponent('process.availableMemory = () => ' + bytes)
  function verifySessionHeap(file, mode, bytes, mib) {
    const result = execFileSync(sessionLauncher(bytes), [mode, '--compiler', resolve(seed), '--stdio', file], {
      cwd: app, input: mode + '\n', encoding: 'utf8',
      env: {...env, DX_CACHE_DIR: join(work, 'session heaps'), EXPECTED_HEAP: String(mib * 2 ** 20), NODE_OPTIONS: memoryBudget(bytes)},
    })
    assert.deepEqual(JSON.parse(result), {ok: true})
  }
  // The public builder selects a project heap only when the worker has at least one GiB.
  verifySessionHeap('app.dx', 'build', 2 ** 30 - 1, 32)
  verifySessionHeap('app.dx', 'build', 2 ** 30, 128)
  // Public compiler sessions choose their heap from the saved entry at the 64 KiB boundary.
  const available = (bootstrapMiB === 1536 ? 32 : 1) * 2 ** 30
  for (const [size, mib] of [[65535, 256], [65536, largeCompilerMiB]]) {
    const source = join(root, 'compiler', 'entry-' + size + '.dx')
    writeFileSync(source, '(fn main [] unit/T ())'.padEnd(size), {flag: 'wx'})
    for (const mode of ['check', 'build']) verifySessionHeap(source, mode, available, mib)
  }
  if (process.platform === 'darwin') {
    // Only the checkout command and adapter should select the bootstrap heap.
    for (const [name, mode, projectMiB] of [['lookup.dx', 'build', 128], ['adapter.dx', 'check', 64]]) {
      for (const dir of [app, join(root, 'compiler')]) {
        const source = join(dir, name)
        writeFileSync(source, '(fn main [] unit/T ())', {flag: 'wx'})
        execFileSync(dx, [mode, '--compiler', resolve(seed), source], {
          cwd: app, env: {...env, EXPECTED_HEAP: String((dir === app ? 128 : bootstrapMiB) * 2 ** 20)},
        })
        verifySessionHeap(source, mode, available, dir === app ? projectMiB : bootstrapMiB)
        rmSync(source)
      }
    }
  }
  // Exercise the direct launcher with an isolated view of Linux memory and cgroup files.
  if (process.platform === 'linux') {
    const probe = join(root, 'probe')
    const proc = join(root, 'proc')
    const groups = join(root, 'groups')
    const paths = 'local proc=/proc cgroups=/sys/fs/cgroup'
    const script = readFileSync(dx, 'utf8')
    assert.ok(script.includes(paths))
    writeFileSync(probe, script.replace(paths, 'local proc="$repo/proc" cgroups="$repo/groups"'),
      {mode: 0o755, flag: 'wx'})
    const entry = join(app, 'large.dx')
    const prefix = '(fn read [] i32/T 1)\n;'
    const full = prefix + 'é'.repeat((large.inputBytes - prefix.length) / 2)
    assert.equal(Buffer.byteLength(full), large.inputBytes)
    writeFileSync(entry, full, {flag: 'wx'})
    const compilerFile = join(root, 'compiler/inspect.dx')
    writeFileSync(compilerFile, prefix, {flag: 'wx'})
    function inspect(mib, file = entry) {
      const result = spawnSync(probe, ['type', '--compiler', resolve(seed), file, '--offset', '4'],
        {env: {...env, EXPECTED_HEAP: String(mib * 2 ** 20)}, encoding: 'utf8'})
      assert.equal(result.status, 0, result.stderr)
      assert.match(result.stdout, /i32\/T/)
    }
    // Select the bundled command so named listings reach the direct launcher.
    const bootstrap = join(root, 'tools/bootstrap.sh')
    renameSync(bootstrap, bootstrap + '.off')
    symlinkSync(resolve(seed), local)
    function listing(mib, file = join(root, 'compiler/missing.test.dx')) {
      const result = execFileSync(probe, ['test', '--list', '--stdin-file', file], {
        env: {...env, EXPECTED_HEAP: String(mib * 2 ** 20)}, input: '(test "listed" true)', encoding: 'utf8',
      })
      assert.equal(result, file + ':1:16 listed\n')
    }
    // Capture the compiler arguments at the native session boundary.
    const host = join(root, 'lib/test-host')
    const reporter = join(root, 'lib/test-output.wasm')
    const suite = join(app, 'focused.test.dx')
    function focused(mib, size = 65536, ...options) {
      if (process.arch !== 'x64') return
      writeFileSync(host, '#!/bin/bash\nprintf "%s\\n" "$@"\n', {mode: 0o755, flag: 'wx'})
      writeFileSync(reporter, '', {flag: 'wx'})
      writeFileSync(suite, '(test "focused" true)'.padEnd(size), {flag: 'wx'})
      try {
        const args = execFileSync(probe, ['test', '--compiler', resolve(seed), '--stdio', ...options, suite],
          {env, input: '', encoding: 'utf8'}).split('\n')
        assert.equal(args[0], '--stdio')
        assert.deepEqual(args.filter(arg => arg.startsWith('gc-heap-initial-size=')),
          ['gc-heap-initial-size=' + mib * 2 ** 20])
      } finally {
        for (const file of [host, reporter, suite]) rmSync(file)
      }
    }
    const available = 32 * 2 ** 30
    function heaps(bootstrap, checker, bytes = available) {
      assert.deepEqual(compilerHeaps(bytes, proc, groups), {
        bootstrap: 'gc-heap-initial-size=' + bootstrap * 2 ** 20,
        checker: 'gc-heap-initial-size=' + checker * 2 ** 20,
      })
    }
    inspect(128)
    inspect(128, compilerFile)
    listing(128)
    heaps(512, 64)
    mkdirSync(join(proc, 'self'), {recursive: true})
    mkdirSync(join(groups, 'parent', 'child'), {recursive: true})
    writeFileSync(join(proc, 'self/cgroup'), '0::/parent/child\n', {flag: 'wx'})
    for (const path of ['parent', 'parent/child']) for (const name of ['memory.max', 'memory.high']) {
      writeFileSync(join(groups, path, name), 'max\n', {flag: 'wx'})
    }
    writeFileSync(join(proc, 'meminfo'), 'MemAvailable: 1048575 kB\n', {flag: 'wx'})
    inspect(128)
    listing(128)
    writeFileSync(join(proc, 'meminfo'), 'MemAvailable: 1048576 kB\n')
    inspect(256)
    inspect(512, compilerFile)
    listing(512)
    writeFileSync(join(proc, 'meminfo'), 'MemAvailable: 4194303 kB\n')
    focused(256)
    writeFileSync(join(proc, 'meminfo'), 'MemAvailable: 4194304 kB\n')
    focused(512)
    focused(128, 65535)
    writeFileSync(join(proc, 'meminfo'), 'MemAvailable: 33554431 kB\n')
    inspect(512, compilerFile)
    focused(512, 65536, '--filter', 'focus')
    heaps(512, 64, available - 1)
    writeFileSync(join(proc, 'meminfo'), 'MemAvailable: 33554432 kB\n')
    inspect(1536, compilerFile)
    focused(1536, 65536, '--filter', 'focus')
    focused(128, 65535, '--filter', 'focus')
    focused(512, 65536, '--filter', '')
    focused(512)
    listing(1536)
    listing(128, compilerFile)
    listing(128, join(app, 'missing.test.dx'))
    inspect(256)
    heaps(1536, 128)
    writeFileSync(entry, full.slice(0, -1) + 'x')
    inspect(128)
    writeFileSync(entry, full)
    writeFileSync(join(groups, 'parent/memory.high'), '536870912\n')
    focused(128)
    focused(128, 65536, '--filter', 'focus')
    inspect(128)
    inspect(128, compilerFile)
    heaps(512, 64)
    writeFileSync(join(groups, 'parent/memory.high'), 'max\n')
    writeFileSync(join(groups, 'memory.high'), 'max\n', {flag: 'wx'})
    writeFileSync(join(groups, 'memory.max'), '536870912\n', {flag: 'wx'})
    inspect(128)
    listing(128)
    heaps(512, 64)
    rmSync(local)
    renameSync(bootstrap + '.off', bootstrap)
  }
  check(2, /Missing lib\/dx\.wasm.*tools\/seed\.sh/)
  check(0, /^$/, {DX_COMPILER: resolve(seed), EXPECTED_HEAP: String(128 * 2 ** 20)})
  check(0, /^$/, {}, ['--compiler', resolve(seed)])
  const broken = join(app, 'broken $&.wasm')
  writeFileSync(broken, 'X', {flag: 'wx'})
  check(1, /broken \$&\.wasm:1:1/, {}, ['--compiler', broken])

  // An unused import still participates in a whole-program check.
  {
    const dir = join(app, 'checked')
    mkdirSync(dir)
    const file = join(dir, 'unused.dx')
    const valid = '(export/fn unused [] i32/T 42)'
    const log = join(work, 'checks')
    const options = {DX_COMPILER: resolve(seed), SESSION_LOG: log}
    const verify = (status = 0, pattern = /^$/) => check(status, pattern, options, [], 'checked/main.dx')
    function verifyMissingStandard(...builds) {
      const build = flags => spawnSync(dx, ['build', ...flags, 'checked/main.dx', '-o', '-'],
        {cwd: app, env: {...env, ...options}})
      for (const flags of builds) assert.equal(build(flags).status, 0)
      const standard = join(root, 'std')
      const away = join(work, 'unavailable')
      renameSync(standard, away)
      try {
        verify(1, /std|No such file|ENOENT/)
        for (const flags of builds) {
          const result = build(flags)
          assert.equal(result.status, 1)
          assert.equal(result.stdout.length, 0)
          assert.match(result.stderr.toString(), /std|No such file|ENOENT/)
        }
      } finally {
        renameSync(away, standard)
      }
    }
    writeFileSync(join(dir, 'main.dx'), '(import unused) (fn main [] unit/T ())', {flag: 'wx'})
    writeFileSync(file, valid, {flag: 'wx'})
    const timestamp = Math.floor(Date.now() / 1000)
    utimesSync(file, timestamp, timestamp)
    // A missing temporary directory can still leave a proof in the cache.
    // Keep that check independent of the first compiler call measured below.
    check(0, /^$/, {DX_COMPILER: resolve(seed), TMPDIR: join(work, 'absent'),
      DX_CACHE_DIR: join(work, 'absent-tmp-cache')}, [], 'checked/main.dx')
    verify()
    const first = readFileSync(log, 'utf8')
    // Explicit older compilers can check files but cannot supply a reusable snapshot.
    const fallback = first.endsWith(' check\n')
    if (fallback) {
      const args = compilerArgs(seed, {root: app, file: 'app.dx'}, '--help')
      assert.doesNotMatch(execFileSync(env.ENGINE, args, {encoding: 'utf8'}), /\bcheck-inputs\b/)
    }
    // The direct Mac checker repeats a loose check when it cannot verify a file proof.
    const uncached = process.platform === 'darwin' &&
      (!helperProofs || spawnSync('bash', ['-c', 'type -P perl'], {env}).status !== 0)
    const fresh = uncached ? / --entry main\.dx check -- --status [^\n]+\/checked [^\n]+\n$/ :
      fallback ? / check-inputs\n[^\n]+ check\n$/ : / check-inputs(?: -- --proof [^\n]+)?\n$/
    assert.match(first, fresh)
    verify()
    const repeated = readFileSync(log, 'utf8').slice(first.length)
    if (fallback || uncached) assert.match(repeated, fresh)
    else assert.equal(repeated, '')
    if (!fallback && process.platform === 'linux' && spawnSync('bash', ['-c', 'type -P sha256sum mv'], {env}).status === 0) {
      const withoutNode = mkdtempSync(join(work, 'direct check '))
      writeFileSync(join(withoutNode, 'node'), '#!/bin/bash\necho "unexpected Node check" >&2\nexit 91\n',
        {flag: 'wx', mode: 0o755})
      const direct = {...options, PATH: withoutNode + ':' + env.PATH}
      // A linked runner can grant the standard directory of another installation.
      const builtin = join(root, 'std/bool.dx')
      check(0, /^$/, options, [], builtin)
      check(0, /^$/, {...direct, STOP_COMPILER: '1'}, [], builtin)
      const runner = join(root, 'tools/standalone.mjs')
      const saved = join(work, 'saved runner')
      renameSync(runner, saved)
      symlinkSync(join(repo, 'tools/standalone.mjs'), runner)
      check(91, /unexpected Node check/, direct, [], builtin)
      rmSync(runner)
      renameSync(saved, runner)
      const tools = join(root, 'tools')
      renameSync(tools, saved)
      symlinkSync(join(repo, 'tools'), tools, 'dir')
      check(91, /unexpected Node check/, direct, [], 'checked/main.dx')
      rmSync(tools)
      renameSync(saved, tools)
      const revise = n => {
        writeFileSync(file, valid.replace('42', n))
        utimesSync(file, 1, 1)
      }
      // Edit the dependency again after checking it but before the launcher publishes the result.
      revise('41')
      check(0, /^$/, {...direct, EDIT_CHECKED: file}, [], 'checked/main.dx')
      assert.equal(readFileSync(file, 'utf8'), valid.replace('42', '4x'))
      utimesSync(file, 1, 1)
      check(1, /unused\.dx:1:28: unbound name '4x'/, direct, [], 'checked/main.dx')
      revise('43')
      check(0, /^$/, direct, [], 'checked/main.dx')
      check(0, /^$/, {...direct, STOP_COMPILER: '1'}, [], 'checked/main.dx')
      writeFileSync(file, Buffer.from([255]))
      check(1, /main\.dx:1:1: unused\.dx: invalid UTF-8 at byte 0\n$/, direct, [], 'checked/main.dx')
      const main = join(dir, 'main.dx')
      const source = readFileSync(main)
      writeFileSync(main, Buffer.from([255]))
      check(1, /^main\.dx: invalid UTF-8 at byte 0\n$/, direct, [], 'checked/main.dx')
      writeFileSync(main, source)
      revise('44')
      // A failed host fallback must still remove the private staging directory.
      check(91, /unexpected Node check/, {...direct, STOP_COMPILER: '1'}, [], 'checked/main.dx')
      const records = join(root, '_build/dx-check-v1')
      assert.ok(!readdirSync(records).some(name => name.startsWith('.check.')))
      check(0, /^$/, direct, [], 'checked/main.dx')
      check(0, /^$/, {...direct, STOP_COMPILER: '1'}, [], 'checked/main.dx')
      for (const name of readdirSync(records)) assert.equal(lstatSync(join(records, name)).mode & 0o777, 0o600)
      const cold = mkdtempSync(join(work, 'fresh check '))
      check(0, /^$/, {...options, DX_CACHE_DIR: cold}, [], 'checked/main.dx')
      const other = join(cold, 'dx-check-v1')
      const [name] = readdirSync(other)
      assert.deepEqual(readFileSync(join(records, name)), readFileSync(join(other, name)))
      // Even a misplaced record must leave extension validation to the host.
      const upper = join(root, 'std/Upper.DX')
      const record = path => join(records, hash(path) + '.inputs')
      writeFileSync(upper, '#!/usr/bin/env dx\n' + valid, {flag: 'wx'})
      writeFileSync(record(upper), readFileSync(record(builtin)), {flag: 'wx'})
      const before = readFileSync(log)
      check(91, /unexpected Node check/, {...direct, BASHOPTS: 'nocasematch'}, [], upper)
      assert.deepEqual(readFileSync(log), before)
      // A settings file contributes its exact bytes both as an entry and through an import.
      const settings = join(dir, 'settings.json')
      const client = join(dir, 'configured.dx')
      writeFileSync(settings, '{"read":42}', {flag: 'wx'})
      writeFileSync(client, '(import "settings.json" :as config) (export/fn read [] i32/T (config/read))', {flag: 'wx'})
      for (const path of [settings, client]) {
        check(0, /^$/, options, [], path)
        check(0, /^$/, {...direct, STOP_COMPILER: '1'}, [], path)
      }
      writeFileSync(settings, '{"read":[]}')
      utimesSync(settings, 1, 1)
      for (const path of [settings, client]) {
        check(1, /settings\.json:1:9: expected a nonempty JSON array to infer its element type/, direct, [], path)
      }
      writeFileSync(settings, '{"read":[1,2]}')
      check(0, /^$/, direct, [], settings)
      check(1, /function result expects i32\/T, got \(immutable-array\/T i32\/T\)/, direct, [], client)
      writeFileSync(settings, '{"read":[1.0]}')
      utimesSync(settings, 1, 1)
      check(0, /^$/, direct, [], settings)
      check(1, /function result expects i32\/T, got \(immutable-array\/T f64\/T\)/, direct, [], client)
      writeFileSync(settings, '{"read":[1e999]}')
      utimesSync(settings, 1, 1)
      check(1, /settings\.json:1:10: expected a finite f64\/T JSON number/, direct, [], settings)
      writeFileSync(settings, '{"read":44}')
      // A backdated nested edit must invalidate the proof even after a successful direct check.
      const nested = join(dir, 'nested')
      mkdirSync(nested)
      writeFileSync(join(nested, 'settings.json'), '{"read":44}', {flag: 'wx'})
      const configured = readFileSync(client, 'utf8')
      writeFileSync(client, configured.replace('settings.json', 'nested/settings.json'))
      check(0, /^$/, direct, [], client)
      check(0, /^$/, {...direct, STOP_COMPILER: '1'}, [], client)
      writeFileSync(join(nested, 'settings.json'), '{"read":[]}')
      utimesSync(join(nested, 'settings.json'), 1, 1)
      check(1, /\/nested\/settings\.json:1:9: expected a nonempty JSON array/, direct, [], client)
      writeFileSync(join(nested, 'settings.json'), '{"read":45}')
      check(0, /^$/, direct, [], client)
      const original = join(dir, 'original')
      renameSync(nested, original)
      symlinkSync(original, nested, 'dir')
      check(91, /unexpected Node check/, direct, [], client)
      rmSync(nested)
      renameSync(original, nested)
      // An unsupported leaf still uses the host cache.
      writeFileSync(join(nested, 'other.v2.json'), '{"read":46}', {flag: 'wx'})
      writeFileSync(client, configured.replace('settings.json', 'nested/other.v2.json'))
      check(0, /^$/, direct, [], client)
      check(0, /^$/, options, [], client)
      const loaded = readFileSync(log)
      check(0, /^$/, options, [], client)
      assert.deepEqual(readFileSync(log), loaded)
      writeFileSync(client, configured)
      const table = join(dir, 'labels.csv')
      const column = join(dir, 'labels.dx')
      const count = '(immutable-array/length (data/code))'
      writeFileSync(table, 'code\n0012\n', {flag: 'wx'})
      writeFileSync(column, '(import "labels.csv" :as data) (export/fn read [] i32/T ' + count + ')', {flag: 'wx'})
      for (const path of [table, column]) {
        check(0, /^$/, options, [], path)
        check(0, /^$/, {...direct, STOP_COMPILER: '1'}, [], path)
      }
      writeFileSync(table, 'code,code\n')
      utimesSync(table, 1, 1)
      for (const path of [table, column]) {
        check(1, /labels\.csv:1:6: duplicate name code/, direct, [], path)
      }
      writeFileSync(table, 'code\n0012\n')
      if (spawnSync('bash', ['-c', 'type -P wasm-tools'], {env}).status === 0) {
        if (process.arch === 'x64') checkMappedCache(direct)
        const entry = join(dir, 'run.dx')
        const code = '(import unused) (import std/cli) (import std/clock)\n' +
          '(fn main [] unit/T (do (cli/println (unused/unused)) ' +
          '(match (cli/read-stdin-text) ((Ok text) (cli/print text)) (_ (trap)))))'
        writeFileSync(entry, code, {flag: 'wx'})
        const run = (extra, expected, status = 0, path = 'checked/run.dx') => {
          const result = spawnSync(dx, ['run', path], {
            cwd: app, env: {...env, ...extra}, encoding: 'utf8', input: 'still stdin λ',
          })
          assert.equal(result.status, status, result.stderr)
          assert.equal(result.stdout, status ? '' : expected + '\nstill stdin λ')
          if (status) assert.match(result.stderr, expected)
          else assert.equal(result.stderr, '')
        }
        run(options, '44')
        // A text module with a matching digest must fall back to a real binary build.
        revise('43')
        const rebuilt = execFileSync(dx, ['build', 'checked/run.dx', '-o', '-'],
          {cwd: app, env: {...env, ...options, TEXT_BUILD: '1'}})
        assert.ok(WebAssembly.validate(rebuilt))
        run(direct, '43')
        revise('45')
        // The guest must get the compiled revision even if the dependency immediately changes.
        run({...direct, EDIT_CHECKED: file}, '45')
        utimesSync(file, 1, 1)
        run(direct, /unused\.dx:1:28: unbound name '4x'/, 1)
        revise('46')
        run(direct, '46')
        run({...direct, NO_REBUILD: '1'}, '46')
        run({...options, DX_CACHE_DIR: cold}, '46')
        const runs = join(root, '_build/dx-run-v1')
        for (const name of readdirSync(runs)) {
          assert.equal(lstatSync(join(runs, name)).mode & 0o777, 0o600)
          assert.deepEqual(readFileSync(join(runs, name)), readFileSync(join(cold, 'dx-run-v1', name)))
        }
        // A newly reachable import still requires its grant on every launch.
        writeFileSync(entry, code.replace('(do ', '(do (clock/now) '))
        run(options, /Monotonic clock access requires --allow-clock/, 1)
        for (const name of readdirSync(runs)) utimesSync(join(runs, name), 1, 1)
        const start = readFileSync(log, 'utf8').length
        run(options, /Monotonic clock access requires --allow-clock/, 1)
        assert.equal(readFileSync(log, 'utf8').length, start)
        revise('44')

        // A module edit must preserve declared exports and the source snapshot used to emit them.
        const source = join(dir, 'module.dx')
        const value = '(import unused) (export/fn read [] i32/T (+ (unused/unused) 0))'
        writeFileSync(source, value, {flag: 'wx'})
        const build = (extra, expected, path = source) => {
          const bytes = execFileSync(dx, ['build', '--module', path, '-o', '-'], {cwd: app, env: {...env, ...extra}})
          const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes))
          assert.equal(instance.exports.read(), expected)
        }
        writeFileSync(entry, code.replace('(import unused)', '(import "settings.json" :as config)')
          .replace('(unused/unused)', '(config/read)'))
        run(options, '44')
        for (const path of [settings, client]) build(options, 44, path)
        writeFileSync(settings, '{"read":45}')
        utimesSync(settings, 1, 1)
        run(direct, '45')
        for (const path of [settings, client]) {
          build(direct, 45, path)
          build({...options, DX_CACHE_DIR: cold}, 45, path)
        }
        writeFileSync(entry, code.replace('(import unused)', '(import "labels.csv" :as data)')
          .replace('(unused/unused)', '(immutable-array/get (data/code) 0)'))
        run(options, '0012')
        build(options, 1, column)
        writeFileSync(table, 'code\n0021\n0030\n')
        utimesSync(table, 1, 1)
        run(direct, '0021')
        build(direct, 2, column)
        build({...options, DX_CACHE_DIR: cold}, 2, column)
        // A host build can publish a proof for a nested source and its own data dependency.
        const tool = join(dir, 'tool.dx')
        const api = join(dir, 'api.dx')
        const dependency = join(nested, 'options.dx')
        writeFileSync(dependency, configured.replace('settings.json', 'nested/settings.json'), {flag: 'wx'})
        writeFileSync(tool, code.replace('(import unused)', '(import nested/options)')
          .replace('(unused/unused)', '(options/read)'), {flag: 'wx'})
        writeFileSync(api, '(import nested/options) (export/fn read [] i32/T (options/read))', {flag: 'wx'})
        const verifyNested = (extra, expected) => {
          check(0, /^$/, extra, [], api)
          run(extra, String(expected), 0, tool)
          build(extra, expected, api)
        }
        verifyNested(options, 45)
        check(0, /^$/, {...direct, STOP_COMPILER: '1'}, [], api)
        run({...direct, NO_REBUILD: '1'}, '45', 0, tool)
        build({...direct, STOP_COMPILER: '1'}, 45, api)
        writeFileSync(dependency, '(export/fn read [] i32/T 47)')
        utimesSync(dependency, 1, 1)
        verifyNested(direct, 47)
        verifyNested({...options, DX_CACHE_DIR: cold}, 47)
        rmSync(dependency)
        check(1, /nested\/options/, options, [], api)
        build(options, 44)
        writeFileSync(source, value.replace(' 0)', ' 1)'))
        utimesSync(source, 1, 1)
        build(direct, 45)
        revise('45')
        build({...direct, EDIT_CHECKED: file}, 46)
        assert.equal(readFileSync(file, 'utf8'), valid.replace('42', '4x'))
        revise('46')
        build(direct, 47)
        build({...direct, STOP_COMPILER: '1'}, 47)
        build({...options, DX_CACHE_DIR: cold}, 47)
        const modules = join(root, '_build/dx-module-v1')
        for (const name of readdirSync(modules)) {
          assert.deepEqual(readFileSync(join(modules, name)), readFileSync(join(cold, 'dx-module-v1', name)))
        }
        revise('44')
      }
    }
    // The default cache moves with this temporary installation.
    function verifyMovedInstallation(library = false) {
      const moved = join(work, 'moved')
      const previous = readFileSync(log, 'utf8')
      // Check stderr too because a failed shell worker can leave a successful fallback.
      const verify = () => check(0, /^$/, {...options, CHECK_LOCALE: '1'}, [], 'checked/main.dx', join(moved, 'dx'))
      renameSync(root, moved)
      try {
        verify()
        const after = readFileSync(log, 'utf8')
        // This minimal installation has no record verifier, so direct library checks must run again.
        const direct = library && !fallback && portableSession
        const query = direct ? / --library check -- --locations [^\n]+\/moved\n$/ : fresh
        assert.match(after.slice(previous.length), query)
        if (!fallback) {
          verify()
          const repeated = readFileSync(log, 'utf8').slice(after.length)
          if (direct || uncached) assert.match(repeated, query)
          else assert.equal(repeated, '')
        }
      } finally {
        renameSync(moved, root)
      }
    }
    // The standard directory is required even for a loose entry without standard imports.
    verifyMovedInstallation()
    verifyMissingStandard([], ['--module'])
    writeFileSync(file, valid.replace('42', '4x'))
    utimesSync(file, timestamp, timestamp)
    verify(1, /unused\.dx:1:28: unbound name '4x'/)
    const outside = join(work, 'outside.dx')
    writeFileSync(outside, valid, {flag: 'wx'})
    rmSync(file)
    symlinkSync(outside, file)
    verify(1, /unused\.dx: cannot read file/)
    rmSync(file)
    writeFileSync(file, valid, {flag: 'wx'})
    writeFileSync(join(dir, 'lib.dx'), '(library "sample")', {flag: 'wx'})
    verify()
    verifyMovedInstallation(true)
    verify()
    verifyMissingStandard()
    writeFileSync(join(dir, 'dx.lock'), '(broken)', {flag: 'wx'})
    verify(1, /dx\.lock/)
  }
  // Crossing the size threshold after an unsaved first request must keep the original session.
  const sessionLog = join(work, 'sessions')
  const source = ';' + 'x'.repeat(large.inputBytes) + '\n(export/fn answer [] i32/T 42)'
  const query = 'check-source ' + JSON.stringify(source) + ' type 2 12'
  const replies = execFileSync(dx, ['check', '--compiler', resolve(seed), '--stdio', 'app.dx'], {
    cwd: app, env: {...env, SESSION_LOG: sessionLog}, encoding: 'utf8', input: query + '\ncheck\n' + query + '\n',
  })
  const type = {ok: true, type: '(-> i32/T)'}
  assert.deepEqual(replies.trim().split('\n').map(line => JSON.parse(line)), [type, {ok: true}, type])
  const sessions = readFileSync(sessionLog, 'utf8').trim().split('\n')
  if (portableSession) {
    assert.equal(sessions.length, 3)
    if (plainHelpers) assert.match(sessions[0], / -O gc-heap-initial-size=134217728 .* --entry session-line\.dx build$/)
    else assert.match(sessions[0], / --entry session-line\.dx build-inputs -- --proof /)
    assert.match(sessions[1], /\/session-line\.wasm$/)
    assert.match(sessions[2], / --entry app\.dx session inspect /)
  } else assert.equal(sessions.length, 1)
  for (const args of [['test'], ['run', 'app.dx'], ['select', '(form export/fn)', 'app.dx'], ['fix', 'app.dx'], ['search', '--help']]) {
    const result = spawnSync(dx, args, {cwd: app, encoding: 'utf8', env})
    assert.equal(result.status, 2, result.stderr)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /tools\/seed\.sh/)
  }
  const fixHelp = execFileSync(dx, ['help', 'fix'], {cwd: app, encoding: 'utf8', env})
  assert.match(fixHelp, /--edits/)
  for (const flag of ['--help', '-h']) {
    assert.equal(execFileSync(dx, ['fix', flag], {cwd: app, encoding: 'utf8', env}), fixHelp)
  }
  for (const command of ['test', 'deps', 'fetch', 'eval', 'type', 'recover']) {
    const result = spawnSync(dx, [command, '--help'], {cwd: app, encoding: 'utf8', env})
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout + result.stderr, /Usage:/)
  }
  const evaluationLog = join(work, 'evaluation')
  const value = execFileSync(dx, ['eval', '--compiler', resolve(seed), '--import', 'std/path', '(path/resolve "lib" "../main.dx")'],
    {cwd: app, env: {...env, SESSION_LOG: evaluationLog}, encoding: 'utf8'})
  assert.equal(value, '"main.dx" : text/T\n')
  const evaluation = readFileSync(evaluationLog, 'utf8').trim().split('\n')
  assert.match(evaluation[0], / -O gc-heap-initial-size=33554432 /)
  if (process.platform === 'darwin' || (process.platform === 'linux' && process.arch === 'x64')) {
    assert.equal(evaluation.length, 3)
    assert.match(evaluation[0], / eval-once -- /)
    assert.match(evaluation[1], / -O gc-heap-initial-size=134217728 .* --entry eval-text\.dx build$/)
    assert.match(evaluation[2], / --preload expr=.*\/value\.wasm .*\/eval-text\.wasm 16$/)
    assert.doesNotMatch(evaluation[2], / --(?:dir|env) /)
  }
  // Cold workers with the same compiler heap share a single startup probe without file grants.
  {
    const log = join(work, 'workers')
    const dependency = join(app, 'input.dx')
    const files = ['one.test.dx', 'two.test.dx']
    // This checkout has no example reader, and neither an address nor escaped source needs one.
    for (const [index, file] of files.entries()) {
      const title = index ? 'user@example.org' : 'source @example\\n'
      writeFileSync(join(app, file), '(import input) (test "' + title + '" (input/ready))', {flag: 'wx'})
    }
    // A linked directory must preserve both the compiler suite heap and cache hits.
    const linked = join(work, 'linked suites')
    symlinkSync(join(root, 'compiler'), linked, 'dir')
    for (const file of ['a.test.dx', 'b.test.dx']) {
      const path = join(root, 'compiler', file)
      writeFileSync(path, '(test "compiler" true)'.padEnd(64 * 1024), {flag: 'wx'})
      files.push(join(linked, file))
    }
    // A compiler that supports tests but rejects --help still runs normally.
    // Hold the budget at one GiB per input so concurrent builds cannot change the worker heap.
    const workerEnv = {...env, NO_HELP: '1', SESSION_LOG: log, NODE_OPTIONS: memoryBudget(files.length * 2 ** 30)}
    // Give every input a slot so adjacent ordinary files form distinct worker groups.
    const run = ({list = false, jobs = files.length} = {}) => {
      const flags = list ? ['--list'] : []
      const result = spawnSync(dx, ['test', '--compiler', resolve(seed), '--jobs', String(jobs), ...flags, ...files],
        {cwd: app, env: workerEnv, encoding: 'utf8'})
      assert.equal(result.status, 0, result.stderr)
      assert.equal(result.stderr, '')
      return result.stdout
    }
    writeFileSync(dependency, '(export/fn ready [] bool/T true)', {flag: 'wx'})
    const output = run()
    assert.match(output, /4 passed/)
    const calls = readFileSync(log, 'utf8').trim().split('\n')
    assert.equal(calls.length, 6)
    const probes = calls.slice(0, 2)
    for (const call of probes) {
      assert.match(call, / --help$/)
      assert.doesNotMatch(call, / --dir /)
    }
    const heap = call => Number(call.match(/gc-heap-initial-size=(\d+)/)[1]) / 2 ** 20
    assert.equal(new Set(probes.map(heap)).size, 2)
    for (const probe of probes) {
      assert.equal(calls.slice(2).filter(call => heap(call) === heap(probe)).length, 2)
    }
    // Editing a shared dependency must recompile both suites without another probe.
    writeFileSync(log, '')
    writeFileSync(dependency, '(export/fn ready [] bool/T (! false))')
    assert.equal(run(), output)
    const edits = readFileSync(log, 'utf8').trim().split('\n')
    assert.equal(edits.length, 2)
    // The linked checkout suites keep their own heap without increasing ordinary worker heaps.
    assert.equal(heap(edits[0]), 128)
    for (const call of edits) assert.match(call, / tests -- --table$/)

    // Listing an edit and then executing it share the engine but require different artifacts.
    writeFileSync(log, '')
    writeFileSync(dependency, '(export/fn ready [] bool/T true)')
    const listing = run({list: true})
    assert.match(listing, /user@example.org/)
    assert.equal(run({list: true}), listing)
    assert.equal(run(), output)
    const switched = readFileSync(log, 'utf8').trim().split('\n')
    assert.equal(switched.length, 4)
    for (const call of switched.slice(0, 2)) assert.match(call, / test-list$/)
    for (const call of switched.slice(2)) assert.match(call, / tests -- --table$/)
    for (const call of switched) assert.equal(heap(call), heap(edits[0]))

    // Exceeding the budget selects the smaller worker heap and requires its own warmup.
    writeFileSync(log, '')
    writeFileSync(dependency, '(export/fn ready [] bool/T (! false))')
    assert.equal(run({list: true, jobs: 2147483647}), listing)
    const limited = readFileSync(log, 'utf8').trim().split('\n')
    assert.equal(limited.length, 3)
    for (const call of limited) assert.equal(heap(call), 32)
    assert.match(limited[0], / --help$/)
    for (const call of limited.slice(1)) assert.match(call, / test-list$/)

    // One job can validate adjacent listings together but still compiles each miss separately.
    writeFileSync(log, '')
    writeFileSync(dependency, '(export/fn ready [] bool/T true)')
    assert.equal(run({list: true, jobs: 1}), listing)
    const serial = readFileSync(log, 'utf8').trim().split('\n')
    assert.equal(serial.length, 2)
    for (const call of serial) assert.match(call, / test-list$/)

    // An unsaved suite in a linked compiler directory can use the bootstrap heap before the file exists.
    const pending = relative(app, join(linked, 'pending.test.dx'))
    const excess = available / 2 ** 30 + 1
    for (const [file, jobs, mib] of [[pending, 1, bootstrapMiB], [pending, excess, 32], ['one.test.dx', 1, 128]]) {
      const args = ['test', '--compiler', resolve(seed), '--jobs', String(jobs), '--stdin-file', file]
      const options = {
        cwd: app, input: '(test "unsaved" true)', encoding: 'utf8',
        env: {...env, EXPECTED_HEAP: String(mib * 2 ** 20), NODE_OPTIONS: memoryBudget(available)},
      }
      // The unseeded checkout lacks the portable test helpers, so the fallback must start quietly.
      writeFileSync(log, '')
      const result = spawnSync(dx, args, {...options, env: {...options.env, SESSION_LOG: log}})
      assert.equal(result.status, 0, result.stderr)
      assert.equal(result.stderr, '')
      assert.match(result.stdout, /unsaved\n1 passed/)
      assert.doesNotMatch(readFileSync(log, 'utf8'), / --entry test-(?:wrapper|output)\.dx /)
      assert.equal(execFileSync(dx, [...args, '--list'], options), file + ':1:17 unsaved\n')
    }

    // A cold documentation test builds the reader and its example with the same engine configuration.
    copyForEdits(join(repo, 'support'), join(root, 'support'))
    writeFileSync(join(app, 'notes.md'), '```dx\n(test "example" true)\n```\n', {flag: 'wx'})
    const suite = join(app, 'wide.test.dx')
    const title = '(test "wide" true)'
    writeFileSync(suite, title.padEnd(64 * 1024 - 1), {flag: 'wx'})
    assert.equal(largeTest(suite, lstatSync(suite)), false)
    writeFileSync(suite, title.padEnd(64 * 1024))
    assert.equal(largeTest(suite, lstatSync(suite)), true)
    const alias = join(app, 'alias.test.dx')
    symlinkSync(suite, alias)
    assert.equal(largeTest(alias, lstatSync(suite)), false)
    for (const [jobs, wide] of [[1, false], [1, true], [2147483647, false], [2147483647, true]]) {
      writeFileSync(log, '')
      const cache = mkdtempSync(join(work, 'example cache '))
      const args = ['test', '--compiler', resolve(seed), '--jobs', String(jobs), '--list', 'notes.md']
      if (wide) args.push('wide.test.dx')
      assert.equal(execFileSync(dx, args, {
        cwd: app, encoding: 'utf8', env: {...env, DX_CACHE_DIR: cache, SESSION_LOG: log},
      }), 'notes.md:2:17 example\n' + (wide ? 'wide.test.dx:1:14 wide\n' : ''))
      const launches = readFileSync(log, 'utf8').trim().split('\n')
      const readers = launches.filter(call => call.includes('/test-files.wasm '))
      const requests = launches.filter(call => !readers.includes(call))
      assert.equal(readers.length, wide ? 2 : 1)
      assert.match(readers.at(-1), / --examples$/)
      assert.equal(requests.length, wide ? 3 : 2)
      if (plainHelpers) assert.match(requests[0], / --entry test-files\.dx build$/)
      else assert.match(requests[0], / --entry test-files\.dx build-inputs -- --proof /)
      assert.ok(requests.some(call => call.includes(' --test-block test-list -- ')))
      if (wide) assert.ok(requests.some(call => call.includes(' --entry wide.test.dx test-list -- ')))
      const expected = wide ? 256 : 128
      for (const call of requests) assert.ok(heap(call) === 32 || jobs === 1 && heap(call) === expected, call)
      assert.equal(new Set(requests.map(heap)).size, 1)
    }
  }
}

function trackLaunches(shim) {
  // Count every Node startup, including a fallback that ultimately succeeds.
  const launches = join(work, 'launches')
  env.NODE = process.execPath
  env.LAUNCHES = launches
  shim('node', 'echo "$1" >> "$LAUNCHES"\nexec "$NODE" "$@"')
  return launches
}

// Every first request gets its own empty cache while the compiler sources stay fixed.
function checkCold(launches) {
  const ordinary = {cwd: app, env, encoding: 'utf8'}
  if (['x64', 'arm64'].includes(process.arch)) {
    // A real manifest diagnostic must survive an empty cache without invoking the host.
    const project = mkdtempSync(join(work, 'cold target '))
    writeFileSync(join(project, 'lib.dx'), '(library "example" (target app (command "main.dx")))', {flag: 'wx'})
    writeFileSync(join(project, 'main.dx'), '(import helper) (fn main [] unit/T (helper/value))', {flag: 'wx'})
    const helper = join(project, 'helper.dx')
    writeFileSync(helper, '(export/fn value [] unit/T ())', {flag: 'wx'})
    const cache = join(project, 'cache')
    const sessionLog = join(project, 'target.log')
    const checkTarget = () => spawnSync(dx, ['check', '--target', 'app'], {
      cwd: project, env: {...env, DX_CACHE_DIR: cache, SESSION_LOG: sessionLog}, encoding: 'utf8',
    })
    writeFileSync(launches, '')
    for (let i = 0; i < 2; i++) {
      const result = checkTarget()
      assert.equal(result.status, 0, result.stderr)
      assert.equal(result.stdout + result.stderr, '')
    }
    const target = (...args) => spawnSync(dx, args, {
      cwd: project, env: {...env, DX_CACHE_DIR: cache, SESSION_LOG: sessionLog}, encoding: 'utf8',
    })
    const output = join(project, 'target.wasm')
    // Each helper should build just once and share the project compiler's engine.
    const checkHelper = name => {
      const calls = readFileSync(sessionLog, 'utf8').split('\n')
      const builds = calls.filter(call => call.includes(' --entry ' + name + '.dx build-inputs '))
      assert.equal(builds.length, 1, builds.join('\n'))
      assert.match(builds[0], / -O gc-heap-initial-size=134217728 /)
    }
    const build = () => target('build', '--target', 'app', '-o', output)
    const runApp = () => target('run', '--target', 'app')
    const success = result => {
      assert.equal(result.status, 0, result.stderr)
      assert.equal(result.stderr, '')
      return result.stdout
    }
    assert.equal(success(build()), '')
    checkHelper('target-entry')
    const previous = readFileSync(output)
    writeFileSync(helper, '(import std/cli) (export/fn value [] unit/T (cli/println "edited"))')
    utimesSync(helper, 1, 1)
    writeFileSync(sessionLog, '')
    assert.equal(success(runApp()), 'edited\n')
    assert.equal(success(build()), '')
    const plans = readFileSync(sessionLog, 'utf8')
    assert.equal(plans.split('/target-entry.wasm ').length - 1, 2, plans)
    assert.doesNotMatch(plans, / target -- --manifest-root | --entry target-entry\.dx build/)
    writeFileSync(sessionLog, '')
    const report = success(target('deps', '--json'))
    assert.equal(success(target('deps', '--json')), report)
    const reports = readFileSync(sessionLog, 'utf8')
    assert.equal(reports.split('/dependency-report.wasm ').length - 1, 2, reports)
    checkHelper('dependency-report')
    assert.equal(success(target('deps', '--compiler', local, '--json')), report)
    const edited = readFileSync(output)
    assert.notDeepEqual(edited, previous)
    assert.equal(readFileSync(launches, 'utf8'), '')
    success(target('build', '--compiler', local, 'main.dx', '-o', 'direct.wasm'))
    assert.deepEqual(edited, readFileSync(join(project, 'direct.wasm')))
    // The checkout relay must enforce clock grants without launching the JavaScript host.
    writeFileSync(helper, '(import std/clock) (export/fn value [] unit/T (let _ (clock/now) ()))')
    writeFileSync(launches, '')
    const denied = runApp()
    assert.equal(denied.status, 1, denied.stderr)
    assert.match(denied.stderr, /requires --allow-clock/)
    assert.equal(readFileSync(launches, 'utf8'), '')
    writeFileSync(launches, '')
    // The warm request must resolve the manifest and check its command in one compiler.
    writeFileSync(sessionLog, '')
    writeFileSync(helper, '(export/fn value [] unit/T missing)')
    utimesSync(helper, 1, 1)
    const failed = checkTarget()
    assert.equal(failed.status, 1, failed.stderr)
    assert.equal(failed.stdout, '')
    assert.equal(failed.stderr, helper + ":1:28: unbound name 'missing'\n")
    assert.match(readFileSync(sessionLog, 'utf8'), /^[^\n]+ target -- --check-command [^\n]+ app\n$/)
    for (const invalid of [build(), runApp()]) {
      assert.equal(invalid.status, 1, invalid.stderr)
      assert.equal(invalid.stdout, '')
      assert.equal(invalid.stderr, failed.stderr)
    }
    assert.deepEqual(readFileSync(output), edited)
    const alias = target('build', '--target', 'app', '-o', 'main.dx')
    assert.equal(alias.status, 2, alias.stderr)
    assert.match(alias.stderr, /Invalid output path/)
    // A direct target check has no grant for sibling dependencies.
    const manifest = join(project, 'lib.dx')
    const originalManifest = readFileSync(manifest, 'utf8')
    writeFileSync(manifest, originalManifest.replace('(target', '(depend lib (path "../shared")) (target'))
    const outside = checkTarget()
    assert.equal(outside.status, 1, outside.stderr)
    assert.equal(outside.stderr, '../shared/lib.dx: outside the granted directory\n')
    writeFileSync(manifest, originalManifest)
    const main = join(project, 'main.dx')
    renameSync(main, main + '.saved')
    symlinkSync('main.dx.saved', main)
    const linked = checkTarget()
    assert.equal(linked.status, 1, linked.stderr)
    assert.equal(linked.stderr, 'lib.dx: expected a regular command entry inside the package: main.dx\n')
    for (const mode of ['check', 'build', 'run']) {
      const result = spawnSync(dx, [mode, '--target', 'missing'], {
        cwd: project, env: {...env, DX_CACHE_DIR: cache}, encoding: 'utf8',
      })
      assert.equal(result.status, 1, result.stderr)
      assert.equal(result.stdout, '')
      assert.equal(result.stderr, "lib.dx:1:1: unknown target 'missing'\n")
    }
    assert.equal(readFileSync(launches, 'utf8'), '')
  }
  // Compare independent first inspections against the explicit command, including diagnostics.
  const lookupInput = '(import std/cli) (fn show [] unit/T (cli/println "hello"))'
  for (const [args, input, status] of [
    [['type', 'app.dx', '1', '5'], '', 0],
    [['type', '-', '1', '22'], lookupInput, 0],
    [['definition', '-', '1', '40'], lookupInput, 0],
    [['type', '-', '1', '5'], '(export/fn bad [] i32/T missing)', 1],
  ]) {
    const reference = spawnSync(dx, [args[0], '--compiler', local, ...args.slice(1)], {...ordinary, input})
    assert.equal(reference.status, status, reference.stderr)
    const cache = mkdtempSync(join(work, 'cold inspection '))
    writeFileSync(launches, '')
    const result = spawnSync(dx, args, {...ordinary, input, env: {...env, DX_CACHE_DIR: cache}})
    assert.equal(result.status, status, result.stderr)
    assert.equal(result.stdout, reference.stdout)
    assert.equal(result.stderr, reference.stderr)
    assert.equal(readFileSync(launches, 'utf8'), '')
    const lookup = join(root, 'compiler/lookup.dx')
    assert.equal(readFileSync(join(cache, 'dx-run-v1/lookup.dx.key'), 'utf8'), hash(lookup) + ' ' + lookup + '\n')
  }
  for (const mode of ['run', 'check', 'build']) {
    const fresh = mkdtempSync(join(work, 'cold ' + mode + ' '))
    writeFileSync(launches, '')
    const args = [mode, 'app.dx']
    if (mode === 'build') args.push('-o', join(fresh, 'app.wasm'))
    const coldEnv = {...env, DX_CACHE_DIR: fresh}
    // A check emits no application binary, so only a changed compiler needs validation.
    const validations = join(fresh, 'validations')
    if (mode === 'check') {
      writeFileSync(join(fresh, 'wasm-tools'), `#!/bin/sh
if [ "$1" = validate ]; then echo validate >> "$DX_VALIDATIONS"; fi
PATH="$DX_ORIGINAL_PATH" exec wasm-tools "$@"
`, {flag: 'wx', mode: 0o755})
      writeFileSync(validations, '', {flag: 'wx'})
      Object.assign(coldEnv, {DX_VALIDATIONS: validations, DX_ORIGINAL_PATH: env.PATH, PATH: fresh + ':' + env.PATH})
    }
    const result = spawnSync(dx, args, {...ordinary, env: coldEnv})
    assert.equal(result.status, 0, result.stderr)
    assert.equal(readFileSync(launches, 'utf8'), '', mode)
    const commands = join(fresh, 'dx-compiler-v1')
    const files = readdirSync(commands)
    assert.equal(files.length, 1)
    if (mode === 'check') {
      const same = readFileSync(join(commands, files[0])).equals(readFileSync(local))
      const cmp = spawnSync('bash', ['-c', 'type -P cmp'], {env}).status === 0
      assert.equal(readFileSync(validations, 'utf8'), same && cmp ? '' : 'validate\n')
    }
  }
}

// The macOS checkout rebuilds a private command before selecting the session reader.
function checkPrivateCheckout(launches) {
  const cache = mkdtempSync(join(work, 'private checkout '))
  const log = join(cache, 'calls')
  const options = {DX_CACHE_DIR: cache, SESSION_LOG: log}
  const verify = count => {
    writeFileSync(log, '')
    check(1, /^first\n$/, options)
    const calls = readFileSync(log, 'utf8').split('\n')
    assert.equal(calls.filter(call => call.endsWith(' --entry compiler/lookup.dx build')).length, count)
  }
  verify(1)
  verify(0)
  const dir = join(cache, 'dx-checkout-v1')
  const names = readdirSync(dir).filter(name => name.endsWith('.wasm'))
  assert.equal(names.length, 1)
  const command = join(dir, names[0])
  const original = readFileSync(command)
  writeFileSync(command, Buffer.alloc(original.length))
  verify(1)
  assert.deepEqual(readFileSync(command), original)
  // This compiler cannot build a session reader, so it must fail before reading stdin.
  for (const args of [['check'], ['build'], ['build', '--module']]) {
    writeFileSync(launches, '')
    const result = spawnSync(dx, [...args, '--stdio', 'app.dx'], {
      cwd: app, env: {...env, ...options}, encoding: 'utf8', input: args[0] + '\n',
    })
    assert.equal(result.status, 1, result.stderr)
    assert.equal(result.stderr, 'first\n')
    assert.equal(result.stdout, '')
    assert.equal(readFileSync(launches, 'utf8'), '')
  }
}

async function checkCheckout(shim, jobs, separateCold = false) {
  const ordinary = {cwd: app, env, encoding: 'utf8'}
  // Drain each read-only group before editing a source or changing a launcher proof.
  async function requests(items) {
    const replies = []
    await runPool([...items.keys()], Math.ceil(jobs / 2), i => new Promise((resolve, reject) => {
      const {args, input, options = ordinary} = items[i]
      let writeError
      const child = execFile(dx, args, options, (error, stdout, stderr) => {
        if (error && !Number.isInteger(error.code)) return reject(error)
        if (writeError) return reject(writeError)
        replies[i] = {status: error?.code ?? 0, stdout, stderr}
        resolve()
      })
      // A usage error can close the pipe before reading.
      child.stdin?.on('error', error => { if (error.code !== 'EPIPE') writeError = error })
      child.stdin?.end(input)
    }))
    return replies
  }

  // Exercise a linked compiler even when the caller supplied a regular file.
  const selected = join(work, 'selected.wasm')
  symlinkSync(resolve(seed), selected)
  writeFileSync(local, readFileSync(selected), {flag: 'wx'})
  assert.ok(lstatSync(local).isFile())

  // A tiny compiler command makes the selected generation observable on every check.
  const entry = join(root, 'compiler/lookup.dx')
  const dependency = join(root, 'compiler/message.dx')
  const standard = join(root, 'std/fixture.dx')
  const program = '(import std/cli) (import message) (fn main [] unit/T (do (cli/eprintln (message/get)) (cli/exit 1)))'
  // Recover a broken compiler entry without rebuilding it first.
  writeFileSync(entry, program.slice(0, -1), {flag: 'wx'})
  execFileSync(dx, ['fix', '--write', entry], {cwd: app, env})
  assert.equal(readFileSync(entry, 'utf8'), program)
  writeFileSync(dependency, '(import std/fixture) (export/fn get [] text/T (fixture/read))', {flag: 'wx'})
  writeFileSync(standard, '(export/fn read [] text/T "first")', {flag: 'wx'})
  const originalTime = Math.floor(Date.now() / 1000) - 60
  utimesSync(standard, originalTime, originalTime)
  const launches = trackLaunches(shim)
  // Successful loose inspections and ordinary source diagnostics start no Node process.
  writeFileSync(launches, '', {flag: 'wx'})
  const inspect = (args, mode = 'type') => spawnSync(realpathSync(dx), [mode, '--compiler', local, ...args],
    {cwd: app, env, encoding: 'utf8'})
  const answer = inspect(['app.dx', '1', '5'])
  assert.equal(answer.status, 0, answer.stderr)
  assert.equal(answer.stdout, '(-> unit/T)\n')
  const invalid = join(app, 'broken λ.dx')
  writeFileSync(invalid, '(export/fn bad [] i32/T missing)', {flag: 'wx'})
  const error = inspect(['broken λ.dx', '1', '5'])
  assert.equal(error.status, 1)
  assert.equal(error.stdout, '')
  assert.equal(error.stderr, invalid + ":1:25: unbound name 'missing'\n")
  const table = join(app, 'labels λ.csv')
  writeFileSync(table, 'code,label\n1\n', {flag: 'wx'})
  writeFileSync(invalid, '(import "labels λ.csv" :as labels)\n(export/fn read [] unit/T ())')
  const short = inspect(['broken λ.dx', '2', '5'])
  assert.equal(short.status, 1)
  assert.equal(short.stdout, '')
  assert.equal(short.stderr, table + ':2:2: expected 2 CSV fields, got 1\n')
  const invalidTable = inspect(['labels λ.csv', '1', '1'])
  assert.equal(invalidTable.status, 1)
  assert.equal(invalidTable.stdout, '')
  assert.equal(invalidTable.stderr, short.stderr)
  writeFileSync(table, '"code",label\r\n0012,🍋\r\n')
  const header = inspect(['--with-definition', 'labels λ.csv', '--select', '(atom code)'])
  assert.equal(header.status, 0, header.stderr)
  assert.deepEqual(JSON.parse(header.stdout),
    [{start: 0, end: 6, type: '(-> (immutable-array/T text/T))', definition: table + ':1:1'}])
  const rows = join(app, 'rows λ.json')
  writeFileSync(rows, '{"rows":[{"port":80,"tls":false},{"tls":true,"p\\u006frt":443}]}', {flag: 'wx'})
  const fields = inspect(['--with-definition', 'rows λ.json', '--select', '(atom port)'])
  assert.equal(fields.status, 0, fields.stderr)
  const sites = [{start: 10, end: 16}, {start: 45, end: 56}].map(span => ({...span, definition: rows + ':1:11'}))
  assert.deepEqual(JSON.parse(fields.stdout), sites.map(site => ({...site, type: 'i32/T'})))
  const uses = inspect(['rows λ.json', '--offset', String(sites[1].start)], 'references')
  assert.equal(uses.status, 0, uses.stderr)
  assert.deepEqual(JSON.parse(uses.stdout), sites)
  assert.equal(readFileSync(launches, 'utf8'), '')
  // Workspace selection and malformed requests must report the same positions and usage.
  for (const [status, args] of [[0, ['1', '5']], [1, ['1', '1']], [2, ['--offset', '-0']]]) {
    const plain = inspect(['app.dx', ...args])
    const granted = inspect(['--workspace', '.', 'app.dx', ...args])
    assert.equal(plain.status, status, plain.stderr)
    assert.equal(granted.status, status, granted.stderr)
    assert.equal(plain.stdout, granted.stdout)
    assert.equal(plain.stderr, granted.stderr)
  }
  assert.equal(readFileSync(launches, 'utf8'), '')
  assert.equal(inspect(['--workspace', 'missing', 'app.dx', '0', '1']).status, 2)
  assert.equal(inspect(['--workspace', 'missing', 'app.dx', '1', '5']).status, 1)
  assert.equal(readFileSync(launches, 'utf8'), '')
  const interrupted = spawnSync(dx, ['type', '--compiler', local, '--workspace', '.', 'app.dx', '1', '5'],
    {cwd: app, env: {...env, STOP_COMPILER: '1'}, encoding: 'utf8'})
  assert.equal(interrupted.status, 1)
  assert.match(interrupted.stderr, /SIGTERM/)
  assert.equal(readFileSync(launches, 'utf8'), '')
  if (process.platform === 'darwin') {
    checkPrivateCheckout(launches)
    // Route the remaining cache corruption checks through the JavaScript checkout compiler.
    env.OSTYPE = 'portable'
  }
  writeFileSync(launches, '')
  check(1, /^first\n$/)
  assert.match(readFileSync(launches, 'utf8'), /^[^\n]+\n$/)
  check(0, /^$/, {DX_COMPILER: local})
  check(0, /^$/, {DX_COMPILER: 'missing'}, ['--compiler', local])
  check(2, /DX_COMPILER/, {DX_COMPILER: 'missing'})
  if (proofsAvailable) {
    // Make a stale compiler and lost stdin visible in the same diagnostic.
    const piped = `(import std/cli) (import std/text) (import message)
(fn main [] unit/T
  (match (cli/read-stdin-text)
    ((Ok input)
      (if (text/= input "ok") ()
        (do (cli/eprintln (text/format "<stdin>:" (message/get) ":" input))
          (cli/exit 1))))
    (_ (trap))))`
    // Exercise parallel verification of both current and previous compiler builds.
    const imports = Array.from({length: 64}, (_, i) => {
      const name = 'part-' + i
      writeFileSync(join(root, 'compiler', name + '.dx'), '(export/fn value [] i32/T 0)', {flag: 'wx'})
      return '(import ' + name + ')'
    })
    writeFileSync(entry, imports.join('\n') + '\n' + piped)
    const scratch = mkdtempSync(join(work, 'stdin cache '))
    let serial = 0
    const read = (expected, count, mode = 'check', cache = scratch, flags = {}) => {
      const input = mode === 'target' ? '' : expected ? 'live λ ' + ++serial : 'ok'
      const args = mode === 'target' ? ['check', '--target', 'app'] : mode === 'deps' ? [mode] : [mode, '-']
      writeFileSync(launches, '')
      const child = spawnSync(dx, args, {
        cwd: app, env: {...env, DX_CACHE_DIR: cache, ...flags}, encoding: 'utf8', input,
      })
      assert.equal(child.status, expected ? 1 : 0, child.stderr)
      assert.equal(child.stdout, '')
      assert.equal(child.stderr, expected ? '<stdin>:' + expected + ':' + input + '\n' : '')
      assert.equal(readFileSync(launches, 'utf8').split('\n').length - 1, count)
    }
    const coldLaunches = spawnSync('bash', ['-c', 'type -P wasm-tools'], {env}).status === 0 ? 0 : 1
    if (coldLaunches === 0) {
      // A cold build must save the compiler proof even when the piped source is invalid.
      const cold = mkdtempSync(join(work, 'build cache '))
      read('first', 0, 'build', cold)
      read('first', 0, 'build', cold)
    }
    // Dependency queries can prepare the checkout compiler and share it with other queries.
    const graph = mkdtempSync(join(work, 'dependency cache '))
    read('first', coldLaunches, 'deps', graph)
    read('first', 0, 'deps', graph)
    read('first', 0, 'check', graph)
    // Both manifest selection and compilation must use the verified published command.
    const targets = mkdtempSync(join(work, 'target cache '))
    const targetLaunches = directLinux ? coldLaunches : 1
    if (spawnSync('bash', ['-c', 'type -P cmp'], {env}).status === 0) {
      read('first', targetLaunches, 'target', targets)
      read('first', 0, 'target', targets)
      const dir = join(targets, 'dx-compiler-v1')
      const published = join(dir, readdirSync(dir)[0])
      const bytes = readFileSync(published)
      writeFileSync(published, Buffer.alloc(bytes.length))
      read('first', targetLaunches, 'target', targets)
      assert.deepEqual(readFileSync(published), bytes)
    }
    read('first', coldLaunches)
    read('first', 0)
    read(null, 0)
    const proofs = join(scratch, 'dx-run-v1')
    const saved = join(proofs, readdirSync(proofs).find(name => name.endsWith('.wasm')))
    const broken = readFileSync(saved)
    broken[0] ^= 1
    writeFileSync(saved, broken)
    read('first', coldLaunches)
    read('first', 0)
    writeFileSync(standard, '(export/fn read [] text/T "other")')
    utimesSync(standard, originalTime, originalTime)
    read('other', targetLaunches, 'target', targets)
    read('other', coldLaunches, 'deps', graph)
    read('other', 0, 'deps', graph)
    read('other', coldLaunches)
    read('other', 0)
    if (coldLaunches === 0) {
      // A newer timestamp cannot force a rebuild of either verified compiler.
      const replay = value => {
        writeFileSync(standard, `(export/fn read [] text/T "${value}")`)
        read(value, 0, 'check', scratch, {NO_REBUILD: '1'})
      }
      replay('other')
      replay('first')
      replay('other')
      // An incomplete previous publication must never execute with a mismatched proof.
      const previous = saved.replace(/\.wasm$/, '.previous.wasm')
      assert.ok(lstatSync(previous).isFile())
      writeFileSync(previous, readFileSync(saved))
      writeFileSync(standard, '(export/fn read [] text/T "first")')
      utimesSync(standard, originalTime, originalTime)
      read('first', 0)
      replay('other')
    }
    // An empty custom section changes only the seed bytes.
    const seedBytes = readFileSync(local)
    writeFileSync(local, Buffer.concat([seedBytes, Buffer.from([0, 1, 0])]))
    read('other', coldLaunches)
    read('other', 0)
    writeFileSync(local, seedBytes)
    writeFileSync(standard, '(export/fn read [] text/T "first")')
    utimesSync(standard, originalTime, originalTime)
    writeFileSync(entry, program)
  }
  const hit = {NO_REBUILD: '1'}
  const cache = join(root, '_build/dx-compiler-v1')
  const initial = join(cache, readdirSync(cache)[0])
  const original = readFileSync(initial)
  assert.equal(lstatSync(initial).mode & 0o777, 0o600)
  // This miniature compiler builds a different command, so its record must carry the full output.
  const slot = join(root, '_build/dx-standalone-v2', hash(realpathSync(entry)) + '.bin')
  const {metadata, bytes} = readArtifact(slot)
  assert.deepEqual(bytes, original)
  // A valid native proof could repair either damaged record without rebuilding.
  const direct = join(root, '_build/dx-run-v1', hash(realpathSync(entry)) + '.wasm')
  const proofBytes = lstatSync(direct, {throwIfNoEntry: false}) ? readFileSync(direct) : undefined
  if (proofBytes) writeFileSync(direct, Buffer.alloc(proofBytes.length))
  for (const damaged of [
    encodeArtifact(metadata, Buffer.alloc(0)),
    encodeArtifact({...metadata, key: 'seed:' + metadata.key}, bytes),
  ]) {
    writeFileSync(slot, damaged)
    const miss = spawnSync(dx, ['test', '-'], {...ordinary, env: {...env, ...hit}, input: '(test "miss" true)'})
    assert.equal(miss.status, 1, miss.stderr)
    assert.match(miss.stderr, /unexpected rebuild/)
  }
  if (proofBytes) writeFileSync(direct, proofBytes)
  writeFileSync(slot, encodeArtifact(metadata, bytes))
  // Cached results are optional but the selected command must be available by path.
  const blocked = join(work, 'blocked')
  mkdirSync(blocked)
  symlinkSync(join(work, 'missing cache'), join(blocked, 'dx-compiler-v1'))
  check(1, /Could not rebuild the dX compiler/, {DX_CACHE_DIR: blocked})
  utimesSync(initial, originalTime, originalTime)
  for (const output of [local, initial]) {
    const result = spawnSync(dx, ['build', 'app.dx', '-o', output], {cwd: app, env, encoding: 'utf8'})
    assert.equal(result.status, 2, result.stderr)
    assert.match(result.stderr, /Invalid output path/)
  }
  const linkedApp = join(work, 'linked app')
  symlinkSync(app, linkedApp, 'dir')
  const mapped = join(linkedApp, 'mapped.wasm')
  linkSync(initial, mapped + '.map')
  const alias = spawnSync(dx, ['build', '--source-map', 'app.dx', '-o', mapped], {cwd: app, env, encoding: 'utf8'})
  assert.equal(alias.status, 2, alias.stderr)
  assert.match(alias.stderr, /Invalid output path/)
  assert.deepEqual(readFileSync(initial), original)
  rmSync(mapped + '.map')
  // The checkout relay writes the sidecar without starting a JavaScript process.
  writeFileSync(launches, '')
  execFileSync(dx, ['build', '--compiler', local, '--source-map', 'app.dx', '-o', mapped], {cwd: app, env})
  assert.deepEqual(JSON.parse(readFileSync(mapped + '.map')).sources, ['app.dx'])
  if (canBootstrap && directLinux) assert.equal(readFileSync(launches, 'utf8'), '')
  else assert.match(readFileSync(launches, 'utf8'), /^[^\n]+\n$/)
  for (const args of [['build', 'app.dx'], ['build', '--module', 'app.dx'], ['run', 'app.dx'], ['locate', '1'],
    ['test', '--workspace', '.', 'app.dx'], ['type', '--workspace', '.', 'app.dx', '1', '5'],
    ['fetch', '--workspace', '.'], ['search', 'main', 'app.dx', 'app.dx']]) {
    writeFileSync(launches, '')
    const result = spawnSync(dx, args, {cwd: app, env, encoding: 'utf8'})
    assert.equal(result.status, args[0] === 'search' ? 2 : 1, result.stderr)
    assert.match(result.stderr, /first/)
    const native = ['search', 'type'].includes(args[0]) || (args[0] === 'fetch' && proofsAvailable && directLinux) ||
      (['build', 'run', 'locate'].includes(args[0]) && canBootstrap && directLinux)
    const starts = readFileSync(launches, 'utf8')
    if (native) assert.equal(starts, '', args.join(' '))
    else assert.match(starts, /^[^\n]+\n$/, args.join(' '))
  }
  if (proofsAvailable) {
    // A checkout without sha256sum builds privately and keeps simple diagnostics off Node.
    const host = mkdtempSync(join(work, 'host query '))
    for (const name of ['node', 'wasmtime']) symlinkSync(join(bin, name), join(host, name))
    const names = ['bash', 'mktemp', 'rm']
    const paths = execFileSync('bash', ['-c', 'type -P "$@"', '_', ...names], {encoding: 'utf8'}).trim().split('\n')
    names.forEach((name, i) => symlinkSync(paths[i], join(host, name)))
    writeFileSync(launches, '')
    const result = spawnSync(dx, ['type', '--workspace', '.', 'app.dx', '1', '5'],
      {cwd: app, env: {...env, PATH: host}, encoding: 'utf8'})
    assert.equal(result.status, 1, result.stderr)
    assert.equal(result.stdout, '')
    assert.equal(result.stderr, 'first\n')
    assert.equal(readFileSync(launches, 'utf8'), '')
  }
  // The fake compiler reports its generation on the first request.
  for (const [args, input] of [
    [['eval', '42']], [['eval', '--stdio'], '42\n'], [['recover', local]],
    [['check', '--stdio', 'app.dx'], 'check\n'], [['build', '--stdio', 'app.dx'], 'build\n'],
    [['build', '--module', '--stdio', 'app.dx'], 'build\n'],
  ]) {
    writeFileSync(launches, '')
    const result = spawnSync(dx, args, {cwd: app, env, input, encoding: 'utf8'})
    if (args[0] === 'check' || args[0] === 'build') {
      assert.equal(result.status, 0, result.stderr)
      assert.deepEqual(JSON.parse(result.stdout), {ok: false, diagnostic: 'first'})
    } else {
      assert.equal(result.status, 1, result.stderr)
      assert.equal(result.stderr, 'first\n')
    }
    // A private session reader build reports this compiler failure before consuming stdin.
    const portableStream = args[0] === 'eval' && args[1] === '--stdio' && directLinux
    if (args[0] === 'recover' || portableStream) assert.equal(readFileSync(launches, 'utf8'), '', args.join(' '))
    else assert.match(readFileSync(launches, 'utf8'), /^[^\n]+\n$/, args.join(' '))
  }
  const linked = join(app, 'linked.wasm')
  linkSync(initial, linked)
  const denied = spawnSync(dx, ['build', '--stdio', 'app.dx', '-o', linked], {cwd: app, env, encoding: 'utf8'})
  assert.equal(denied.status, 2, denied.stderr)
  assert.match(denied.stderr, /Invalid output path/)
  assert.deepEqual(readFileSync(initial), original)
  rmSync(linked)
  // Matching sizes and restored timestamps cannot authenticate a cached command or its inputs.
  const changed = Buffer.from(original)
  changed[0] ^= 1
  writeFileSync(initial, changed)
  utimesSync(initial, originalTime, originalTime)
  check(1, /^first\n$/, hit)
  assert.deepEqual(readFileSync(initial), original)
  writeFileSync(initial, 'damaged')
  check(1, /^first\n$/, hit)
  assert.deepEqual(readFileSync(initial), original)
  writeFileSync(standard, '(export/fn read [] text/T "other")')
  utimesSync(standard, originalTime, originalTime)
  check(1, /^other\n$/)
  assert.deepEqual(readFileSync(initial), original)
  writeFileSync(dependency, '(export/fn get [] text/T "local")')
  check(1, /^local\n$/)
  rmSync(standard)
  check(1, /^local\n$/, hit)
  writeFileSync(entry, program.replace('(message/get)', '"entry"'))
  check(1, /^entry\n$/)
  writeFileSync(entry, '(fn main [] unit/T false)')
  check(1, /lookup.dx:.*expects unit\/T, got bool\/T/)
  // WAT recovery checks for its external parser before trying to rebuild the checkout.
  const failing = [['test', 'app.dx'], ['deps'], ['fetch'], ['search', 'main', 'app.dx'], ['type', 'app.dx', '1', '5'],
    ['eval', '--stdio'], ['recover', local], ['recover', '--wat', '-'],
    ['check', '--stdio', 'app.dx'], ['build', '--stdio', 'app.dx']]
  for (const [index, result] of (await requests(failing.map(args => ({args})))).entries()) {
    assert.equal(result.status, failing[index][0] === 'search' ? 2 : 1, result.stderr)
    assert.equal(result.stdout, '')
    if (!hasWasmTools && failing[index][1] === '--wat') {
      assert.equal(result.stderr, 'Recovering WAT requires wasm-tools on PATH.\n')
    } else assert.match(result.stderr, /^Could not rebuild.*\n.*lookup.dx:.*expects unit\/T, got bool\/T/)
  }
  // Invalid session arguments should fail before a broken checkout can obscure the error.
  for (const [args, message] of [
    [['check', '--stdio', '-'], /Source on stdin cannot share stdin/],
    [['build', '--stdio', 'app.dx', '-o', 'app.dx'], /Invalid output path/],
  ]) {
    const result = spawnSync(dx, args, {cwd: app, env, encoding: 'utf8'})
    assert.equal(result.status, 2, result.stderr)
    assert.match(result.stderr, message)
  }
  // A startup failure must flush more than one pipe buffer before exiting.
  const missing = 'missing' + 'x'.repeat(160000)
  writeFileSync(entry, '(fn main [] unit/T ' + missing + ')')
  const failure = spawnSync(dx, ['eval', '--stdio'], {cwd: app, env, encoding: 'utf8'})
  assert.equal(failure.status, 1)
  assert.ok(failure.stderr.includes(missing))
  writeFileSync(entry, program)
  check(1, /^local\n$/)
  rmSync(dependency)
  check(1, /message.dx/)
  writeFileSync(dependency, '(export/fn get [] text/T "again")', {flag: 'wx'})
  check(1, /^again\n$/)
  writeFileSync(local, 'broken seed')
  check(1, /Could not rebuild/)
  writeFileSync(local, readFileSync(selected))
  rmSync(join(root, '_build'), {recursive: true})
  check(1, /^again\n$/)
  assert.deepEqual(readFileSync(local), readFileSync(seed))
  if (proofsAvailable) {
    // Use the real compiler graph so a transitive edit cannot hide behind a saved run or check.
    rmSync(join(root, 'compiler'), {recursive: true})
    copyForEdits(join(repo, 'compiler'), join(root, 'compiler'), ['body.dx'])
    const run = ['run', 'app.dx']
    if (canBootstrap && !separateCold) checkCold(launches)
    writeFileSync(launches, '')
    const cold = spawnSync(dx, run, ordinary)
    assert.equal(cold.status, 0, cold.stderr)
    if (canBootstrap) assert.equal(readFileSync(launches, 'utf8'), '')
    // The general runner must reuse the native bootstrap result without another build.
    const suite = spawnSync(dx, ['test', '--filter', 'fixed point', '-'], {
      ...ordinary, env: {...env, ...hit}, input: '(test "fixed point" true)',
    })
    assert.equal(suite.status, 0, suite.stderr)
    assert.equal(suite.stdout, 'ok <stdin> · fixed point\n1 passed, 0 failed, 0 file errors\n')
    // An exact self-build must validate the seed without caching a second copy of its bytes.
    const record = readArtifact(slot)
    assert.ok(!record.bytes.equals(readFileSync(local)))
    assert.equal(record.metadata.key.startsWith('seed:'), record.bytes.length === 0)
    // A retained compiler must recheck every imported source even after a successful test.
    const body = join(root, 'compiler/body.dx')
    const bodyBytes = readFileSync(body)
    const saved = join(app, 'fixed.test.dx')
    writeFileSync(saved, '(test "fixed point" true)', {flag: 'wx'})
    const child = spawn(dx, ['test', '--stdio', 'fixed.test.dx'], {cwd: app, env: {...env, ...hit}, timeout: 30000})
    const lines = protocolLines(child.stdout)
    const closed = once(child, 'close')
    async function repeat() {
      child.stdin.write('test\n')
      return JSON.parse((await lines.next()).value)
    }
    try {
      const first = await repeat()
      assert.equal(first.status, 0, first.stderr)
      assert.deepEqual(await repeat(), first)
      const changed = Buffer.from(bodyBytes)
      changed[0] ^= 1
      writeFileSync(body, changed)
      utimesSync(body, 1, 1)
      assert.match((await repeat()).stderr, /unexpected rebuild/)
      writeFileSync(body, bodyBytes)
      utimesSync(body, 1, 1)
      assert.deepEqual(await repeat(), first)
    } finally {
      child.stdin.end()
      assert.deepEqual(await closed, [0, null])
      rmSync(saved)
    }
    const input = '(export/fn app [] unit/T ())'
    const directory = mkdtempSync(join(work, 'selector tree '))
    writeFileSync(join(directory, 'example.dx'), input, {flag: 'wx'})
    const select = (...flags) => ['select', ...flags, '--forms', '(form export/fn app)', '-']
    function checkListing(...flags) {
      const result = spawnSync(dx, select(...flags), {...ordinary, input})
      assert.equal(result.status, 0, result.stderr)
      assert.equal(result.stdout, input + '\n')
    }
    const search = (...flags) => execFileSync(dx, ['search', ...flags, 'app', '-'],
      {cwd: app, env, input, encoding: 'utf8'})
    const match = '-:1:' + input + '\n'
    assert.equal(search(), match)
    const piped = ['check', '-']
    checkListing()
    check(0, /^$/)
    // The standard entry shares a dependency with the compiler that checks it.
    writeFileSync(standard, '(import std/bool)', {flag: 'wx'})
    check(0, /^$/, {}, [], standard)
    const sample = 'inspection.dx'
    const source = `(export/fn id [(x i32/T)] i32/T x)
(fn main [] unit/T (do (id 1) ()))`
    writeFileSync(join(app, sample), source, {flag: 'wx'})
    // A workspace spelling requiring lexical resolution can leave only a host record.
    mkdirSync(join(app, 'config'))
    writeFileSync(join(app, 'config/options.json'), '{"port":8000}', {flag: 'wx'})
    const configured = join(app, 'configured.dx')
    writeFileSync(configured, '(import "config/options.json" :as cfg) (export/fn read [] i32/T (cfg/port))', {flag: 'wx'})
    check(0, /^$/, {}, ['--workspace', 'config/..'], configured)
    const checks = join(work, 'compiler checks')
    writeFileSync(checks, '', {flag: 'wx'})
    check(0, /^$/, {SESSION_LOG: checks}, [], configured)
    // The first loose check records the inputs independently of the workspace runner.
    assert.match(readFileSync(checks, 'utf8'), /--entry configured\.dx check-inputs -- --proof /)
    check(0, /^$/, {STOP_COMPILER: '1'}, [], configured)
    const queries = ['-', sample].flatMap(file => [
      ['type', file, '1', '12'], ['definition', file, '2', '25'], ['references', file, '1', '17'],
      ['rename', file, '1', '17', 'item'], ['effects', file, 'main'], ['calls', file], ['bindings', file],
      ['bindings', '--origins', file], ['calls', '--bindings', file], ['type', '--with-definition', file, '--offsets', '11', '32'],
      ['type', '--sexp', '--with-definition', file, '--select', '(atom id)'],
      ['type', '--with-definition', '--sexp', file, '--select', '(atom id)'],
    ])
    const scratch = mkdtempSync(join(work, 'inspection '))
    const options = {cwd: app, env: {...env, TMPDIR: scratch}, encoding: 'utf8'}
    const inspect = (input, ...args) => spawnSync(dx, args, {...options, input})
    const command = ([mode, ...args], flags) => [mode, ...flags, ...args]
    const lookup = (query, ...flags) => inspect(source, ...command(query, flags))
    const batch = (queries, ...flags) => requests(queries.map(query => ({args: command(query, flags), input: source, options})))
    const compare = (actual, expected) => {
      assert.equal(actual.status, expected.status, actual.stderr)
      assert.equal(actual.stdout, expected.stdout)
      assert.equal(actual.stderr, expected.stderr)
    }
    // Use a workspace with a parent component as the reference for both files and stdin.
    const reference = ['--compiler', relative(app, local), '--workspace', 'config/..']
    const expected = await batch(queries, ...reference)
    for (const reply of expected) assert.equal(reply.status, 0, reply.stderr)
    const rejectedQueries = [sample, '-'].flatMap(file => [
      ['type', file, '--offset', '-0'], ['type', '--with-definition', file, '--offsets'],
      ['type', '--with-definition', '--sexp', file, '--offsets', '0'], ['calls', '--bindings', file, 'extra'],
      ['bindings', '--origins', '--origins', file],
    ])
    const rejectedReplies = await batch(rejectedQueries, ...reference)
    for (const reply of rejectedReplies) assert.equal(reply.status, 2, reply.stderr)
    // The first piped query saves the rebuilt command without consuming its input.
    compare(lookup(queries[0]), expected[0])
    writeFileSync(launches, '')
    const warmReplies = await batch(queries)
    warmReplies.forEach((reply, i) => compare(reply, expected[i]))
    // The same verified checkout and workspace serve entries reached from a sibling directory.
    const sibling = '../app/' + sample
    compare(lookup(['definition', sibling, '2', '25']), lookup(['definition', sample, '2', '25']))
    compare(lookup(['type', sibling, '1', '12'], '--compiler', relative(app, local), '--workspace', '..'), expected[0])
    check(0, /^$/, {STOP_COMPILER: '1'}, [], '../app/app.dx')
    const warmRejections = await batch(rejectedQueries)
    warmRejections.forEach((reply, i) => compare(reply, rejectedReplies[i]))
    const expression = ['eval', '--type', '(i32// 1 0)']
    const type = inspect('', ...expression)
    assert.equal(type.status, 0, type.stderr)
    assert.equal(type.stdout, 'i32/T\n')
    const warm = spawnSync(dx, run, ordinary)
    assert.equal(search(), match)
    for (const paths of [[], ['.']]) {
      assert.equal(execFileSync(dx, ['search', '-l', 'fn app', ...paths],
        {cwd: directory, env, encoding: 'utf8'}), 'example.dx\n')
    }
    checkListing()
    assert.equal(execFileSync(dx, ['select', '--forms', '(form export/fn app)', directory],
      {cwd: app, env, encoding: 'utf8'}), input + '\n')
    check(0, /^$/)
    // The earlier host cache hit also published a reusable check for the nested configuration.
    check(0, /^$/, {STOP_COMPILER: '1'}, [], configured)
    check(0, /^$/, {STOP_COMPILER: '1'}, ['--workspace', '..'], configured)
    // A new entry can use the verified checkout command even before its first successful check.
    const draft = join(app, 'draft.dx')
    writeFileSync(draft, '(export/fn bad [] i32/T missing)', {flag: 'wx'})
    check(1, /\/draft\.dx:1:25: unbound name 'missing'\n$/, {}, [], draft)
    writeFileSync(draft, '(import inspection) (export/fn read [] i32/T (inspection/id 42))')
    check(0, /^$/, {}, [], draft)
    check(0, /^$/, {STOP_COMPILER: '1'}, [], draft)
    // Wrong keys must retry the canonical proof without invoking Node or rebuilding.
    const checkKeys = join(root, '_build/dx-check-v1')
    const lookupHint = join(root, '_build/dx-run-v1/lookup.dx.key')
    const lookupEntry = join(root, 'compiler/lookup.dx')
    assert.equal(readFileSync(join(checkKeys, 'draft.dx.key'), 'utf8'), hash(draft) + ' ' + draft + '\n')
    assert.equal(readFileSync(join(checkKeys, 'configured.dx.key'), 'utf8'), hash(configured) + ' ' + configured + '\n')
    assert.equal(readFileSync(lookupHint, 'utf8'), hash(lookupEntry) + ' ' + lookupEntry + '\n')
    writeFileSync(join(checkKeys, 'fixture.dx.key'), hash(draft) + ' ' + standard + '\n')
    writeFileSync(lookupHint, '0'.repeat(64) + ' ' + lookupEntry + '\n')
    assert.equal(spawnSync(dx, piped, {...ordinary, input}).status, 0)
    writeFileSync(lookupHint, hash(lookupEntry) + ' ' + lookupEntry + '\n')
    check(0, /^$/, {STOP_COMPILER: '1'}, [], standard)
    // Even a backdated edit must be read under the original standard namespace.
    writeFileSync(standard, Buffer.from([255]))
    utimesSync(standard, originalTime, originalTime)
    check(1, /^std\/fixture\.dx: invalid UTF-8 at byte 0\n$/, {}, [], standard)
    writeFileSync(standard, '(import std/bool) (export/fn answer [] i32/T 42)')
    check(0, /^$/, {}, [], standard)
    check(0, /^$/, {STOP_COMPILER: '1'}, [], standard)
    assert.equal(spawnSync(dx, piped, {...ordinary, input}).status, 0)
    const diagnostic = spawnSync(dx, piped, {...ordinary, input: '(export/fn app [] unit/T false)'})
    assert.equal(diagnostic.status, 1)
    assert.match(diagnostic.stderr, /^<stdin>:.*expects unit\/T, got bool\/T/)
    assert.equal(warm.status, 0, warm.stderr)
    const localQuery = (...flags) => inspect('(import inspection)\n(export/fn inspect [] i32/T (inspection/id 2))',
      'type', ...flags, '-', '--select', '(atom inspection/id)')
    const isolated = localQuery()
    assert.equal(isolated.status, 1)
    assert.match(isolated.stderr, /^<stdin>:1:1: inspection\.dx: not found/)
    const granted = localQuery('--workspace', '.')
    assert.equal(granted.status, 0, granted.stderr)
    assert.equal(JSON.parse(granted.stdout)[0].type, '(-> i32/T i32/T)')
    const grant = mkdtempSync(join(work, 'source grant '))
    const files = join(grant, 'inputs\n')
    mkdirSync(files)
    symlinkSync(files, join(app, 'linked inputs'))
    const dep = join(files, 'selected.dx')
    const code = '(import selected) (export/fn read [] i32/T (selected/get))'
    const checkGrant = () => inspect(code, 'check', '--workspace', 'linked inputs', '-')
    writeFileSync(dep, '(export/fn get [] i32/T 42)', {flag: 'wx'})
    assert.equal(checkGrant().status, 0)
    const located = inspect(code, 'definition', '--workspace', files, '-', '--select', '(atom selected/get)')
    assert.equal(located.status, 0, located.stderr)
    assert.equal(JSON.parse(located.stdout)[0].definition, dep + ':1:12')
    writeFileSync(dep, '(export/fn get [] bool/T true)')
    const changed = checkGrant()
    assert.equal(changed.status, 1)
    assert.match(changed.stderr, /^<stdin>:.*expects i32\/T, got bool\/T/)
    assert.equal(readFileSync(launches, 'utf8'), '')
    // The entry resolves parent components before following links, while the workspace follows the link first.
    const interior = '../app/linked inputs/../' + sample
    compare(lookup(['type', interior, '1', '12']), expected[0])
    const outside = lookup(['type', sibling, '1', '12'], '--workspace', 'linked inputs/..')
    assert.equal(outside.status, 1)
    assert.match(outside.stderr, /inside the granted workspace/)
    const invalidRoot = lookup(['type', sibling, '1', '12'], '--workspace', sample + '/..')
    assert.equal(invalidRoot.status, 1)
    assert.match(invalidRoot.stderr, /ENOTDIR/)
    const parentDep = join(grant, 'selected.dx')
    writeFileSync(parentDep, '(export/fn get [] i32/T 42)', {flag: 'wx'})
    const parent = inspect(code, 'definition', '--workspace', 'linked inputs/..', '-', '--select', '(atom selected/get)')
    assert.equal(parent.status, 0, parent.stderr)
    assert.equal(JSON.parse(parent.stdout)[0].definition, parentDep + ':1:12')
    // The error belongs to the directory selected before the workspace link moved.
    writeFileSync(dep, '(export/fn bad [] unit/T false)')
    const moved = spawnSync(dx, ['type', '--compiler', local, '--workspace', 'linked inputs', '-', '1', '12'],
      {cwd: app, env: {...env, MOVE_WORKSPACE: 'linked inputs'}, input: code, encoding: 'utf8'})
    assert.equal(moved.status, 1)
    assert.equal(moved.stderr, dep + ':1:26: function result expects unit/T, got bool/T\n')
    assert.equal(lstatSync(join(app, 'linked inputs.old')).isSymbolicLink(), true)
    for (const file of [sample, '-']) {
      const missing = ['type', file, '1', '1']
      const reply = lookup(missing, ...reference)
      compare(lookup(missing), reply)
    }
    // A bad query must release the temporary input root even with a relative compiler.
    const usage = lookup(['type', '-', '--offset', '-0'], '--compiler', relative(app, local))
    assert.equal(usage.status, 2, usage.stderr)
    assert.match(usage.stderr, /^Usage: dx type /)
    assert.deepEqual(readdirSync(scratch), [])
    // A broken selector must report the build failure without launching the host reader.
    const listing = join(root, 'tools/select.dx')
    const original = readFileSync(listing)
    writeFileSync(listing, '(')
    writeFileSync(launches, '')
    const failedListing = spawnSync(dx, select(), {...ordinary, input})
    assert.equal(failedListing.status, 2, failedListing.stderr)
    assert.equal(failedListing.stdout, '')
    assert.match(failedListing.stderr, /select\.dx:1:1: unclosed delimiter/)
    assert.equal(readFileSync(launches, 'utf8'), '')
    writeFileSync(listing, original)
    writeFileSync(join(root, 'compiler/body.dx'), '(')
    const [invalid, checked, invalidType, broken, stale, rejected] = await requests([
      {args: run}, {args: ['check', 'app.dx']}, {args: expression, input: '', options},
      {args: queries[0], input: source, options}, {args: piped, input}, {args: select(), input},
    ])
    for (const result of [invalid, checked, invalidType, broken, stale]) {
      assert.equal(result.status, 1, result.stderr)
      assert.match(result.stderr, /body\.dx/)
    }
    assert.equal(checked.stdout, '')
    assert.equal(rejected.status, 2, rejected.stderr)
    assert.match(rejected.stderr, /body\.dx/)
    checkListing('--compiler', local)
    assert.equal(search('--compiler', local), match)
    checkSourcePreviews(launches)
  }
}
