import {encodeArtifact, readArtifact} from '../tools/artifact.mjs'
import {compileTests, testCachePath} from '../tools/test-compiler.mjs'
import {protocolLines, withToolModules} from '../tools/standalone-session.mjs'
import {compileStandalone, sourceLayout, workerHeap} from '../tools/standalone.mjs'
import {bootstrapJobs, runWorkerCheck} from './bootstrap-worker.mjs'
import {fixtureCommand} from './fixture.mjs'
import assert from 'node:assert/strict'
import {spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {createHash} from 'node:crypto'
import {cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {workerData} from 'node:worker_threads'

const launcher = fileURLToPath(new URL('../dx', import.meta.url))
// Test cache entries use the physical source directory even if TMPDIR names a link.
const cwd = realpathSync.native(mkdtempSync(join(tmpdir(), 'dx tests ')))
function cache(file) {
  return testCachePath(join(cwd, file))
}
const write = (file, source) => writeFileSync(join(cwd, file), source)
function run(status, ...args) {
  return runInput(status, undefined, ...args)
}
function runInput(status, input, ...args) {
  const r = spawnSync(launcher, ['test', ...args], {cwd, input, encoding: 'utf8'})
  assert.equal(r.status, status, r.stdout + r.stderr)
  return r
}
async function checkTestSnapshot(compiler) {
  const file = join(cwd, 'changed.test.dx')
  const source = '(test "change" (= 42 42))'
  const changed = '(test "change" (= 43 42))'
  try {
    // Force an edit between discovery and the compiler opening the file on a miss.
    for (const list of [false, true]) {
      const compiled = list ? changed + '\n(test "extra" false)' : changed
      writeFileSync(file, compiled, {flag: list ? 'w' : 'wx'})
      const [{result}] = await Array.fromAsync(compileTests([{file, source}], list, 1, {compiler}))
      assert.equal(result.error, undefined)
      assert.equal(result.source, compiled)
      assert.equal(result.tests.length, list ? 2 : 1)
      const [, , , , start, end] = result.tests[0]
      assert.equal(result.source.slice(start, end), '(= 43 42)')
    }
  } finally {
    rmSync(testCachePath(file), {force: true})
    rmSync(file, {force: true})
  }
}

async function checkCachedBatch(compiler, entries) {
  // A valid digest does not guarantee that the current engine will accept the module.
  const second = testCachePath(entries[1].file)
  const prior = readArtifact(second)
  writeFileSync(second, encodeArtifact(prior.metadata, Buffer.from([0])))
  const compile = WebAssembly.compile
  let active = 0, peak = 0
  try {
    WebAssembly.compile = async bytes => {
      peak = Math.max(peak, ++active)
      try { return await compile(bytes) }
      finally { active-- }
    }
    const names = []
    for await (const {result} of compileTests(entries, false, 2, {compiler})) {
      assert.ok(result.module instanceof WebAssembly.Module)
      names.push(result.tests[0][0])
    }
    assert.equal(peak, 2)
    assert.deepEqual(names, ['case 0', 'case 2', 'case 3', 'case 4', 'case 5'])
    assert.deepEqual(readArtifact(second).bytes, prior.bytes)
    // Reusing a path after eviction must still rebuild its cache entry.
    rmSync(second)
    for await (const {result} of compileTests([entries[1]], false, 2, {compiler})) {
      assert.equal(result.tests[0][0], 'case 2')
    }
    assert.deepEqual(readArtifact(second)?.bytes, prior.bytes)
  } finally {
    WebAssembly.compile = compile
  }
}

async function checkCachedSession(compiler, entry) {
  const selected = join(cwd, '.session-compiler.wasm')
  // Copy the bytes so a compiler symlink cannot redirect the replacement checks to its target.
  const original = readFileSync(compiler)
  writeFileSync(selected, original, {flag: 'wx'})
  const options = {compiler: selected, lastSuite: {}, lastCompiler: {}}
  async function load(list = false) {
    const [{result}] = await Array.fromAsync(compileTests([entry], list, 1, options))
    return result
  }
  const {module: first} = await load()
  assert.ok(first instanceof WebAssembly.Module)
  const saved = options.lastCompiler.input
  assert.ok((await load(true)).module === null, 'a listing must skip the module')
  if (statSync(selected).size <= 8 * 1024 ** 2) {
    assert.ok(saved && options.lastCompiler.input === saved, 'the session must reuse the verified compiler')
  }
  assert.ok((await load()).module === first, 'a repeated session must reuse its module')
  // Tampering with the payload leaves the old digest and file size intact.
  const path = testCachePath(entry.file)
  const {bytes, metadata} = readArtifact(path)
  const damaged = readFileSync(path)
  damaged[damaged.length - 1] ^= 1
  writeFileSync(path, damaged)
  const rebuilt = await load()
  assert.ok(rebuilt.module instanceof WebAssembly.Module)
  assert.ok(rebuilt.module !== first, 'a damaged record must force a rebuild')
  assert.deepEqual(readArtifact(path).bytes, bytes)
  rebuilt.tests[0][0] = 'changed by the caller'
  const next = await load()
  assert.ok(next.module === rebuilt.module, 'the first repeat must reuse the newly published module')
  assert.deepEqual(next.tests, metadata.tests)
  // A same-size compiler replacement still invalidates this session's verified digest.
  assert.ok(lstatSync(selected).isFile())
  const invalid = Buffer.from(original)
  invalid[0] ^= 1
  writeFileSync(selected, invalid)
  utimesSync(selected, 1, 1)
  assert.ok((await load()).error)
  // An oversized compiler must displace the previous selection without staying in the session.
  truncateSync(selected, 8 * 1024 ** 2 + 1)
  assert.ok((await load()).error)
  assert.equal(options.lastCompiler.input, undefined)
  writeFileSync(selected, original)
  utimesSync(selected, 1, 1)
  assert.ok((await load()).module === next.module)
  assert.deepEqual(readFileSync(compiler), original)
  // Cache hits skip the worker.
  // An older worker can decline a listing miss and let the standalone compiler answer it.
  const requests = []
  options.compileSuite = async (_, {list}) => { requests.push(list) }
  assert.equal((await load(true)).module, null)
  assert.deepEqual(requests, [])
  rmSync(path)
  for (let i = 0; i < 2; i++) {
    const listing = await load(true)
    assert.equal(listing.module, null)
    assert.deepEqual(listing.tests, metadata.tests)
    assert.deepEqual(requests, [true])
  }
  assert.equal(readArtifact(path).bytes.length, 0)
  // A successful worker reply cannot replace the listing after a same-size compiler change.
  options.compileSuite = async () => {
    writeFileSync(selected, invalid)
    utimesSync(selected, 1, 1)
    return bytes
  }
  assert.deepEqual((await load()).tests, metadata.tests)
  assert.equal(readArtifact(path).bytes.length, 0)
  writeFileSync(selected, original)
  delete options.compileSuite
  assert.ok((await load()).module instanceof WebAssembly.Module)
  assert.deepEqual(readArtifact(path).bytes, bytes)
}

function checkInput() {
  const source = `(test "skip" false)
(test "probe" [seed] (= seed -2))`
  const result = runInput(0, source, '--filter', 'probe', '--seed', '-2', '--cases', '1', '-')
  assert.match(result.stdout, /ok <stdin> · probe \(1 case\)\n1 passed, 0 failed/)
  assert.equal(runInput(0, source, '--list', '-').stdout, '<stdin>:1:14 skip\n<stdin>:2:22 probe\n')
  assert.match(runInput(1, source, '--filter', 'probe', '-').stderr, /<stdin>:2:22: FAIL probe .*replay with --seed 0 --cases 1/s)
  assert.match(runInput(1, Buffer.from([255]), '-').stderr, /<stdin>: invalid UTF-8/)
  for (const args of [['-', '-'], ['-', '.'], ['--stdin-file'], ['--stdin-file', 'a.txt'],
    ['--stdin-file', 'a.md', 'b.md'], ['--stdin-file', 'a.md', '--stdin-file', 'b.dx'],
    ['--stdin-file', 'a.dx', '-'], ['a.dx', '--stdin-file', 'b.dx']]) {
    assert.match(runInput(2, source, ...args).stderr, /Usage: dx test/)
  }
  // Only an explicit workspace can expose loose dependencies to an anonymous suite.
  mkdirSync(join(cwd, '.input'))
  write('.input/value.dx', '(fn two [] i32/T 2)')
  const loose = '(import value) (test "two" (= (value/two) 2))'
  assert.match(runInput(1, loose, '-').stderr, /value\.dx/)
  assert.match(runInput(0, loose, '--workspace', '.input', '-').stdout, /1 passed/)

  // A virtual entry keeps the same library and workspace boundaries as a saved test.
  mkdirSync(join(cwd, '.input/app'))
  mkdirSync(join(cwd, '.input/provider'))
  write('.input/provider/dx.lib', '(library "numbers" (expose math))')
  write('.input/provider/math.dx', '(fn two [] i32/T 2)')
  write('.input/app/dx.lib', '(library "app" (depend n (path "../provider")))')
  write('.input/app/local.dx', '(fn three [] i32/T 3)')
  const path = '.input/app/probe.test.dx'
  const args = ['--workspace', '.input', '--stdin-file', path]
  const probe = '(import local)\n(import n/math)\n(test "sum" (= (+ (math/two) (local/three)) 5))'
  assert.match(runInput(1, probe, '--stdin-file', path).stderr, /outside the granted directory/)
  assert.match(runInput(1, probe, '--workspace', '.input/provider', '--stdin-file', path).stderr, /inside the granted workspace/)
  assert.match(runInput(0, probe, ...args).stdout, /ok \.input\/app\/probe\.test\.dx · sum/)
  assert.equal(statSync(join(cwd, path), {throwIfNoEntry: false}), undefined)
  assert.equal(statSync(cache(path), {throwIfNoEntry: false}), undefined)
  const saved = '(test "saved" true)'
  write(path, saved)
  const savedRun = general(0, '--workspace', '.input', path)
  assert.match(savedRun.stdout, /· saved/)
  assert.equal(run(0, '--workspace', '.input', path).stdout, savedRun.stdout)
  utimesSync(cache(path), 100, 100)
  assert.equal(runInput(0, probe, ...args, '--list').stdout, path + ':3:13 sum\n')
  assert.match(runInput(1, probe.replace(' 5)', ' 6)'), ...args).stderr, /:3:13: FAIL sum .*expected: 6\n    actual: 5/s)
  const invalid = runInput(1, probe.replace('math/two', 'math/absent'), ...args)
  assert.ok(invalid.stderr.startsWith(join(cwd, path) + ':3:20: unbound name'), invalid.stderr)
  assert.equal(readFileSync(join(cwd, path), 'utf8'), saved)
  assert.equal(statSync(cache(path)).mtimeMs, 100000)
}
// Reuse the saved library from checkInput with a separate cache for the session.
async function checkSession() {
  const file = '.input/app/probe.test.dx'
  const helper = '.input/provider/math.dx'
  const flags = ['--workspace', '.input', '--filter', 'focus']
  for (const args of [[], ['-'], ['--list', file], [file, file], ['--stdin-file', file]]) {
    assert.match(run(2, '--stdio', ...args).stderr, /Usage: dx test/)
  }
  const env = {...process.env, DX_CACHE_DIR: join(cwd, '.session')}
  const child = spawn(process.execPath, generalArgs(...flags, '--stdio', file), {cwd, env, timeout: 30000})
  const replies = protocolLines(child.stdout)
  const closed = once(child, 'close')
  let errors = ''
  child.stderr.setEncoding('utf8').on('data', text => { errors += text })
  const next = async () => JSON.parse((await replies.next()).value)
  function edit(from, to) {
    const patch = `(replace (atom ${from}) ${to} :expect 1)`
    const result = spawnSync(launcher, ['select', '--write', patch, helper], {cwd, env, encoding: 'utf8'})
    assert.equal(result.status, 0, result.stderr)
    utimesSync(join(cwd, helper), 1, 1)
  }
  async function check(status, command = 'test') {
    child.stdin.write(command + '\n')
    const actual = await next()
    const {stdout, stderr} = general(status, ...flags, ...(command === 'list' ? ['--list'] : []), file)
    assert.deepEqual(actual, {status, stdout, stderr})
  }
  try {
    const source = '(import n/math) (global (mut n) i32/T 0) (memory heap 1)\n' +
      '(test "focus λ" (let seen (memory/load-i32 heap 0) ' +
      '(do (memory/store-i32 heap 0 1) (global/set n (+ (global/get n) 1)) ' +
      '(and (= seen 0) (= (+ (math/two) (global/get n)) 3)))))\n' +
      '(test "hidden" true)'
    const saved = join(env.DX_CACHE_DIR, 'dx-tests-v4', basename(cache(file)))
    write(file, source)
    await check(0, 'list')
    const listing = readArtifact(saved)
    assert.equal(listing.bytes.length, 0)
    assert.deepEqual(listing, readArtifact(cache(file)))
    assert.deepEqual(listing.metadata.tests.map(([name]) => name), ['focus λ', 'hidden'])
    // The same path and timestamp must not hide a renamed test or a repaired body.
    for (const [code, status] of [[source.replace('focus', 'other'), 1], [source.replace('true', 'oops'), 1], [source, 0]]) {
      write(file, code)
      utimesSync(join(cwd, file), 1, 1)
      await check(status, 'list')
    }
    await check(0)
    const module = readArtifact(saved)
    assert.ok(module.bytes.length > 0)
    assert.deepEqual(module, readArtifact(cache(file)))
    await check(0)
    await check(0, 'list')
    assert.deepEqual(readArtifact(saved), module)
    // Validate an insertion outside the filter and restore the original module on removal.
    write(file, source + '\n(test "extra" missing)')
    await check(1)
    write(file, source + '\n(test "extra" false)')
    await check(0)
    const added = readArtifact(saved)
    assert.deepEqual(added.metadata.tests.map(([name]) => name), ['focus λ', 'hidden', 'extra'])
    assert.deepEqual(added, readArtifact(cache(file)))
    write(file, source)
    await check(0)
    assert.deepEqual(readArtifact(saved), module)
    edit(2, 3)
    await check(1)
    edit(3, 2)
    write(file, source.replace('true', 'missing'))
    await check(1, 'list')
    await check(1)
    write(file, source.replace('true', '(let unused (+ 1 true) true)'))
    await check(1)
    write(file, source.replace('true', '(= (compile (i32/div 1 0)) 0)'))
    await check(1)
    await check(0, 'list')
    // Changing a dependency must update a staged value even with a backdated edit.
    write(file, source.replace('(math/two)', '(i32/reinterpret-f32 (compile (f32/from-bits (math/two))))'))
    await check(0)
    const complete = readArtifact(saved)
    assert.deepEqual(complete.metadata.tests.map(([name]) => name), ['focus λ', 'hidden'])
    assert.deepEqual(complete, readArtifact(cache(file)))
    edit(2, 3)
    await check(1)
    edit(3, 2)
    await check(0)
    assert.deepEqual(readArtifact(saved), complete)
    write(file, source)
    await check(0)
    child.stdin.write('other\r\n')
    assert.deepEqual(await next(), {status: 2, stdout: '', stderr: 'expected test or list\n'})
    // A hidden guest must not take the pure selection out of the resident runner.
    const hidden = '(import std/cli)\n(test "focus" true)\n(test "other" (do (cli/exit 7) false))'
    write(file, hidden)
    const clean = {status: 0, stdout: 'ok ' + file + ' · focus\n1 passed, 0 failed, 0 file errors\n', stderr: ''}
    child.stdin.write('test\n')
    assert.deepEqual(await next(), clean)
    const full = readArtifact(saved)
    assert.deepEqual(full.metadata.tests.map(([name]) => name), ['focus', 'other'])
    assert.ok(WebAssembly.Module.imports(new WebAssembly.Module(full.bytes)).some(item => item.name === 'proc_exit'))
    const subset = saved + '.selected'
    const selected = readArtifact(subset)
    assert.equal(selected.metadata.selection, 'focus')
    assert.deepEqual(selected.metadata.tests.map(([name]) => name), ['focus'])
    assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(selected.bytes)), [])
    utimesSync(subset, 100, 100)
    child.stdin.write('test\n')
    assert.deepEqual(await next(), clean)
    assert.equal(statSync(subset).mtimeMs, 100000)
    assert.deepEqual(readArtifact(saved), full)
    write(file, hidden.replace('false', '42'))
    await check(1)
    // A filtered WASI guest sees EOF even while the next request is pending.
    write(file, '(import std/cli) (import std/text)\n' +
      '(test "focus" (do (cli/println "test") (cli/eprintln "guest") ' +
      '(match (cli/read-stdin-text) ((Ok text) (text/= text "")) (_ false))))\n(test "other" true)')
    child.stdin.write('test\nlist\n')
    const guest = await next()
    assert.equal(guest.status, 0)
    assert.equal(guest.stdout, 'test\nok ' + file + ' · focus\n1 passed, 0 failed, 0 file errors\n')
    assert.match(guest.stderr, /(^|\n)guest\n/)
    assert.deepEqual(await next(), {status: 0, stdout: file + ':2:15 focus\n', stderr: ''})
    // Restoring the same filename after a guest must select the current module again.
    write(file, hidden)
    utimesSync(join(cwd, file), 1, 1)
    child.stdin.write('test\n')
    assert.deepEqual(await next(), clean)
  } finally {
    child.stdin.end()
    assert.deepEqual(await closed, [0, null], errors)
  }
  assert.equal(errors, '')
  assert.equal((await replies.next()).done, true)
  // A filter occupies one compiler request even with quotes, spaces and line breaks.
  const label = 'two "λ" \\ \nlist'
  // Both tables must complete the nested build-time requests before running the selected test.
  write(file, '(import std/cli)\n(test ' + JSON.stringify(label) + ' (= (compile (+ (compile 40) 2)) 42))\n' +
    '(test "other" (do (cli/exit 7) false))')
  const escaped = runInput(0, 'test\n', '--workspace', '.input', '--stdio', '--filter', label, file)
  assert.equal(escaped.stderr, '')
  assert.deepEqual(JSON.parse(escaped.stdout), {
    status: 0, stdout: 'ok ' + file + ' · ' + label + '\n1 passed, 0 failed, 0 file errors\n', stderr: ''
  })
}
// Exercise the general runner's module cache independently of installed native helpers.
function generalArgs(...args) {
  const runner = fileURLToPath(new URL('../tools/test.mjs', import.meta.url))
  const selection = process.env.DX_COMPILER ? ['--compiler', resolve(process.env.DX_COMPILER)] : []
  return [runner, ...selection, ...args]
}
function general(status, ...args) {
  const result = spawnSync(process.execPath, generalArgs(...args), {cwd, encoding: 'utf8'})
  assert.equal(result.status, status, result.stdout + result.stderr)
  return result
}
function checkHostFilter() {
  const file = '.input/mixed.test.dx'
  const pulse = '(import/fn pulse "demo" "pulse" [i32/T] i32/T)'
  const mixed = pulse + '\n(test "one pure" (= 5 (+ 2 3)))\n(test "one attached" (= (pulse 2) 3))'
  const missing = /Missing test host function "demo" "pulse"/
  // Exercise the general runner's broad and selected cache records even with a native host installed.
  const filter = (status, name) => general(status, '--jobs', '1', '--filter', name, file)
  write(file, mixed)
  const cold = filter(0, 'pure')
  assert.equal(run(0, '--jobs', '1', '--filter', 'pure', file).stdout, cold.stdout)
  assert.match(cold.stdout, /one pure\n1 passed, 0 failed/)
  const full = cache(file)
  const subset = full + '.selected'
  const broad = readArtifact(full)
  assert.deepEqual(broad.metadata.tests.map(([, slot, , , start, end]) => [slot, mixed.slice(start, end)]),
    [[0, '(= 5 (+ 2 3))'], [1, '(= (pulse 2) 3)']])
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(broad.bytes)),
    [{module: 'demo', name: 'pulse', kind: 'function'}])
  const pure = readArtifact(subset)
  assert.deepEqual(pure.metadata.tests.map(([name]) => name), ['one pure'])
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(pure.bytes)), [])
  utimesSync(subset, 100, 100)
  assert.equal(filter(0, 'pure').stdout, cold.stdout)
  assert.equal(statSync(subset).mtimeMs, 100000)
  assert.match(filter(1, 'attached').stderr, missing)
  assert.equal(filter(0, 'pure').stdout, cold.stdout)
  assert.match(run(1, file).stderr, missing)
  assert.match(run(0, '--list', file).stdout, /one pure\n.*one attached\n/)
  assert.match(filter(1, 'absent').stderr, /No tests match/)
  assert.deepEqual(readArtifact(full), broad)

  // Repeated filters over unsaved input must not change either saved record.
  const saved = readFileSync(subset)
  for (const input of [['-'], ['--stdin-file', file]]) {
    assert.match(runInput(0, mixed, '--filter', 'pure', ...input).stdout, /one pure\n1 passed/)
    assert.match(runInput(1, mixed, '--filter', 'attached', ...input).stderr, missing)
    assert.match(runInput(1, mixed.replace('(pulse 2)', '(pulse true)'), '--filter', 'pure', ...input).stderr,
      /expects i32\/T, got bool\/T/)
  }
  assert.deepEqual(readFileSync(subset), saved)
  assert.deepEqual(readArtifact(full), broad)
  write(file, mixed.replace('(+ 2 3)', '(+ 2 4)'))
  assert.match(filter(1, 'pure').stderr, /expected: 6\n    actual: 5/)
  write(file, mixed.replace('(pulse 2)', '(pulse true)'))
  assert.match(filter(1, 'pure').stderr, /expects i32\/T, got bool\/T/)

  // A throwing JavaScript substitute for a SIMD result could be caught inside the guest.
  write(file, '(import/fn lanes "demo" "lanes" [] v128/T)\n' +
    '(test "vector" (try (do (lanes) true) (catch/all true)))\n(test "other" true)')
  assert.match(filter(1, 'vector').stderr, /Missing test host function "demo" "lanes"/)
  assert.match(filter(0, 'other').stdout, /1 passed/)
  write(file, pulse + '\n(fn boot [] unit/T (do (pulse 7) ())) (start boot)\n' +
    '(test "pure" true) (test "other" true)')
  assert.match(filter(1, 'pure').stderr, missing)
  write(file, '(import/global seed "theme" "seed" i32/T) (test "reads" (= (global/get seed) 42))')
  assert.match(run(1, file).stderr, /Missing test host global "theme" "seed"/)

  write(file, mixed.replace('"demo" "pulse"', '"wasi_snapshot_preview1" "missing"'))
  assert.match(filter(0, 'pure').stdout, /1 passed/)
  assert.match(filter(1, 'attached').stderr, /Missing test host function "wasi_snapshot_preview1" "missing"/)
  const checks = Array.from({length: 32}, (_, i) => '(test "safe ' + i + '" (= (array/length (cli/args)) 0))')
  write(file, '(import std/cli)\n' + mixed + '\n' + checks.join('\n'))
  assert.match(filter(0, 'safe').stdout, /32 passed/)
  assert.match(filter(0, 'safe 31').stdout, /safe 31\n1 passed/)
  assert.match(filter(1, 'attached').stderr, missing)
  const report = run(0, '--jobs', '3', '--filter', 'safe', file, 'ordinary_test.dx')
  assert.match(report.stdout, /32 passed, 0 failed/)
}
// The same external entry and compiler can be used with different standard libraries.
function checkStandardRoots(compiler) {
  const home = mkdtempSync(join(cwd, 'libraries '))
  const env = {...process.env, DX_COMPILER: compiler, DX_CACHE_DIR: join(home, 'cache')}
  const entry = join(home, 'shared.test.dx')
  writeFileSync(entry, '(import std/sample) (test "standard root" (sample/ok))', {flag: 'wx'})
  const install = (name, value) => {
    const root = join(home, name)
    mkdirSync(join(root, 'std'), {recursive: true})
    cpSync(new URL('../tools', import.meta.url), join(root, 'tools'), {recursive: true})
    cpSync(launcher, join(root, 'dx'))
    writeFileSync(join(root, 'std/sample.dx'), `(fn ok [] bool/T ${value})`, {flag: 'wx'})
    return () => spawnSync(join(root, 'dx'), ['test', entry], {cwd, env, encoding: 'utf8'})
  }
  const first = install('one', true)
  const second = install('two', false)
  const warm = first()
  assert.equal(warm.status, 0, warm.stdout + warm.stderr)
  assert.match(warm.stdout, /1 passed, 0 failed/)
  const other = second()
  assert.equal(other.status, 1, other.stdout + other.stderr)
  assert.match(other.stderr, /FAIL standard root/)
  assert.equal(first().stdout, warm.stdout)
}

// Compare every frame against a separate compiler invocation, including diagnostic and listing bytes.
function compareBatch(compiler, module, files, blocks, queries = ['tests', 'test-list']) {
  const [first, middle, last] = files
  const names = ['--', '--batch', middle, last]
  const entry = join(cwd, first)
  for (const query of queries) {
    // Keep a fresh WASI instance for each expected frame and run the batch under Wasmtime.
    const compile = i => fixtureCommand(module, cwd, join(cwd, files[i]), query, [], {block: blocks?.[i]})
    let diagnostic
    assert.throws(() => compile(1), error => {
      diagnostic = Buffer.from(error.message)
      return error.message.includes(middle)
    })
    const a = compile(0), b = compile(2)
    assert.deepEqual(compileStandalone(compiler, entry, query,
      {names, block: blocks && {source: JSON.stringify(blocks)}}), Buffer.concat([
      Buffer.from(a.length + '\n'), a,
      Buffer.from(-diagnostic.length + '\n'), diagnostic,
      Buffer.from(b.length + '\n'), b,
    ]))
  }
}
async function moduleBatch(compiler, module) {
  const files = ['first.dx', 'broken λ.dx', 'third model.dx']
  const paths = files.map(file => join(cwd, file))
  const value = n => `(fn value [] i32/T ${n}) (fn main [] unit/T (if (= (value) 0) () (trap)))`
  for (const [i, file] of paths.entries()) writeFileSync(file, value(i === 1 ? 'false' : i), {flag: 'wx'})
  compareBatch(compiler, module, files, undefined, ['module-inputs', 'module', 'build'])
  // A failed request must leave the next sibling available.
  const sequence = [files[0], '../outside.dx', 'absent.dx', files[1], files[2]]
  const stream = compileStandalone(compiler, paths[0], 'module-inputs', {
    names: ['--', '--stream'],
    source: sequence.map(file => 'entry ' + file + '\n').join(''),
  }).toString()
  const replies = stream.split('\n')
  assert.equal(replies.pop(), '')
  assert.equal(replies.length, sequence.length)
  assert.equal(replies[0] + '\n', compileStandalone(compiler, paths[0], 'module-inputs').toString())
  assert.match(JSON.parse(replies[1]).diagnostic, /sibling/)
  assert.equal(JSON.parse(replies[2]).diagnostic, 'absent.dx: not found')
  assert.match(JSON.parse(replies[3]).diagnostic, /broken λ.dx/)
  assert.equal(replies[4] + '\n', compileStandalone(compiler, paths[2], 'module-inputs').toString())
  const read = () => withToolModules(compiler, workerHeap, async load => {
    const values = []
    for (const path of paths) values.push(new WebAssembly.Instance(await load(path)).exports.value())
    return values
  })
  await assert.rejects(read, /broken λ.dx/)
  // A compile request must stay inside its diagnostic frame and leave both neighboring binaries intact.
  write(files[1], value('(compile (+ 1 2))'))
  compareBatch(compiler, module, files, undefined, ['module', 'build'])
  write(files[1], value(1))
  assert.deepEqual(await read(), [0, 1, 2])
  assert.deepEqual(await read(), [0, 1, 2])
  write(files[2], value(3))
  assert.deepEqual(await read(), [0, 1, 3])
  const helper = join(cwd, 'tool-input.dx')
  writeFileSync(helper, value(4), {flag: 'wx'})
  write(files[2], '(import tool-input) (fn value [] i32/T (tool-input/value))')
  await withToolModules(compiler, workerHeap, async load => {
    const current = async () => new WebAssembly.Instance(await load(paths[2])).exports.value()
    assert.equal(await current(), 4)
    writeFileSync(helper, value(5))
    assert.equal(await current(), 5)
  })
}
function changingImport(compiler, module) {
  const file = 'changing.test.dx', dependency = 'changing.dx'
  writeFileSync(join(cwd, file), '(import changing) (test "value" (= (changing/value) 1))', {flag: 'wx'})
  const revisions = ['1', '2', 'x', '3'].map(value => `(fn value [] i32/T ${value})`)
  const expected = revisions.map((source, i) => {
    writeFileSync(join(cwd, dependency), source, {flag: i ? 'w' : 'wx'})
    let bytes
    if (i === 2) {
      assert.throws(() => compileStandalone(compiler, join(cwd, file), 'tests'), error => {
        bytes = Buffer.from(error.message)
        return error.message.includes(dependency)
      })
    } else {
      bytes = compileStandalone(compiler, join(cwd, file), 'tests')
      const [section] = WebAssembly.Module.customSections(new WebAssembly.Module(bytes), 'dx.inputs')
      const inputs = new Map(JSON.parse(Buffer.from(section).toString()))
      assert.equal(inputs.get(dependency), createHash('sha256').update(source).digest('hex'))
    }
    return Buffer.concat([Buffer.from((i === 2 ? -bytes.length : bytes.length) + '\n'), bytes])
  })
  // Change the import synchronously after each complete frame, before the next suite can open it.
  write(dependency, revisions[0])
  const names = ['--', '--batch', ...revisions.slice(1).map(() => file)]
  let index = 0, end = expected[0].length
  function written(size) {
    if (index + 1 < expected.length && size === end) {
      index++
      write(dependency, revisions[index])
      end += expected[index].length
    }
  }
  const output = fixtureCommand(module, cwd, join(cwd, file), 'tests', names, {written})
  assert.deepEqual(output, Buffer.concat(expected))
}
function checkSuites() {
  mkdirSync(join(cwd, 'nested'))
  // Include a nested hidden suite even when the input tests run in another workspace.
  for (const dir of ['.input/app', '.local', 'node_modules', '_build']) {
    mkdirSync(join(cwd, dir), {recursive: true})
    write(dir + '/skip.test.dx', '(')
  }
  write('ordinary_test.dx', '(test "explicit only" true)')
  assert.match(run(1).stderr, /No tests found/)
  assert.match(run(0, 'ordinary_test.dx').stdout, /1 passed/)
  const missing = join(cwd, 'missing directory')
  assert.throws(() => sourceLayout(join(missing, 'nested', 'suite.test.dx')),
    {code: 'ENOENT', path: missing, syscall: 'lstat'})
  checkHostFilter()
  write('helper.dx', '(fn ok [] bool/T true) (test "dependency" false)')
  write('a.test.dx', `(import helper)
(module/exports explicit)
(global (mut n) i32/T 0)
(fn/private fresh [] bool/T (= (global/get n) 0))
(test "change state" (do (global/set n 1) (! (fresh))))
(test "fresh state" (and (fresh) (helper/ok)))`)
  write('nested/b.test.dx', '(test "broken 🙂"\r\n  (= 1 2) ; ignored )\r\n)\r\n(test "trap" (trap))\r\n(test "after" true)')
  const list = general(0, '--list', '.', 'a.test.dx')
  assert.equal(run(0, '--list', '.', 'a.test.dx').stdout, list.stdout)
  assert.equal(list.stdout.split('\n').filter(Boolean).length, 5)
  assert.match(list.stdout, /nested\/b\.test\.dx:2:3 broken 🙂/)
  assert.doesNotMatch(list.stdout, /dependency/)
  // A listing can answer a second list request but cannot execute any checks.
  const record = cache('a.test.dx')
  assert.equal(readArtifact(record).bytes.length, 0)
  utimesSync(record, 100, 100)
  assert.equal(run(0, '--jobs', '1', '--list', '.', 'a.test.dx').stdout, list.stdout)
  assert.equal(statSync(record).mtimeMs, 100000)
  const pass = run(0, '--filter', 'state')
  assert.equal(general(0, '--filter', 'state').stdout, pass.stdout)
  assert(WebAssembly.validate(readArtifact(record).bytes))
  assert.match(pass.stdout, /2 passed, 0 failed/)
  assert.doesNotMatch(pass.stdout, /after/)
  const failures = run(1)
  assert.match(failures.stderr, /nested\/b\.test\.dx:2:3: FAIL broken 🙂 \(returned false\)\n  \(= 1 2\)\n/)
  assert.match(failures.stderr, /FAIL trap .*unreachable/)
  assert.match(failures.stdout, /ok nested\/b\.test\.dx · after/)
  assert.match(failures.stdout, /3 passed, 2 failed/)
  assert.match(run(1, '--filter', 'absent').stderr, /No tests match/)
  const warmFailure = run(1, '--filter', 'broken')
  assert.match(warmFailure.stderr, /nested\/b\.test\.dx:2:3: FAIL broken 🙂 \(returned false\)\n  \(= 1 2\)\n/)
  const nested = join(cwd, 'nested/b.test.dx')
  const original = readFileSync(nested)
  const malformed = Buffer.from(original)
  const emoji = malformed.indexOf('🙂')
  assert.ok(emoji >= 0)
  malformed[emoji] = 0xff
  writeFileSync(nested, malformed)
  utimesSync(nested, 1, 1)
  try {
    assert.equal(run(1, '--list', '--filter', 'absent', 'nested').stderr, 'nested/b.test.dx: invalid UTF-8\n')
  } finally {
    writeFileSync(nested, original)
  }
  assert.equal(run(1, '--filter', 'broken').stderr, warmFailure.stderr)
  assert.match(run(1, 'helper.dx').stderr, /FAIL dependency/)
  // A warm run must re-execute the tests and track dependency bytes.
  utimesSync(record, 100, 100)
  assert.equal(run(0, 'a.test.dx').stdout, pass.stdout)
  assert.equal(statSync(record).mtimeMs, 100000)
  // An invalid Wasm payload exposes an unnecessary decode even when no test runs.
  const {metadata, bytes} = readArtifact(record)
  const invalid = Buffer.of(0)
  writeFileSync(record, encodeArtifact(metadata, invalid))
  assert.match(run(0, '--filter', 'after').stdout, /1 passed/)
  assert.match(general(0, '--filter', 'after').stdout, /1 passed/)
  assert.deepEqual(readArtifact(record).bytes, invalid)
  assert.equal(run(0, '--filter', 'state').stdout, pass.stdout)
  assert.equal(general(0, '--filter', 'state').stdout, pass.stdout)
  assert.deepEqual(readArtifact(record).bytes, bytes)
  // A list hit must also verify the payload even though it skips Wasm compilation.
  const corrupted = readFileSync(record)
  corrupted[corrupted.length - 1] ^= 1
  writeFileSync(record, corrupted)
  assert.equal(readArtifact(record), undefined)
  assert.match(general(0, '--list', 'a.test.dx').stdout, /fresh state/)
  assert.equal(readArtifact(record).bytes.length, 0)
  assert.equal(run(0, '--jobs', '1', 'a.test.dx').stdout, pass.stdout)
  const stamp = statSync(join(cwd, 'helper.dx')).mtime
  write('helper.dx', '(fn ok [] bool/T false) (test "dependency" true)')
  utimesSync(join(cwd, 'helper.dx'), stamp, stamp)
  assert.match(run(1, 'a.test.dx').stderr, /FAIL fresh state/)
  assert.match(run(1, 'a.test.dx').stderr, /FAIL fresh state/)
  // A renamed test in an otherwise valid header must invalidate the record.
  const stale = readFileSync(record)
  const at = stale.indexOf('fresh state')
  assert(at >= 0)
  stale.write('stale state', at)
  writeFileSync(record, stale)
  assert.equal(readArtifact(record), undefined)
  assert.match(run(1, 'a.test.dx').stderr, /FAIL fresh state/)
  // Even a filtered-out suite must reject an identical import moved outside its directory.
  const helper = join(cwd, 'helper.dx')
  const outside = mkdtempSync(join(tmpdir(), 'dx import '))
  try {
    // A different path with the same digest must pass its own grant check in this batch.
    writeFileSync(join(cwd, 'copy.dx'), readFileSync(helper), {flag: 'wx'})
    writeFileSync(join(cwd, 'copy.test.dx'), '(import copy) (test "copy" true)', {flag: 'wx'})
    run(0, 'copy.test.dx')
    const target = join(outside, 'helper.dx')
    writeFileSync(target, readFileSync(helper), {flag: 'wx'})
    utimesSync(target, stamp, stamp)
    rmSync(helper)
    symlinkSync(target, helper)
    const moved = run(1, '--jobs', '2', '--filter', 'after', 'copy.test.dx', '.')
    assert.match(moved.stderr, /helper\.dx: cannot read file/)
  } finally {
    rmSync(cache('copy.test.dx'), {force: true})
    rmSync(join(cwd, 'copy.test.dx'), {force: true})
    rmSync(join(cwd, 'copy.dx'), {force: true})
    rmSync(outside, {recursive: true, force: true})
  }
  rmSync(helper)
  assert.match(run(1, 'a.test.dx').stderr, /helper.dx/)
  assert.match(run(1, '--filter', 'after').stderr, /helper.dx/)
  write('a.test.dx', `(import std/text)
(import std/u16-array :as units)
(global (mut n) i32/T 0)
(fn/private step [(before i32/T)] i32/T
  (if (= (global/get n) before)
    (do (global/set n (+ before 1)) (global/get n))
    (trap)))
(test "order" (= (step 0) (step 1)))
(test "text" (text/= "λ🙂" "a\\nb"))
(fn/private prefix [] text/T "${'a'.repeat(4096)}🙂${'b'.repeat(79)}")
(fn/private longer [] text/T "${'a'.repeat(4096)}🙂${'b'.repeat(79)}c${'d'.repeat(78)}🙂e")
(test "long text" (text/= (prefix) (longer)))
(test "emoji" (text/= "a🙂" "a🙃"))
(fn/private damaged [(last i32/T)] text/T
  (ref/cast text/T (units/literal 55296 last)))
(test "lone high" (text/= (damaged 97) (damaged 98)))
(test "only expected pairs" (text/= (damaged 97) (damaged 56320)))
(test "only actual pairs" (text/= (damaged 56320) (damaged 98)))
(fn/private edges [(middle text/T)] text/T
  (let low (ref/cast text/T (units/literal 56320))
    (text/join (array/literal _ "p" low "${'b'.repeat(79)}" middle "${'d'.repeat(79)}" low "q") "")))
(test "lone low at excerpt edges" (text/= (edges "x") (edges "y")))
(test "wide" (i64/= (i64/literal "9007199254740993") (i64/literal "-1")))
(test "single" (f32/= (f32/literal "0.5") (f32/literal "1.5")))
(test "double" (f64/= (f64/literal 2.5) (f64/literal 3.5)))
(test "setup" (let/* [(x 30) (y (+ x 1))] (do (global/set n y) (= (global/get n) 32))))
(test "nested conjunction"
  (let/* [
    (x (step 0))
    (y (step 1))]
    (do ()
      (and (= x 1) (and (= y 2) (= (step 2) (step 3))) (trap)))))
(test "later false" (and (= (step 0) 1) false))
(test "hidden comparisons" (and (or (= 4 5) true) (! (text/= "a" "b")) false))
(test "trap after success" (and (= (step 0) 1) (= (step 2) 3)))
(test "ordinary" false)
(test "trap operand" (= (step 1) 2))
(test "pass" (text/= "🙂" "🙂"))`)
  const comparisons = run(1, 'a.test.dx')
  assert.match(comparisons.stdout, /1 passed, 18 failed/)
  assert.match(comparisons.stderr, /FAIL order .*\n  \(= \(step 0\) \(step 1\)\)\n  expected: 2\n    actual: 1\n/)
  assert.match(comparisons.stderr, /expected: "a\\nb"\n    actual: "λ🙂"/)
  assert.match(comparisons.stderr, /expected: -1\n    actual: 9007199254740993/)
  assert.match(comparisons.stderr, /expected: 1\.5\n    actual: 0\.5/)
  assert.match(comparisons.stderr, /expected: 3\.5\n    actual: 2\.5/)
  assert.match(comparisons.stderr, /FAIL trap operand .*unreachable/)
  assert.match(comparisons.stderr, /expected: 32\n    actual: 31/)
  assert.match(comparisons.stderr, /FAIL nested conjunction \(returned false\)[^:]+expected: 4\n    actual: 3\n/)
  assert.match(comparisons.stderr, /FAIL later false \(returned false\)/)
  assert.match(comparisons.stderr, /FAIL hidden comparisons \(returned false\)/)
  assert.match(comparisons.stderr, /FAIL trap after success .*unreachable/)
  assert.match(comparisons.stderr, /expected: …"🙂b{79}cd{78}🙂"…\n    actual: …"🙂b{79}"\n  first difference at UTF-16 offset 4177/)
  assert.match(comparisons.stderr, /expected: "a🙃"\n    actual: "a🙂"\n  first difference at UTF-16 offset 1/)
  assert.match(comparisons.stderr, /expected: "\\ud800b"\n    actual: "\\ud800a"\n  first difference at UTF-16 offset 1/)
  assert.match(comparisons.stderr, /expected: "𐀀"\n    actual: "\\ud800a"\n  first difference at UTF-16 offset 0/)
  assert.match(comparisons.stderr, /expected: "\\ud800b"\n    actual: "𐀀"\n  first difference at UTF-16 offset 0/)
  assert.match(comparisons.stderr, /expected: …"\\udc00b{79}yd{79}"…\n    actual: …"\\udc00b{79}xd{79}"…\n  first difference at UTF-16 offset 81/)
  assert.equal(comparisons.stderr.match(/expected:/g).length, 13)
  assert.equal(run(1, 'a.test.dx').stderr, comparisons.stderr)
  {
    const key = 'left"\\\n🙂' + 'k'.repeat(180)
    write('diagnostics.dx', `(import std/validation :as check)
(import std/text :as t)
(global (mut seen) i32/T 0)
(fn/private once [] (array/T i32/T)
  (if (= (global/get seen) 0)
    (do (global/set seen 1) (array/literal _ 0 2 3 4))
    (trap)))
(fn/private diagnostics [] text/T "local")
(test "nested" [seed]
  (let/* [
    (bit (check/between 0 1 "bit"))
    (row (check/field ${JSON.stringify(key)} (lambda [(n i32/T)] n) bit))
    (rows (check/collect-each row))]
    (do ()
      (t/= (check/diagnostics rows (once) :limit 2) ""))))
(test "control" (t/= (diagnostics) ""))
(test "nonempty" (t/= (check/diagnostics (check/between 0 1 "bit") 2) "other"))
(test "valid" (t/= (check/diagnostics (check/between 0 1 "bit") 1) ""))`)
    const result = run(1, '--seed', '83', 'diagnostics.dx')
    assert.match(result.stdout, /1 passed, 3 failed/)
    assert.match(result.stderr, /replay with --seed 83 --cases 1/)
    assert.equal(result.stderr.match(/first difference/g)?.length, 2)
    const reports = [...result.stderr.matchAll(/^  validation: (.*)$/gm)]
    assert.equal(reports.length, 1, result.stderr)
    assert.deepEqual(JSON.parse(reports[0][1]), {
      issues: [1, 2].map(index => ({path: [index, key], reason: 'bit'})), truncated: true,
    })
  }
  write('helper.dx', `(import std/equal :as e)
(import std/text :as t)
(struct/opaque T [(id i32/T)])
(fn make [(id i32/T)] T (new T id))
(fn/private same [(x T) (y T)] bool/T
  (or (= (get x id) 0) (= (get x id) (get y id))))
(fn/private show [(x T)] text/T
  (match (get x id)
    (0 (trap))
    (1 "hidden")
    (2 "hidden")
    (_ (t/format "ticket " (get x id)))))
(impl e/Eq T (equal same))
(impl t/Display T (display show))`)
  write('a.test.dx', `(import std/equal :as compare)
(import helper :as ticket)
(struct Key [(n i32/T)] :derive [compare/Eq])
(global (mut count) i32/T 0)
(fn/private next [(n i32/T)] ticket/T
  (if (= (global/get count) n)
    (do (global/set count (+ n 1)) (ticket/make (+ n 3)))
    (trap)))
(test "opaque" (compare/same (next 0) (next 1)))
(test "inferred array order"
  (let xs (array/literal _ (next 0) (next 1))
    (compare/same xs (array/literal _ (ticket/make 3) (ticket/make 4)))))
(test "custom pass" (compare/same (ticket/make 0) (ticket/make 7)))
(test "conjoined display"
  (and (compare/same (ticket/make 0) (ticket/make 7))
    (compare/same (ticket/make 5) (ticket/make 6))))
(test "same display" (compare/same (ticket/make 1) (ticket/make 2)))
(test "boolean" (compare/same true false))
(test "array" (compare/same (array/literal _ 4 5) (array/literal _ 4 6)))
(test "no display" (compare/same (new Key 1) (new Key 2)))`)
  const generic = run(1, 'a.test.dx')
  assert.match(generic.stdout, /ok a\.test\.dx · custom pass/, generic.stderr)
  assert.match(generic.stdout, /2 passed, 6 failed/)
  assert.match(generic.stderr, /expected: "ticket 4"\n    actual: "ticket 3"/)
  assert.match(generic.stderr, /expected: "ticket 6"\n    actual: "ticket 5"/)
  assert.match(generic.stderr, /both values display as "hidden"/)
  assert.match(generic.stderr, /expected: false\n    actual: true/)
  assert.match(generic.stderr, /expected: "\[4 6\]"\n    actual: "\[4 5\]"/)
  assert.match(generic.stderr, /FAIL no display \(returned false\)\n  \(compare\/same .*\n$/)
  assert.equal(run(1, 'a.test.dx').stderr, generic.stderr)
  write('a.test.dx', '(test "bad" 123)')
  const bad = run(1, 'a.test.dx', 'nested', '--filter', 'after')
  assert.match(bad.stderr, /a\.test\.dx:1:13: .*expects bool\/T, got i32\/T/)
  assert.match(bad.stdout, /1 passed, 0 failed, 1 file error/)
  // A live exit import needs the WASI memory even when the suite never accesses it directly.
  write('a.test.dx', `(import std/cli)
(test "before" true)
(test "exit" (do (cli/exit 7) true))
(test "after" true)`)
  const exiting = run(1, 'a.test.dx')
  assert.match(exiting.stdout, /ok a\.test\.dx · before\nok a\.test\.dx · after\n2 passed, 1 failed/)
  assert.match(exiting.stderr, /FAIL exit \(exit 7\)/)
  assert.match(run(0, '--filter', 'after', 'a.test.dx').stdout, /1 passed, 0 failed/)
  // Keep imported suites on the host even when a large selection could use several workers.
  const fillers = Array.from({length: 256}, (_, i) => `(test "filler ${i}" true)`)
  write('a.test.dx', `(import std/cli)
(test "args" (= (array/length (cli/args)) 0))
${fillers.join('\n')}
(test "exit" (do (cli/exit 0) true))`)
  const wasi = run(1, '--jobs', '3', 'a.test.dx')
  assert.match(wasi.stdout, /ok a\.test\.dx · args/)
  assert.match(wasi.stdout, /257 passed, 1 failed/)
  assert.match(wasi.stderr, /FAIL exit \(exit 0\)/)

  // Check isolation, replay information and failures across three groups of import-free tests.
  const many = Array.from({length: 390}, (_, i) => `(test "fresh ${i}" (fresh))`)
  many[0] = '(test "fresh 🙂" (fresh))'
  many[130] = '(test "fresh cases" [seed] (fresh))'
  many[150] = '(test "wrap" [seed] (= seed 2147483647))'
  // Compare the runner's own stack limit without assuming a platform-specific recursion depth.
  many[200] = '(test "recursion" [seed] (if (= seed -2147483648) (< (depth 20000) 0) true))'
  many[260] = '(test "trap 🙂" (trap))'
  // Include the empty text and enough distinct strings to exercise delayed UTF-16 packing.
  const labels = Array.from({length: 32}, (_, i) => `"${'λ'.repeat(i)}"`)
  many[300] = `(test "comparison"
  (let values (array/literal text/T ${labels.join(' ')} "a🙂")
    (and (= (array/length values) 33) (text/= (array/get values 32) "a🚀"))))`
  many[389] = '(test "fresh 389" (table/call slots 0 [] bool/T))'
  write('a.test.dx', `(global (mut n) i32/T 0)
(memory heap 1)
(export "dx.test:memory" (memory heap))
(table slots funcref 1)
(elements slots 0 [fresh])
(fn/private initialize [] unit/T (global/set n 41))
(start initialize)
(fn/private depth [(n i32/T)] i32/T
  (if (= n 0) 0 (+ 1 (depth (- n 1)))))
(fn/private fresh [] bool/T
  (let value (memory/load-i32 heap 0)
    (do (memory/store-i32 heap 0 42)
      (global/set n (+ 1 (global/get n)))
      (and (= value 0) (= (global/get n) 42)))))
${many.join('\n')}`)
  // Keep the report for each table with its own file across a host error and worker reuse.
  const neighbors = [
    ['next.dx', '(test "same" [seed] (= seed 0))'],
    ['host.dx', '(import/fn probe "none" "probe" [] bool/T) (test "host" (probe))'],
    ['left.dx', fillers.slice(0, 128).join('\n') + '\n(test "same" (trap))'],
    ['right.dx', fillers.slice(128).join('\n') + '\n(test "same" false)'],
  ]
  for (const [file, body] of neighbors) writeFileSync(join(cwd, file), body, {flag: 'wx'})
  const cases = ['--cases', '3', '--seed', '2147483647', 'a.test.dx', ...neighbors.map(([file]) => file)]
  // Populate the cache whose table and bytes the following assertions inspect.
  const sequential = general(1, '--jobs', '1', ...cases)
  const compact = readArtifact(record)
  assert.deepEqual(compact.metadata.tests.map(([, label]) => label), many.map((_, i) => i))
  const table = WebAssembly.Module.exports(new WebAssembly.Module(compact.bytes)).filter(e => e.kind === 'table')
  assert.deepEqual(table, [{name: 'dx.test:fresh 🙂', kind: 'table'}])
  assert.match(sequential.stdout, /fresh cases \(3 cases\).*fresh 389.*filler 0.*filler 255.*642 passed, 7 failed, 1 file error/s)
  assert.match(sequential.stderr, /FAIL wrap.*case 2 of 3, replay with --seed -2147483648 --cases 1.*FAIL recursion.*case 2 of 3.*FAIL trap 🙂.*FAIL comparison.*UTF-16 offset 1/s)
  assert.match(sequential.stderr, /expected: "a🚀"\n    actual: "a🙂"/)
  assert.match(sequential.stderr, /FAIL comparison.*next\.dx.*FAIL same.*Missing test host.*left\.dx.*FAIL same.*right\.dx.*FAIL same/s)
  utimesSync(record, 100, 100)
  const grouped = general(1, '--jobs', '3', ...cases)
  assert.equal(grouped.stdout, sequential.stdout)
  assert.equal(grouped.stderr, sequential.stderr)
  // Stack limits differ between engines, so compare worker counts within the same host.
  const direct = run(1, '--jobs', '1', ...cases)
  const pooled = run(1, '--jobs', '3', ...cases)
  assert.equal(pooled.stdout, direct.stdout)
  assert.equal(pooled.stderr, direct.stderr)
  assert.equal(direct.stdout, sequential.stdout)
  // Keep the recursion failure at its original table slot in an uneven filtered split.
  const filtered = ['--filter', 're', '--cases', '3', '--seed', '2147483647', 'a.test.dx']
  const serial = run(1, '--jobs', '1', ...filtered)
  const parallel = run(1, '--jobs', '2', ...filtered)
  assert.match(serial.stdout, /386 passed, 1 failed/)
  assert.match(serial.stderr, /FAIL recursion.*case 2 of 3/s)
  assert.equal(parallel.stdout, serial.stdout)
  assert.equal(parallel.stderr, serial.stderr)
  // A filter must keep the declaration's table slot even if every preceding test was skipped.
  const wrapped = run(1, '--filter', 'wrap', '--cases', '1', '--seed', '-2147483648', 'a.test.dx')
  assert.match(wrapped.stderr, /FAIL wrap .*\n  .*\n  expected: 2147483647\n    actual: -2147483648/)
  assert.match(run(0, '--filter', 'fresh 389', 'a.test.dx').stdout, /fresh 389\n1 passed/)
  // A cached suite needs no child processes or permission to create workers.
  if (process.env.DX_COMPILER) {
    const tool = fileURLToPath(new URL('../tools/test.mjs', import.meta.url))
    const restricted = spawnSync(process.execPath, ['--permission', '--allow-fs-read=*', tool,
      '--compiler', resolve(process.env.DX_COMPILER), '--jobs', '3', ...cases], {cwd, encoding: 'utf8'})
    assert.equal(restricted.status, sequential.status, restricted.stderr)
    assert.equal(restricted.stderr, sequential.stderr)
    assert.equal(restricted.stdout, sequential.stdout)
  }
  assert.equal(statSync(record).mtimeMs, 100000)
  write('a.test.dx', `(global (mut seen) i32/T 0)
(test "isolated" [n] (do (global/set seen (+ (global/get seen) 1)) (= (global/get seen) 1)))
(test "outside" [seed]
  (= seed 2147483647))
(test "throws" [seed] (if (= seed 3) (trap) true))
(test "single" true)`)
  const props = run(1, '--cases', '5', '--seed', '2147483647', 'a.test.dx')
  assert.match(props.stdout, /ok a\.test\.dx · isolated \(5 cases\)/)
  assert.match(props.stdout, /ok a\.test\.dx · single\n/)
  assert.match(props.stdout, /3 passed, 1 failed, 0 file errors/)
  assert.match(props.stderr, /a\.test\.dx:4:3: FAIL outside/)
  assert.match(props.stderr, /expected: 2147483647\n    actual: -2147483648/)
  assert.match(props.stderr, /case 2 of 5, replay with --seed -2147483648 --cases 1/)
  const replay = run(1, '--filter', 'outside', '--seed', '-2147483648', '--cases', '1', 'a.test.dx')
  assert.equal(replay.stderr, props.stderr.replace('case 2 of 5', 'case 1 of 1'))
  assert.match(run(0, '--filter', 'outside', '--seed', '2147483647', '--cases', '1', 'a.test.dx').stdout, /outside \(1 case\)/)
  assert.match(run(1, '--filter', 'throws', 'a.test.dx').stderr, /case 4 of 100, replay with --seed 3 --cases 1/)
  assert.equal(run(0, '--list', '--filter', 'outside', 'a.test.dx').stdout, 'a.test.dx:4:3 outside\n')
  for (const args of [['--seed', '2147483648'], ['--seed', '-2147483649'], ['--seed'], ['--cases', '0'], ['--cases', '1.5'], ['--jobs', '0'], ['--jobs', '1.5'], ['--jobs']]) {
    assert.match(run(2, ...args).stderr, /expects an integer/)
  }
  write('a.test.dx', `(import std/gen)
(import std/equal)
(import std/text)
(test "generated" [seed]
  (equal/same (gen/sample (gen/array (gen/below 8) 4) seed) (array/literal i32/T)))`)
  const generated = run(1, 'a.test.dx')
  assert.match(generated.stderr, /actual: "\[4 [0-7] [0-7]\]"/)
  assert.match(generated.stderr, /case 1 of 100, replay with --seed 0 --cases 1/)
  assert.equal(run(1, '--seed', '0', '--cases', '1', 'a.test.dx').stderr,
    generated.stderr.replace('case 1 of 100', 'case 1 of 1'))
  write('a.test.dx', `(import std/array)
(import std/byte-array)
(import std/equal)
(import std/gen)
(import std/iter)
(import std/shrink)
(import std/text)

(fn/private round-trip [(items (array/T i32/T))] (array/T i32/T)
  (array/of-iter (iter/of-byte-array (byte-array/of-array items))))

(fn/private lossless [(items (array/T i32/T))] bool/T
  (equal/same (round-trip items) items))

(test "byte round trip" [seed]
  (let items (get (shrink/sample (gen/array (gen/integer 0 1024) 16) seed
    (shrink/array shrink/integer) lossless) value)
    (equal/same (round-trip items) items)))`)
  const shrunk = run(1, 'a.test.dx')
  assert.ok(shrunk.stderr.includes('expected: "[256]"\n    actual: "[0]"'), shrunk.stderr)
  assert.match(shrunk.stderr, /case 1 of 100, replay with --seed 0 --cases 1/)
  assert.equal(run(1, '--seed', '0', '--cases', '1', 'a.test.dx').stderr,
    shrunk.stderr.replace('case 1 of 100', 'case 1 of 1'))
  write('a.test.dx', `(import std/array)
(import std/equal)
(import std/gen)
(import std/shrink)
(import std/text)

(fn/private empty [] i32/T -1)
(fn/private step [(stored i32/T) (op i32/T)] (shrink/Step i32/T text/T)
  (if (>= op 0) (variant _ Next op)
    (if (< stored 0) (variant _ Invalid)
      (if (= stored (i32/& stored 255)) (variant _ Next stored)
        (variant _ Fail "byte loss")))))

(test "store and load" [seed]
  (let/* [
    (ops (array/literal _ 7 (gen/sample (gen/integer 256 4096) seed) -1 4))
    (r (shrink/trace ops empty step shrink/integer))
    (failure (match (get r outcome)
      ((Passed) (array/literal i32/T))
      (_ (get r value))))]
    (equal/same failure (array/literal i32/T))))`)
  const trace = run(1, '--seed', '37', 'a.test.dx')
  assert.ok(trace.stderr.includes('expected: "[]"\n    actual: "[256 -1]"'), trace.stderr)
  assert.match(trace.stderr, /case 1 of 100, replay with --seed 37 --cases 1/)
  assert.equal(run(1, '--seed', '37', '--cases', '1', 'a.test.dx').stderr,
    trace.stderr.replace('case 1 of 100', 'case 1 of 1'))
}
async function checkBatches() {
  if (process.env.DX_COMPILER) {
    const compiler = resolve(process.env.DX_COMPILER)
    const module = new WebAssembly.Module(readFileSync(compiler))
    changingImport(compiler, module)
    await moduleBatch(compiler, module)
    const files = ['first.test.dx', 'second λ.test.dx', 'third suite.test.dx']
    const bodies = [
      '(fn/private local [] bool/T true) (test "first" (local))',
      '(test "error" 0)',
      '(fn/private local [] i32/T 3) (test "third" (= (local) 3))',
    ]
    for (const [i, file] of files.entries()) writeFileSync(join(cwd, file), bodies[i], {flag: 'wx'})
    compareBatch(compiler, module, files)
    // Repeated paths must still use the right revision, coordinates and digest.
    const page = 'one 🪶.md'
    const blocks = bodies.map((body, i) => '\n'.repeat(i * 5 + 2) + '; λ\r\n' + body + '\r\n')
    compareBatch(compiler, module, [page, page, page], blocks)
    const names = ['--', '--batch', page]
    assert.throws(() => compileStandalone(compiler, join(cwd, page), 'tests',
      {names, block: {source: JSON.stringify(blocks)}}), /expected one documentation block per entry/)
    assert.throws(() => compileStandalone(compiler, join(cwd, page), 'test-list',
      {names, block: {source: '["first",null]'}}), /expected an array of documentation blocks/)
  }
  if (process.env.DX_COMPILER) checkStandardRoots(resolve(process.env.DX_COMPILER))
  // Force cold misses on both runs, including a second batch.
  // A bad file, a failing case and later successful files must keep their order.
  mkdirSync(join(cwd, 'batch'))
  writeFileSync(join(cwd, 'batch/shared.dx'), '(fn ok [] bool/T true)', {flag: 'wx'})
  const batch = Array.from({length: 35}, (_, i) => 'batch/' + String(i).padStart(2, '0') + '.test.dx')
  try {
    for (const [i, file] of batch.entries()) {
      write(file, i === 1 || i === 32 ? '(test "error" 0)' :
        `(import shared) (test "case ${i}" ${i !== 2 && i !== 33})`)
    }
    const serial = run(1, '--jobs', '1', 'batch')
    for (const file of batch) rmSync(cache(file), {force: true})
    if (process.env.DX_COMPILER) {
      // A replaced compiler can report its results but cannot publish under the selected digest.
      const selection = {compiler: resolve(process.env.DX_COMPILER), digest: '0'.repeat(64)}
      const files = batch.slice(0, 6)
      const entries = files.map(file => ({file: join(cwd, file)}))
      const results = []
      for await (const {result} of compileTests(entries, true, 2, selection)) {
        results.push(result.error ? 'error' : result.tests[0][0])
      }
      assert.deepEqual(results, ['case 0', 'error', 'case 2', 'case 3', 'case 4', 'case 5'])
      for (const file of files) assert.equal(readArtifact(cache(file)), undefined)
    }
    const parallel = run(1, '--jobs', '3', 'batch')
    assert.equal(parallel.stdout, serial.stdout)
    assert.equal(parallel.stderr, serial.stderr)
    assert.match(parallel.stdout, /31 passed, 2 failed, 2 file errors/)
    assert.match(parallel.stderr, /01\.test.*02\.test.*32\.test.*33\.test/s)
    // A matching dependency in one record cannot establish a different digest in another.
    const stale = cache(batch[2])
    const prior = readArtifact(stale)
    const shared = join(cwd, 'batch/shared.dx')
    const current = prior.metadata.inputs[shared]
    assert.match(current, /^[a-f0-9]{64}$/)
    prior.metadata.inputs[shared] = '0'.repeat(64)
    writeFileSync(stale, encodeArtifact(prior.metadata, prior.bytes))
    const mixed = run(1, '--jobs', '2', 'batch')
    assert.equal(readArtifact(stale).metadata.inputs[shared], current)
    assert.equal(mixed.stdout, serial.stdout)
    assert.equal(mixed.stderr, serial.stderr)
    if (process.env.DX_COMPILER) {
      const compiler = resolve(process.env.DX_COMPILER)
      // Populate full module records for the general runner's concurrent decode check.
      const broad = general(1, '--jobs', '2', 'batch')
      assert.equal(broad.stdout, serial.stdout)
      assert.equal(broad.stderr, serial.stderr)
      const entries = batch.filter(file => readArtifact(cache(file))).map(file => ({file: join(cwd, file)}))
      await checkTestSnapshot(compiler)
      await checkCachedBatch(compiler, entries.slice(0, 5))
      await checkCachedSession(compiler, entries[0])
      // Change the shared import while consuming a warm batch with no matching tests.
      // The next batch must still diagnose the change.
      for (const [list, jobs] of [[true, 1], [false, 2]]) {
        const results = []
        for await (const {result} of compileTests(entries, list, jobs, {compiler}, 'absent')) {
          if (!results.length) {
            write('batch/shared.dx', '(fn ok [] bool/T 1234)')
            write(batch[2], '(import shared) (test "case 2" other)')
          }
          results.push(result)
        }
        assert.equal(results.length, 33)
        assert.equal(results[0].tests[0][0], 'case 0')
        assert.equal(results[1].source, '(import shared) (test "case 2" false)')
        assert.match(results.at(-1).error, /shared\.dx/)
        write('batch/shared.dx', '(fn ok [] bool/T true)')
        write(batch[2], results[1].source)
      }
    }
  } finally {
    for (const file of batch) rmSync(cache(file), {force: true})
  }
}
try {
  if (workerData?.suites) checkSuites()
  else {
    assert.match(run(1).stderr, /No tests found/)
    assert.match(run(2, '--filter').stderr, /Usage: dx test/)
    checkInput()
    if (bootstrapJobs() === 1) {
      await checkSession()
      checkSuites()
      await checkBatches()
    } else {
      // Warm the engine before discovery and keep batch files out of its workspace.
      await runWorkerCheck(import.meta.url, {suites: true}, async () => {
        await checkSession()
        await checkBatches()
      })
    }
  }
} finally {
  for (const file of ['a.test.dx', 'nested/b.test.dx', 'helper.dx', 'ordinary_test.dx']) rmSync(cache(file), {force: true})
  rmSync(cwd, {recursive: true, force: true})
}
