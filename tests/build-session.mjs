import {bootstrapJobs, runPool, runWorker, runWorkerCheck} from './bootstrap-worker.mjs'
import {copyForEdits} from './editable-copy.mjs'
import {compilerSession, standaloneSession} from '../tools/standalone-session.mjs'
import {answerScalar, compileStandalone, compilerArgs, definitionPath, sourceLayout, standard} from '../tools/standalone.mjs'
import assert from 'node:assert/strict'
import {execFileSync, spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {chmodSync, cpSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {protocolLines} from '../tools/standalone-session.mjs'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {workerData} from 'node:worker_threads'

const [, , flag, seed] = process.argv
if (flag !== '--compiler' || !seed) throw new Error('Expected --compiler FILE.wasm')

const installed = process.argv[4] === '--launcher'
const dx = installed ? process.argv[5] : fileURLToPath(new URL('../dx', import.meta.url))
const cwd = mkdtempSync(join(tmpdir(), 'dx build session-'))
// Hard links require the compiler and its output to share a filesystem.
const standalone = join(cwd, 'compiler.wasm')
process.env.DX_COMPILER = standalone
const entry = join(cwd, 'main.dx')
const leaf = join(cwd, 'leaf.dx')
const output = join(cwd, 'session.wasm')
const env = {...process.env, PATH: cwd + ':' + process.env.PATH}
const fresh = (format, ...flags) => {
  const file = join(cwd, 'fresh.' + format)
  execFileSync(dx, ['build', ...flags, entry, '-o', file, '--format', format], {cwd})
  return readFileSync(file)
}

// Start a fresh dX process for every reference reply without restarting Node.
async function freshCheck(file, line, workspace = '', start = standaloneSession) {
  const session = start(standalone, file, workspace, {checker: true})
  try {
    return JSON.parse(await session.requestLine(line))
  } finally {
    session.close()
  }
}

// Compare checks of the toolchain itself with the general checker.
async function toolchainChecks(launcher, root, blocked, regular) {
  const {standaloneSession: start} = await import(pathToFileURL(join(root, 'tools/standalone-session.mjs')))
  const standard = join(root, 'std')
  const source = join(standard, 'result.dx')
  const dependency = join(standard, 'option.dx')
  const reference = (file, input) => {
    const child = spawnSync(process.execPath, [join(root, 'tools/check-session.mjs'), file, standalone, ''],
      {cwd: root, env: regular, input, encoding: 'utf8'})
    assert.equal(child.status, 0, child.stderr)
    return child.stdout
  }
  const check = (args, input) => spawnSync(launcher, ['check', ...args],
    {cwd: root, env: blocked, input, encoding: 'utf8'})
  for (const [file, code, type] of [
    [source, '(export/enum (T A E) (Ok A) (Err E)) (export/fn echo [(x (T i32/T bool/T))] (T i32/T bool/T) (variant T Ok (try/result x)))',
      '(-> (T i32/T bool/T) (T i32/T bool/T))'],
    [dependency, '(export/enum (T A) (None) (Some A)) (export/fn echo [(x (T i32/T))] (T i32/T) (variant T Some (try/option x)))',
      '(-> (T i32/T) (T i32/T))'],
  ]) {
    const overlay = 'check-source ' + JSON.stringify(code)
    const input = ['check', overlay, overlay + ' type 1 ' + (code.indexOf('echo') + 1),
      'check-source "(export/fn bad [] i32/T true)"', 'check'].join('\n')
    const expected = reference(file, input)
    assert.deepEqual(expected.trimEnd().split('\n').map(line => JSON.parse(line)), [
      {ok: true}, {ok: true}, {ok: true, type},
      {ok: false, diagnostic: file + ':1:25: function result expects i32/T, got bool/T'}, {ok: true}])
    const got = check(['--stdio', file], input)
    assert.equal(got.status, 0, got.stderr)
    assert.equal(got.stdout, expected)
  }

  // Keep the worker open while a dependency becomes invalid and then recovers.
  const initial = readFileSync(dependency, 'utf8')
  const proc = spawn(launcher, ['check', '--compiler', standalone, '--stdio', 'std/result.dx'],
    {cwd: root, env: blocked, stdio: ['pipe', 'pipe', 'inherit']})
  const closed = once(proc, 'close')
  const lines = protocolLines(proc.stdout)
  async function compare(request, ok) {
    const expected = await freshCheck(source, request, '', start)
    assert.equal(expected.ok, ok, JSON.stringify(expected))
    proc.stdin.write(request + '\n')
    assert.deepEqual(JSON.parse((await lines.next()).value), expected)
    return expected
  }
  try {
    await compare('check', true)
    const offset = readFileSync(source, 'utf8').indexOf('option/T')
    assert.ok(offset >= 0)
    const query = 'definition --offset ' + offset
    const original = (await compare(query, true)).definition
    assert.ok(original.startsWith(dependency + ':'))
    const detached = 'check-source "(export/fn f [] i32/T true)"'
    await compare(detached, false)
    assert.equal((await compare(query, true)).definition, original)
    // This dependency is absent from the overlay and must still invalidate the saved definition.
    await compare(detached, false)
    edit(dependency, '\n' + initial)
    const moved = (await compare(query, true)).definition
    assert.equal(moved, original.replace(/:(\d+):/, (_, line) => ':' + (Number(line) + 1) + ':'))
    await compare('check-source "(export/fn f [] i32/T 42)"', true)
    edit(dependency, '(')
    assert.ok((await compare('check', false)).diagnostic.startsWith(dependency + ':'))
    edit(dependency, initial)
    assert.equal((await compare(query, true)).definition, original)
    await compare('check', true)
  } finally {
    writeFileSync(dependency, initial)
    proc.stdin.end()
    assert.deepEqual(await closed, [0, null])
  }

  // Keep the selected compiler alive even when its own sources no longer build.
  const entry = join(root, 'compiler/compile-host.dx')
  const saved = readFileSync(entry, 'utf8')
  for (const flags of [[], ['--compiler', join(root, 'lib/dx.wasm')]]) {
    const worker = spawn(launcher, ['check', ...flags, '--stdio', 'compiler/compile-host.dx'],
      {cwd: root, env: blocked, stdio: ['pipe', 'pipe', 'inherit']})
    const done = once(worker, 'close')
    const replies = protocolLines(worker.stdout)
    async function verify(input, expected) {
      worker.stdin.write(input + '\n')
      const reply = JSON.parse((await replies.next()).value)
      assert.deepEqual(reply, expected)
      assert.deepEqual(reply, await freshCheck(entry, input, '', start))
    }
    try {
      await verify('check', {ok: true})
      edit(entry, '(export/fn f [] i32/T true)')
      const error = {ok: false, diagnostic: entry + ':1:23: function result expects i32/T, got bool/T'}
      await verify('check', error)
      await verify('check-source "(export/fn f [] i32/T 42)" type 1 12', {ok: true, type: '(-> i32/T)'})
      await verify('check', error)
      edit(entry, saved)
      await verify('check', {ok: true})
    } finally {
      edit(entry, saved)
      worker.stdin.end()
      assert.deepEqual(await done, [0, null])
    }
  }
  assert.equal(check(['--workspace', root, '--stdio', entry], 'check\n').status, 45)
  const target = join(root, 'host.wasm')
  for (const file of [entry, source]) {
    const expected = join(root, 'reference.wasm')
    const general = spawnSync(process.execPath, [join(root, 'tools/build-session.mjs'),
      file, expected, 'wasm', standalone, '', '', '--module'],
      {cwd: root, env: regular, input: 'build\n', encoding: 'utf8'})
    assert.equal(general.status, 0, general.stderr)
    assert.deepEqual(JSON.parse(general.stdout), {ok: true})
    const worker = spawn(launcher, ['build', '--module', '--stdio', file, '-o', target],
      {cwd: root, env: blocked, stdio: ['pipe', 'pipe', 'inherit']})
    const done = once(worker, 'close')
    const replies = protocolLines(worker.stdout)
    const original = readFileSync(file, 'utf8')
    async function build(expectedReply) {
      worker.stdin.write('build\n')
      assert.deepEqual(JSON.parse((await replies.next()).value), expectedReply)
      assert.deepEqual(readFileSync(target), readFileSync(expected))
    }
    try {
      await build({ok: true})
      edit(file, '(export/fn f [] i32/T true)')
      await build({ok: false, diagnostic: file + ':1:23: function result expects i32/T, got bool/T'})
      edit(file, original)
      await build({ok: true})
    } finally {
      edit(file, original)
      worker.stdin.end()
      assert.deepEqual(await done, [0, null])
    }
  }
  const restricted = (file, flags = []) => spawnSync(launcher,
    ['build', '--compiler', standalone, ...flags, '--module', '--stdio', file, '-o', target],
    {cwd: root, env: blocked, input: 'build\n'})
  assert.equal(restricted(entry, ['--workspace', root]).status, 45)

  const alias = join(root, 'standard alias')
  symlinkSync(standard, alias)
  assert.equal(restricted(join(alias, 'result.dx')).status, 45)
  assert.equal(check(['--stdio', join(alias, 'result.dx')], 'check\n').status, 45)
  assert.equal(check(['--workspace', root, '--stdio', source], 'check\n').status, 45)
}

async function checkoutChecks(launcher, app, blocked, regular) {
  // The native checker accepts pipelined overlays and returns to the saved source after an error.
  const inspect = ['check', '--stdio', 'value.dx']
  const requests = 'check\r\ncheck-source "(fn f [] i32/T true)"\rcheck-source "' + ' '.repeat(131072) +
    '(fn f [] i32/T 42)" type 1 131077\ncheck'
  const checked = spawnSync(launcher, inspect, {cwd: app, env: blocked, input: requests, encoding: 'utf8'})
  assert.equal(checked.status, 0, checked.stderr)
  const replies = checked.stdout.trimEnd().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(replies, [{ok: true},
    {ok: false, diagnostic: join(app, 'value.dx') + ':1:16: function result expects i32/T, got bool/T'},
    {ok: true, type: '(-> i32/T)'}, {ok: true}])
  // A new manifest must redirect the pending request before consulting the old directory grant.
  const checker = spawn(launcher, inspect, {cwd: app, env: regular})
  const closed = once(checker, 'close')
  const lines = protocolLines(checker.stdout)
  const manifest = join(app, 'lib.dx')
  try {
    checker.stdin.write('check\r')
    assert.deepEqual(JSON.parse((await lines.next()).value), {ok: true})
    writeFileSync(manifest, '(', {flag: 'wx'})
    checker.stdin.write('\ncheck\n')
    assert.match(JSON.parse((await lines.next()).value).diagnostic, /lib\.dx/)
    unlinkSync(manifest)
    checker.stdin.write('check\n')
    assert.deepEqual(JSON.parse((await lines.next()).value), {ok: true})
  } finally {
    checker.stdin.end()
    assert.deepEqual(await closed, [0, null])
  }
}

// Backdate edits so modification times alone cannot validate an input.
function edit(file, text) {
  writeFileSync(file, text)
  utimesSync(file, 1, 1)
}

const select = name => '(library "app" (depend dep (path "' + name + '")))'

function localLibrary(app, code, left, right, explicit) {
  const workspace = explicit ? mkdtempSync(join(app, 'workspace ')) : ''
  const project = mkdtempSync(join(workspace || app, 'local library '))
  const root = workspace || project
  const dependency = name => select(explicit ? '../' + name : name)
  const source = join(project, 'main.dx')
  const manifest = join(project, 'lib.dx')
  writeFileSync(source, code, {flag: 'wx'})
  writeFileSync(manifest, dependency('left'), {flag: 'wx'})
  for (const [name, body] of Object.entries({left, right})) {
    mkdirSync(join(root, name))
    writeFileSync(join(root, name, 'lib.dx'), '(library "' + name + '" (expose api))', {flag: 'wx'})
    writeFileSync(join(root, name, 'api.dx'), body, {flag: 'wx'})
  }
  return {project, root, workspace, dependency, source, manifest, lock: join(project, 'dx.lock')}
}

// Compare resident library edits with a new general checker on the same physical files.
async function libraryChecks(launcher, app, blocked, regular, explicit) {
  const code = '(import dep/api)\n(fn main [] i32/T (api/value))'
  const overlay = 'check-source ' + JSON.stringify(code.replace('i32/T', 'bool/T'))
  const {project, root, workspace, dependency, source, manifest, lock} =
    localLibrary(app, code, '(export/fn value [] i32/T 42)', '(export/fn value [] bool/T true)', explicit)
  const args = ['check', ...(explicit ? ['--workspace', '..'] : []), '--stdio', 'main.dx']
  const proc = spawn(launcher, args, {cwd: project, env: blocked, stdio: ['pipe', 'pipe', 'inherit']})
  const closed = once(proc, 'close')
  const lines = protocolLines(proc.stdout)
  async function compare(ok, line = 'check') {
    const expected = await freshCheck(source, line, workspace)
    assert.equal(expected.ok, ok, JSON.stringify(expected))
    proc.stdin.write(line + '\n')
    const reply = await lines.next()
    assert.equal(reply.done, false, line + ' lost the native checker')
    assert.deepEqual(JSON.parse(reply.value), expected)
    return expected
  }
  try {
    await compare(true)
    assert.equal((await compare(true, 'type 2 5')).type, '(-> i32/T)')
    await compare(true, 'definition 2 21')
    // Undo between unsaved texts must revalidate files absent from the active graph.
    const imported = 'check-source ' + JSON.stringify(code)
    const detached = 'check-source "(export/fn other [] i32/T 42)"'
    const left = join(root, 'left/api.dx')
    const definition = imported + ' definition 2 21'
    const initial = (await compare(true, definition)).definition
    await compare(false, overlay)
    await compare(true, detached)
    assert.equal((await compare(true, definition)).definition, initial)
    await compare(true, detached)
    edit(left, '\n(export/fn value [] i32/T 42)')
    assert.notEqual((await compare(true, definition)).definition, initial)
    await compare(true, detached)
    edit(left, '(export/fn value [] i32/T true)')
    assert.ok((await compare(false, imported)).diagnostic.startsWith(left + ':'))
    edit(left, '(export/fn value [] i32/T 42)')
    await compare(true, detached)
    assert.equal((await compare(true, definition)).definition, initial)
    await compare(false, overlay)
    edit(manifest, dependency('right'))
    await compare(false)
    assert.equal((await compare(true, overlay + ' type 2 5')).type, '(-> bool/T)')
    const api = join(root, 'right/api.dx')
    edit(api, '(export/fn value [] bool/T 42)')
    assert.ok((await compare(false, overlay)).diagnostic.startsWith(api + ':'))
    edit(api, '(export/fn value [] i32/T 42)')
    await compare(true)
    edit(manifest, '(')
    await compare(false)
    edit(manifest, '(library "app" (unknown))')
    await compare(false, overlay)
    edit(manifest, dependency('left'))
    await compare(true)
    await compare(true, 'check-source "(export/fn f [] i32/T 42)"')
    writeFileSync(lock, 'stale', {flag: 'wx'})
    assert.match((await compare(false)).diagnostic, /dx\.lock/)
    unlinkSync(lock)
    await compare(true)
    edit(source, code.replace('i32/T', 'bool/T'))
    await compare(false)
    await compare(true, 'check-source ' + JSON.stringify(code))
    await compare(false)
    edit(source, code)
    const outside = explicit ? 'outside-workspace' : 'outside'
    cpSync(join(root, 'left'), join(app, outside), {recursive: true, force: false, errorOnExist: true})
    edit(manifest, dependency('../' + outside))
    await compare(false)
    edit(manifest, dependency('left'))
    await compare(true)
  } finally {
    proc.stdin.end()
    assert.deepEqual(await closed, [0, null])
  }

  // Removing the manifest must stop the worker from resolving the old dependency alias.
  const switching = spawn(launcher, args, {cwd: project, env: regular})
  const ended = once(switching, 'close')
  const replies = protocolLines(switching.stdout)
  try {
    switching.stdin.write('check\n')
    assert.deepEqual(JSON.parse((await replies.next()).value), {ok: true})
    unlinkSync(manifest)
    switching.stdin.write('check\n')
    assert.match(JSON.parse((await replies.next()).value).diagnostic, /dep\/api/)
    writeFileSync(manifest, dependency('right'), {flag: 'wx'})
    switching.stdin.write('check\n')
    assert.deepEqual(JSON.parse((await replies.next()).value), {ok: true})
  } finally {
    switching.stdin.end()
    assert.deepEqual(await ended, [0, null])
  }
  if (!explicit) return

  // Keep the entry spelling stable while replacing the directory behind the grant.
  const moving = spawn(launcher, ['check', '--workspace', workspace, '--stdio', source], {cwd: app, env: regular})
  const done = once(moving, 'close')
  const responses = protocolLines(moving.stdout)
  try {
    moving.stdin.write('check\n')
    assert.deepEqual(JSON.parse((await responses.next()).value), {ok: true})
    renameSync(workspace, workspace + '.old')
    cpSync(workspace + '.old', workspace, {recursive: true, force: false, errorOnExist: true})
    edit(join(workspace, 'right/api.dx'), '(export/fn value [] bool/T true)')
    moving.stdin.write('check\n' + overlay + '\n')
    assert.equal(JSON.parse((await responses.next()).value).ok, false)
    assert.deepEqual(JSON.parse((await responses.next()).value), {ok: true})
  } finally {
    moving.stdin.end()
    assert.deepEqual(await done, [0, null])
  }
}

// Keep the publisher on its original grants and compare every successful revision with a fresh compiler.
async function libraryBuilds(launcher, app, blocked, module, explicit) {
  const value = number => '(export/fn value [] i32/T ' + number + ')'
  const body = '(import dep/api)\n(export/fn answer [] i32/T (compile (api/value)))'
  const code = module ? body : '(import std/cli)\n' + body + '\n(fn main [] unit/T (cli/println (answer)))'
  const {project, root, workspace, dependency, source, manifest, lock} =
    localLibrary(app, code, value(41), value(42), explicit)
  const target = join(project, 'result.wasm')
  const args = ['build', ...(explicit ? ['--workspace', '..'] : []), ...(module ? ['--module'] : []), '--stdio', source, '-o']
  const buildOnce = (destination, env = blocked) => spawnSync(launcher,
    [...args.filter(arg => arg !== '--stdio'), destination], {cwd: project, env})
  const proc = spawn(launcher, [...args, target], {cwd: project, env: blocked, stdio: ['pipe', 'pipe', 'inherit']})
  const closed = once(proc, 'close')
  const lines = protocolLines(proc.stdout)
  async function build(error, status = error ? 1 : 0) {
    const previous = error && readFileSync(target)
    proc.stdin.write('build\n')
    const reply = await lines.next()
    assert.equal(reply.done, false)
    const result = JSON.parse(reply.value)
    if (!error) assert.deepEqual(result, {ok: true})
    const bytes = readFileSync(target)
    if (error) {
      assert.equal(result.ok, false)
      assert.match(result.diagnostic, error)
      assert.deepEqual(bytes, previous)
    } else {
      assert.deepEqual(bytes, compileStandalone(standalone, source, module ? 'module' : 'build',
        {layout: sourceLayout(source, workspace)}))
    }
    const single = buildOnce(target)
    assert.equal(single.status, status, single.stderr.toString())
    assert.equal(single.stderr.toString(), error ? result.diagnostic + '\n' : '')
    assert.equal(single.stdout.length, 0)
    assert.deepEqual(readFileSync(target), bytes)
    return bytes
  }
  try {
    const first = await build()
    const stdout = buildOnce('-')
    assert.equal(stdout.status, 0, stdout.stderr.toString())
    assert.deepEqual(stdout.stdout, first)
    assert.equal(buildOnce(lock).status, 2)
    assert.equal(readdirSync(project).includes('dx.lock'), false)
    await build()
    edit(manifest, dependency('right'))
    const second = await build()
    assert.notDeepEqual(second, first)
    const api = join(root, 'right/api.dx')
    edit(api, value('true'))
    await build(/api\.dx/)
    edit(api, value(43))
    assert.notDeepEqual(await build(), second)
    edit(manifest, '(')
    await build(/lib\.dx/)
    edit(manifest, dependency('left'))
    writeFileSync(lock, 'stale', {flag: 'wx'})
    await build(/dx\.lock/)
    unlinkSync(lock)
    assert.deepEqual(await build(), first)
    for (const path of [source, manifest, join(root, 'left/lib.dx'), join(root, 'left/api.dx')]) {
      unlinkSync(target)
      linkSync(path, target)
      await build(/Invalid output path/, 2)
    }
    unlinkSync(target)
    assert.deepEqual(await build(), first)
  } finally {
    proc.stdin.end()
    assert.deepEqual(await closed, [0, null])
  }
  if (explicit) {
    // A parent workspace without its own manifest has no reserved lockfile.
    const other = join(workspace, 'dx.lock')
    const reply = execFileSync(launcher, [...args, other], {cwd: project, env: blocked, input: 'build\n'})
    assert.deepEqual(JSON.parse(reply), {ok: true})
    assert.deepEqual(readFileSync(other), readFileSync(target))
  }
  const alias = join(project, 'alias')
  symlinkSync('.', alias)
  for (const format of ['wasm', 'wat']) {
    const rejected = execFileSync(launcher, [...args, join(alias, 'dx.lock'), '--format', format],
      {cwd: project, env: format === 'wasm' ? blocked : process.env, input: 'build\n', encoding: 'utf8'})
    assert.match(JSON.parse(rejected).diagnostic, /Invalid output path/)
    assert.equal(readdirSync(project).includes('dx.lock'), false)
  }
}

// Exercise the execution boundary on fresh commands and on records published by build.
function libraryRuns(launcher, app, blocked, regular) {
  const {project, source, workspace, root} = localLibrary(app, `(import dep/api)
(import std/cli)
(fn main [] unit/T
  (do
    (cli/println (api/value))
    (cli/println (match (cli/read-file-text "message") ((Ok data) data) (_ "denied")))))`,
    '(export/fn value [] i32/T 42)', '(export/fn value [] i32/T 43)', true)
  writeFileSync(join(project, 'message'), 'granted', {flag: 'wx'})
  const flags = ['--compiler', standalone, '--workspace', workspace]
  const run = (env, status, ...options) => {
    const result = spawnSync(launcher, ['run', ...flags, ...options, source],
      {cwd: project, env, encoding: 'utf8'})
    assert.equal(result.status, status, result.stdout + result.stderr)
    return result
  }
  assert.equal(run(blocked, 0).stdout, '42\ndenied\n')
  assert.equal(run(blocked, 0, '--read-dir', '.').stdout, '42\ngranted\n')
  assert.equal(run(blocked, 0).stdout, '42\ndenied\n')
  edit(join(root, 'left/api.dx'), '(export/fn value [] i32/T true)')
  assert.match(run(blocked, 1).stderr, /left\/api\.dx/)
  edit(source, `(import std/cli)
(export/import/fn now "wasi:clocks/monotonic-clock@0.2.0" "now" [] i64/T)
(fn main [] unit/T (do (cli/println "ran") (now) ()))`)
  for (const cached of [false, true]) {
    if (cached) execFileSync(launcher, ['build', ...flags, source, '-o', 'clock.wasm'], {cwd: project, env: blocked})
    const rejected = run(blocked, 1)
    assert.equal(rejected.stdout, '')
    assert.equal(rejected.stderr, 'Monotonic clock access requires --allow-clock\n')
    assert.equal(run(blocked, 0, '--allow-clock').stdout, 'ran\n')
    assert.equal(run(regular, 1).stderr, rejected.stderr)
  }
  edit(source, `(export/import/fn tick "wasi:clocks/monotonic-clock@0.2.0" "resolution" [] i64/T)
(fn main [] unit/T (do (tick) ()))`)
  assert.equal(run(blocked, 45).stdout, '')
  execFileSync(launcher, ['build', ...flags, source, '-o', 'other.wasm'], {cwd: project, env: blocked})
  assert.equal(run(blocked, 45).stdout, '')
}

// Require a cold rebuild, verified reuse and cache repair with Node unavailable.
async function checkoutSessions(checker, jobs = 1) {
  const root = join(cwd, 'checkout')
  const app = join(cwd, 'app')
  const bin = join(cwd, 'blocked')
  const cache = join(cwd, 'compiler cache')
  const launcher = join(root, 'dx')
  const compiler = join(root, 'lib/dx.wasm')
  const source = join(root, 'compiler/compile-host.dx')
  const args = ['build', '--module', '--stdio', 'value.dx', '-o', output]
  const scratch = join(cwd, 'scratch')
  const regular = {...process.env, DX_CACHE_DIR: cache, TMPDIR: scratch}
  delete regular.DX_COMPILER
  const blocked = {...regular, PATH: bin + ':' + regular.PATH}
  const invoke = (env = blocked) => spawnSync(launcher, args, {cwd: app, env, input: 'build\n', encoding: 'utf8'})
  const success = result => {
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(JSON.parse(result.stdout), {ok: true})
  }
  for (const path of [root, app, bin, scratch, join(root, 'lib')]) mkdirSync(path)
  copyForEdits(fileURLToPath(new URL('../compiler', import.meta.url)), join(root, 'compiler'), ['compile-host.dx'])
  for (const name of ['dx', 'tools', 'std']) {
    cpSync(new URL('../' + name, import.meta.url), join(root, name), {recursive: true, force: false, errorOnExist: true})
  }
  writeFileSync(join(bin, 'node'), '#!/bin/sh\nexit 45\n', {flag: 'wx', mode: 0o755})
  writeFileSync(join(app, 'value.dx'), '(export/fn value [] i32/T (compile (+ 40 2)))', {flag: 'wx'})
  cpSync(standalone, compiler, {force: false, errorOnExist: true})
  execFileSync(join(root, 'tools/build-host.sh'), [], {env: regular})
  // Each group boots its own checkout from an empty cache with Node blocked.
  if (checker) {
    success(spawnSync(launcher, ['check', '--stdio', 'value.dx'],
      {cwd: app, env: blocked, input: 'check\n', encoding: 'utf8'}))
    await checkoutChecks(launcher, app, blocked, regular)
    await toolchainChecks(launcher, root, blocked, regular)
    await runPool([false, true], jobs,
      explicit => libraryChecks(launcher, app, blocked, regular, explicit))
    return
  }
  success(invoke())
  execFileSync(join(root, 'tools/test-host.sh'), [], {env: regular})
  libraryRuns(launcher, app, blocked, regular)
  // Each project has private inputs and outputs but uses the same verified compiler.
  // Drain every build before modifying that compiler or inspecting the scratch directory.
  const cases = [false, true].flatMap(explicit => [true, false].map(module => ({module, explicit})))
  await runPool(cases, jobs, ({module, explicit}) => jobs === 1
    ? libraryBuilds(launcher, app, blocked, module, explicit)
    : runWorker(import.meta.url, {launcher, app, blocked, module, explicit}))
  const bytes = readFileSync(output)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.value(), 42)
  const directory = join(cache, 'dx-compiler-v1')
  const [name] = readdirSync(directory).filter(file => file.endsWith('.wasm'))
  const published = join(directory, name)
  const image = readFileSync(published)
  const seedBytes = readFileSync(compiler)
  const runs = join(cache, 'dx-run-v1')
  const proof = join(runs, readdirSync(runs).find(file => file.endsWith('.inputs')))
  const before = readFileSync(proof)
  success(invoke())
  const initial = readFileSync(source)
  writeFileSync(source, Buffer.concat([initial, Buffer.from('\n; Changed input.\n')]))
  utimesSync(source, 1, 1)
  // Change a captured input before publication on both the exact and changed seed paths.
  const compare = image.equals(seedBytes) && spawnSync('bash', ['-c', 'type -P cmp'], {env: regular}).status === 0
  for (const tool of compare ? ['cmp', 'wasm-tools'] : ['wasm-tools']) {
    // A custom section changes the seed bytes without changing compiler behavior.
    if (tool === 'wasm-tools') writeFileSync(compiler, Buffer.concat([seedBytes, Buffer.from([0, 2, 1, 120])]))
    const validator = join(bin, tool)
    writeFileSync(validator, `#!/bin/sh
PATH="$REAL_PATH" ${tool} "$@" || exit 1
echo "; Edited during ${tool}." >> "$EDIT_SOURCE"
`, {flag: 'wx', mode: 0o755})
    const raced = invoke({...blocked, REAL_PATH: regular.PATH, EDIT_SOURCE: source})
    unlinkSync(validator)
    writeFileSync(compiler, seedBytes)
    assert.equal(raced.status, 45, raced.stderr)
    assert.ok(readFileSync(source, 'utf8').includes('Edited during ' + tool))
    assert.deepEqual(readFileSync(proof), before)
    assert.deepEqual(readFileSync(published), image)
    assert.deepEqual(readFileSync(output), bytes)
  }
  success(invoke())
  const changed = readFileSync(proof)
  assert.notDeepEqual(changed, before)
  // Undo reads the earlier command without evicting the latest one.
  const previous = proof.replace(/\.inputs$/, '.previous.inputs')
  const checkPair = () => {
    assert.deepEqual(readFileSync(previous), before)
    assert.deepEqual(readFileSync(proof), changed)
  }
  writeFileSync(source, initial)
  success(invoke())
  checkPair()
  // Both the compiler inputs and the published image are checked by content.
  for (const file of [source, compiler, published]) {
    const original = readFileSync(file)
    const damaged = Buffer.from(original)
    damaged[0] ^= 1
    writeFileSync(file, damaged)
    utimesSync(file, 1, 1)
    const stale = invoke()
    if (file === source) {
      assert.equal(stale.status, 1, stale.stderr)
      assert.match(stale.stderr, /^Could not rebuild the dX compiler with lib\/dx\.wasm\.\ncompile-host\.dx:1:/)
      checkPair()
    } else if (file === compiler) assert.equal(stale.status, 45, stale.stderr)
    else success(stale)
    assert.deepEqual(readdirSync(scratch), [])
    assert.deepEqual(readFileSync(output), bytes)
    assert.equal(readdirSync(cache).some(file => file.startsWith('.bootstrap-')), false)
    if (file === published) {
      assert.deepEqual(readFileSync(file), original)
    } else {
      writeFileSync(file, original)
      utimesSync(file, 1, 1)
    }
  }
  for (const file of [compiler, published]) {
    unlinkSync(output)
    linkSync(file, output)
    const denied = invoke()
    assert.equal(denied.status, 2, denied.stderr)
    assert.match(denied.stderr, /Invalid output path/)
  }
  unlinkSync(output)
  success(invoke())
  const proc = spawn(launcher, args, {cwd: app, env: regular, stdio: ['pipe', 'pipe', 'inherit']})
  const closed = once(proc, 'close')
  const replies = protocolLines(proc.stdout)
  async function build() {
    proc.stdin.write('build\n')
    return JSON.parse((await replies.next()).value)
  }
  try {
    assert.deepEqual(await build(), {ok: true})
    for (const file of [compiler, published]) {
      unlinkSync(output)
      linkSync(file, output)
      assert.match((await build()).diagnostic, /Invalid output path/)
      assert.deepEqual(readFileSync(file), file === compiler ? seedBytes : image)
    }
    unlinkSync(output)
    // A change of grants must retain the verified generation even if the shared copy changes.
    writeFileSync(published, 'replaced')
    writeFileSync(join(app, 'lib.dx'), '(library "app")', {flag: 'wx'})
    assert.deepEqual(await build(), {ok: true})
    assert.deepEqual(readFileSync(output), bytes)
  } finally {
    proc.stdin.end()
    assert.deepEqual(await closed, [0, null])
  }
}

// Replace the granted directory before queuing two more build requests.
async function replacedDirectory() {
  const root = join(cwd, 'source')
  const path = join(root, 'main.dx')
  const save = n => {
    mkdirSync(root)
    writeFileSync(path, '(export/fn value [] i32/T ' + n + ')', {flag: 'wx'})
  }
  save(41)
  const proc = spawn(dx, ['build', '--module', '--stdio', path, '-o', output], {cwd})
  const closed = once(proc, 'close')
  const replies = protocolLines(proc.stdout)
  try {
    proc.stdin.write('build\r')
    assert.deepEqual(JSON.parse((await replies.next()).value), {ok: true})
    const value = () => new WebAssembly.Instance(new WebAssembly.Module(readFileSync(output))).exports.value()
    assert.equal(value(), 41)
    renameSync(root, root + '-old')
    save(42)
    proc.stdin.write('\nbuild\nbuild\n')
    for (let i = 0; i < 2; i++) assert.deepEqual(JSON.parse((await replies.next()).value), {ok: true})
    assert.equal(value(), 42)
  } finally {
    proc.stdin.end()
    assert.deepEqual(await closed, [0, null])
  }
}

// The validator must reject an invalid section after a correct core Wasm header.
// Incomplete payloads must never reach the output directory.
function invalidFrames() {
  const bin = join(cwd, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'node'), '#!/bin/sh\nexit 1\n', {flag: 'wx', mode: 0o755})
  writeFileSync(join(bin, 'wasmtime'), `#!/bin/sh
case " $* " in
  *" --stream "*) echo stream >> calls; cat frame ;;
  *" session publish "*)
    for file in frame frame rejected rejected frame; do
      read -r request && cat "$file" || break
      [ -f rejected ] || break
    done ;;
  *) PATH="$REAL_PATH" exec wasmtime "$@" ;;
esac
`, {flag: 'wx', mode: 0o755})
  const environment = {...process.env, REAL_PATH: process.env.PATH, PATH: bin + ':' + process.env.PATH}
  const saved = readFileSync(output)
  const names = Buffer.from(entry)
  const invalid = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 255, 0])
  for (const [index, bytes] of [invalid, saved.subarray(0, 8)].entries()) {
    const header = Buffer.from('DXBUILD1 ' + names.length + ' 10\n')
    writeFileSync(join(cwd, 'frame'), Buffer.concat([header, names, bytes, Buffer.from('\n')]), {flag: index ? 'w' : 'wx'})
    const reply = execFileSync(dx, ['build', '--stdio', entry, '-o', output],
      {cwd, input: 'build\n', env: environment})
    assert.deepEqual(JSON.parse(reply), {ok: false, diagnostic: index ? 'Build worker failed' : 'Invalid standalone Wasm output'})
    assert.deepEqual(readFileSync(output), saved)
  }
  // A valid module and two malformed replacements have identical lengths.
  // Neither matching the size nor repeating rejected bytes is proof of validity.
  const corrupt = Buffer.from(saved)
  assert.ok(corrupt.length > 8)
  corrupt[8] = 255
  const header = Buffer.from('DXBUILD1 ' + names.length + ' ' + saved.length + '\n')
  writeFileSync(join(cwd, 'frame'), Buffer.concat([header, names, saved, Buffer.from('\n')]))
  writeFileSync(join(cwd, 'rejected'), Buffer.concat([header, names, corrupt, Buffer.from('\n')]), {flag: 'wx'})
  const replies = execFileSync(dx, ['build', '--stdio', entry, '-o', output],
    {cwd, input: 'build\n'.repeat(5), encoding: 'utf8', env: environment})
  const rejected = {ok: false, diagnostic: 'Invalid standalone Wasm output'}
  assert.deepEqual(replies.trimEnd().split('\n').map(line => JSON.parse(line)),
    [{ok: true}, {ok: true}, rejected, rejected, {ok: true}])
  assert.deepEqual(readFileSync(output), saved)
  // A truncated or overlong frame must retry with the original stdin bytes.
  writeFileSync(join(cwd, 'calls'), '', {flag: 'wx'})
  const wasm = invalid.subarray(0, 8)
  for (const size of ['9', '7', '08']) {
    writeFileSync(join(cwd, 'frame'), Buffer.concat([Buffer.from('DXWASM1 ' + size + '\n'), wasm]))
    const bytes = execFileSync(dx, ['build', '--module', '-'],
      {cwd, input: '(import std/text)\n(export/fn answer [] i32/T 42)', env: environment, timeout: 30000})
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.answer(), 42)
  }
  assert.equal(readFileSync(join(cwd, 'calls'), 'utf8'), 'stream\n'.repeat(3))
}

// Only declared files may start a new session and every switch must pick up current inputs.
async function batchBuilds() {
  const other = join(cwd, 'second entry.dx')
  writeFileSync(entry, '(export/fn answer [] i32/T 21)')
  writeFileSync(other, '(import leaf) (export/fn answer [] i32/T (leaf/value))', {flag: 'wx'})
  writeFileSync(leaf, '(export/fn value [] i32/T 42)')
  const names = ['--', '--batch', 'main.dx', 'second entry.dx', 'unsaved.dx']
  const session = compilerSession(compilerArgs(standalone, sourceLayout(entry), 'session', names))
  async function verify(file) {
    const {wasm, inputs} = JSON.parse(compileStandalone(standalone, file, 'module-inputs'))
    const sources = inputs.filter(([, digest]) => digest !== null).map(([path]) => path)
    assert.deepEqual(await session.request('module'), {ok: true, wasm, sources})
  }
  try {
    const text = '(import leaf) (export/fn answer [] i32/T (leaf/value))'
    const inspect = (...queries) => 'inspect-source ' + JSON.stringify(text) + '\t' + queries.join('\t')
    const overlay = inspect('module')
    // A grouped reply preserves each checker's raw bytes, including diagnostic text.
    async function inspectReplies() {
      const queries = ['effects answer', 'type 1 19', 'module', 'check']
      const replies = (await session.exchange(inspect(...queries))).split('\t')
      assert.equal(replies.length, queries.length)
      for (const [i, query] of queries.entries()) {
        const request = query === 'module' ? overlay : 'check-source ' + JSON.stringify(text) + ' ' + query
        assert.equal(replies[i], await session.exchange(request))
      }
      return JSON.parse(replies[2])
    }
    for (const mode of [[], ['check']]) {
      const restricted = compilerSession(compilerArgs(standalone, sourceLayout(entry), 'session', mode))
      try {
        assert.equal((await restricted.request(overlay)).ok, false)
      } finally {
        await restricted.finish()
      }
    }
    await verify(entry)
    for (const invalid of ['inspect-source null\tmodule', 'inspect-source "unfinished']) {
      assert.deepEqual(await session.request(invalid), {ok: false, diagnostic: 'expected a JSON string containing the entry source'})
    }
    for (const query of ['module extra', 'build', 'entry leaf.dx', '']) {
      assert.equal((await session.request(inspect('check', query))).ok, false)
    }
    assert.equal((await session.request('check-source ' + JSON.stringify(text) + ' module')).ok, false)
    // Consecutive revisions can be in flight together while each reply stays with its request.
    const broken = 'inspect-source ' + JSON.stringify('(export/fn answer [] i32/T missing)') + '\tcheck'
    const wave = [inspect('check', 'module'), broken, inspect('effects answer', 'module', 'check')]
    const ordered = []
    for (const request of wave) ordered.push(await session.exchange(request))
    assert.match(JSON.parse(ordered[1]).diagnostic, /missing/)
    assert.deepEqual(await Promise.all(wave.map(request => session.exchange(request))), ordered)
    const first = await session.request(overlay)
    assert.equal(first.ok, true)
    assert.deepEqual(first.sources, ['main.dx', 'leaf.dx'])
    assert.deepEqual(await session.request('entry unsaved.dx'), {ok: true})
    assert.deepEqual(await session.request(overlay), {...first, sources: ['unsaved.dx', 'leaf.dx']})
    assert.equal((await session.request('module')).ok, false)
    assert.deepEqual(await session.request('entry main.dx'), {ok: true})
    await verify(entry)
    assert.deepEqual(await inspectReplies(), first)
    writeFileSync(leaf, '(export/fn value [] i32/T 43)')
    const next = await inspectReplies()
    assert.equal(next.ok, true)
    assert.notEqual(next.wasm, first.wasm)
    writeFileSync(entry, text)
    writeFileSync(leaf, '(export/fn value [] i32/T false)')
    assert.match((await session.request('module')).diagnostic, /leaf\.dx/)
    assert.match((await inspectReplies()).diagnostic, /leaf\.dx/)
    writeFileSync(leaf, '(export/fn value [] i32/T 42)')
    assert.deepEqual(await session.request('module'), first)
    await verify(entry)
    writeFileSync(entry, '(export/fn answer [] i32/T 21)')
    assert.deepEqual(await session.request(overlay), first)
    await verify(entry)
    assert.equal((await session.request('entry leaf.dx')).ok, false)
    await verify(entry)
    assert.deepEqual(await session.request('entry second entry.dx'), {ok: true})
    await verify(other)
    // A dependency's predictions can come from the baseline that supplied a checked body.
    writeFileSync(leaf, '(fn inc [(x i32/T)] i32/T (+ x 1))\n' +
      '(export/fn use [(f (FnRef i32/T i32/T))] i32/T (+ (call/targets [(inc 95)] (apply f 40)) (inc 0)))')
    const caller = value => writeFileSync(other, `(import leaf) (export/fn run [(f (FnRef i32/T i32/T))] i32/T (+ (leaf/use f) ${value}))`)
    // Build twice before any inspection can supply the predictions.
    for (const value of [11, 12]) {
      caller(value)
      await verify(other)
    }
    for (const value of ['1', '2', 'false', '3']) {
      caller(value)
      const check = await session.request('check')
      if (value === 'false') {
        assert.equal(check.ok, false)
        assert.deepEqual(await session.request('module'), check)
      } else {
        assert.deepEqual(check, {ok: true})
        await verify(other)
      }
    }
    writeFileSync(other, '(import leaf) (export/fn answer [] i32/T (leaf/value))')
    writeFileSync(leaf, '(export/fn value [] i32/T true)')
    assert.deepEqual(await session.request('entry second entry.dx'), {ok: true})
    assert.match((await session.request('check')).diagnostic, /leaf\.dx/)
    assert.deepEqual(await session.request('entry main.dx'), {ok: true})
    await verify(entry)
  } finally {
    await session.finish()
  }
}

// Alternate command and module emission on one prepared graph, including after a failed build.
async function mixedBuilds() {
  const session = standaloneSession(standalone, entry)
  const manifest = join(cwd, 'lib.dx')
  async function verify(plain) {
    const query = plain ? 'module-inputs' : 'build-inputs'
    const {wasm, inputs} = JSON.parse(compileStandalone(standalone, entry, query))
    const layout = sourceLayout(entry)
    const sources = inputs.filter(([, digest]) => digest !== null).map(([path]) => definitionPath(path, layout))
    assert.deepEqual(await session.build(plain), {ok: true, wasm, sources})
  }
  try {
    writeFileSync(manifest, '(library "example")', {flag: 'wx'})
    writeFileSync(entry, '(import leaf) (namespace local (export/fn value [] i32/T 1)) (fn main [] unit/T (leaf/go))')
    writeFileSync(leaf, '(export/fn go [] unit/T ())')
    assert.deepEqual(await session.check(), {ok: true})
    await verify(false)
    await verify(true)
    await verify(false)
    await verify(true)
    // A newly present lockfile invalidates both replies even though every source byte is unchanged.
    const lock = join(cwd, 'dx.lock')
    writeFileSync(lock, 'stale', {flag: 'wx'})
    assert.match((await session.build(true)).diagnostic, /stale dx.lock/)
    unlinkSync(lock)
    await verify(true)
    await verify(false)
    writeFileSync(leaf, '(export/fn go [] unit/T false)')
    assert.equal((await session.build(false)).ok, false)
    writeFileSync(leaf, '(import std/cli) (export/fn go [] unit/T (cli/println "fixed"))')
    await verify(true)
    await verify(false)
    // Moving a dependency later must also move its position in the next validation pass.
    const extra = join(cwd, 'extra.dx')
    writeFileSync(extra, '(export/fn value [] i32/T 1)', {flag: 'wx'})
    const body = '(export/fn answer [] i32/T (extra/value)) (fn main [] unit/T (leaf/go))'
    writeFileSync(entry, '(import extra) (import leaf) ' + body)
    await verify(true)
    writeFileSync(entry, '(import leaf) (import extra) ' + body)
    await verify(true)
    writeFileSync(extra, '(export/fn value [] i32/T 2)')
    await verify(true)
    writeFileSync(leaf, '(export/fn go [] unit/T ())')
    writeFileSync(extra, '(export/fn value [] i32/T 3)')
    await verify(true)
    writeFileSync(entry, '(export/fn answer [] i32/T 42)')
    assert.equal((await session.build(false)).ok, false)
    await verify(true)
    writeFileSync(entry, '(fn main [] unit/T ())')
    await verify(false)
    assert.deepEqual(await session.check(), {ok: true})
    const alias = join(cwd, 'alias.wasm')
    linkSync(manifest, alias)
    const denied = execFileSync(dx, ['build', '--stdio', entry, '-o', alias], {cwd, input: 'build\n'})
    assert.match(JSON.parse(denied).diagnostic, /Invalid output path/)
    assert.equal(readFileSync(alias, 'utf8'), '(library "example")')
  } finally {
    session.close()
    unlinkSync(manifest)
  }
}

// A scalar exchange makes a fresh compilation observable independently of the final bytes.
async function restoredBuild() {
  const manifest = join(cwd, 'lib.dx')
  const lock = join(cwd, 'dx.lock')
  const dep = '(export/fn value [] i32/T 7)'
  const main = '(import leaf) (export/fn answer [] i32/T (+ (compile (+ 20 15)) (leaf/value)))'
  writeFileSync(manifest, '(library "undo")', {flag: 'wx'})
  edit(entry, main)
  edit(leaf, dep)
  const session = compilerSession(compilerArgs(standalone, sourceLayout(entry), 'session',
    ['publish', cwd, join(standard, '..')], {builder: true, scalar: 'session'}), true)
  async function compile(fresh) {
    let frame = await session.exchange('module')
    const requested = typeof frame === 'string' && frame.startsWith('DXSCALAR1 ')
    if (requested) {
      const {answer} = answerScalar(frame, [])
      frame = await session.exchange(JSON.stringify(answer))
    }
    assert.equal(requested, fresh, 'unexpected compile-time evaluation count after an edit')
    return frame
  }
  async function failure(pattern) {
    const reply = JSON.parse(await session.exchange('module'))
    assert.equal(reply.ok, false)
    assert.match(reply.diagnostic, pattern)
  }
  try {
    const first = await compile(true)
    assert.equal(first.ok, true)
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(first.bytes)).exports.answer(), 42)
    edit(leaf, '(export/fn value [] i32/T false)')
    await failure(/leaf.dx.*expects i32\/T, got bool\/T/)
    unlinkSync(leaf)
    await failure(/leaf/)
    edit(leaf, dep)
    writeFileSync(lock, 'stale', {flag: 'wx'})
    await failure(/stale dx.lock/)
    unlinkSync(lock)
    assert.deepEqual(await compile(false), first)
    assert.deepEqual(await compile(false), first)
    edit(leaf, '(export/fn value [] i32/T true)')
    await failure(/leaf.dx.*expects i32\/T, got bool\/T/)
    edit(leaf, dep)
    edit(entry, main.replace('15', '16'))
    const changed = await compile(true)
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(changed.bytes)).exports.answer(), 43)
  } finally {
    await session.finish()
    unlinkSync(manifest)
  }
}

// Shells without a portable session publish through these tools.
// Both must keep the permissions of an output they replace.
function fallbackPermissions() {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const source = join(cwd, 'permission.dx')
  const target = join(cwd, 'permission.wasm')
  writeFileSync(source, '(export/fn f [] i32/T 42)', {flag: 'wx'})
  const app = join(root, 'tests/fixtures/component/motion')
  for (const [tool, args, input] of [
    ['build-session.mjs', [source, target, 'wasm', standalone, '', '', '--module'], 'build\n'],
    ['component.mjs', [standalone, root, join(app, 'motion.dx'), target, 'component', 'motion', '--',
      'dx:motion/simulation@0.1.0', join(root, 'wit/motion/0.1.0')], ''],
  ]) {
    for (const mode of [0o600, 0o755]) {
      writeFileSync(target, '')
      chmodSync(target, mode)
      const result = spawnSync(process.execPath, [join(root, 'tools', tool), ...args], {input, encoding: 'utf8'})
      assert.equal(result.status, 0, result.stderr)
      assert.ok(statSync(target).size, tool + ' ' + result.stdout)
      assert.equal(statSync(target).mode & 0o777, mode, tool)
    }
  }
}

async function buildSessions() {
  if (!installed) fallbackPermissions()
  writeFileSync(entry, '(import leaf) (fn main [] unit/T (leaf/go))')
  const simple = '(export/fn go [] unit/T ())'
  writeFileSync(leaf, simple)
  const proc = spawn(dx, ['build', '--stdio', 'main.dx', '-o', 'session.wasm'],
    {cwd, env, stdio: ['pipe', 'pipe', 'inherit']})
  const closed = once(proc, 'close')
  const lines = protocolLines(proc.stdout)
  async function request(line = 'build') {
    proc.stdin.write(line + '\n')
    return JSON.parse((await lines.next()).value)
  }
  try {
    assert.deepEqual(await request('check'), {ok: false, diagnostic: 'expected build'})
    assert.deepEqual(await request('build\u2029build'), {ok: false, diagnostic: 'expected build'})
    const block = name => writeFileSync(join(cwd, name), '#!/bin/sh\necho blocked\nexit 1\n',
      {flag: 'wx', mode: 0o755})
    block('wasm-tools')
    assert.deepEqual(await request(), {ok: true})
    const first = fresh('wasm')
    assert.deepEqual(readFileSync(output), first)
    // Every successful request must publish the module even if the output changed independently.
    writeFileSync(output, 'replace me')
    assert.deepEqual(await request(), {ok: true})
    assert.deepEqual(readFileSync(output), first)
    writeFileSync(leaf, '(export/fn go [] unit/T 1)')
    const invalid = spawnSync(dx, ['build', entry], {cwd, encoding: 'utf8'})
    const reply = await request()
    assert.equal(invalid.status, 1)
    assert.equal(reply.ok, false)
    assert.ok(invalid.stderr.trimEnd().endsWith(reply.diagnostic), invalid.stderr)
    writeFileSync(leaf, Buffer.from([255]))
    const utf8 = await request()
    {
      assert.equal(utf8.ok, false)
      assert.match(utf8.diagnostic, /leaf\.dx.*invalid UTF-8/)
    }
    unlinkSync(leaf)
    assert.match((await request()).diagnostic, /leaf\.dx/)
    assert.deepEqual(readFileSync(output), first)
    writeFileSync(leaf, '(import std/cli) (export/fn go [] unit/T (cli/println "hello"))')

    assert.deepEqual(await request(), {ok: true})
    const second = fresh('wasm')
    assert.notDeepEqual(second, first)
    assert.deepEqual(readFileSync(output), second)
    writeFileSync(leaf, simple)
    {
      for (const target of [entry, leaf, standalone]) {
        unlinkSync(output)
        linkSync(target, output)
        const denied = await request()
        assert.equal(denied.ok, false)
        assert.match(denied.diagnostic, /Invalid output path/)
        assert.deepEqual(readFileSync(output), readFileSync(target))
      }
      unlinkSync(output)
      symlinkSync(leaf, output)
      assert.match((await request()).diagnostic, /Invalid output path/)
      unlinkSync(output)
    }
    proc.stdin.write('build\nbuild\n')
    for (let i = 0; i < 2; i++) assert.deepEqual(JSON.parse((await lines.next()).value), {ok: true})
    assert.deepEqual(readFileSync(output), first)
  } finally {
    proc.stdin.end()
    assert.deepEqual(await closed, [0, null])
  }
  writeFileSync(leaf, '(import std/cli) (export/fn go [] unit/T (cli/println "hello"))')
  const wat = join(cwd, 'main.wat')
  const reply = execFileSync(dx, ['build', '--stdio', entry, '--format', 'wat'], {cwd, input: 'build\n'})
  assert.deepEqual(JSON.parse(reply), {ok: true})
  assert.deepEqual(readFileSync(wat), fresh('wat'))
  {
    assert.equal(spawnSync(dx, ['build', '--stdio', entry, '-o', standalone], {cwd}).status, 2)
    execFileSync('wasm-tools', ['parse', wat, '-o', output])
    const printed = execFileSync('wasmtime', ['run', '-W', 'gc=y,function-references=y,tail-call=y', output])
    assert.equal(printed.toString(), 'hello\n')
    const failed = execFileSync(dx, ['build', '--stdio', entry, '--format', 'wat'], {cwd, env, input: 'build\n'})
    assert.equal(JSON.parse(failed).ok, false)
    assert.deepEqual(readFileSync(wat), fresh('wat'))
  }
  for (const flags of [[], ['--module']]) {
    assert.equal(spawnSync(dx, ['build', ...flags, '--stdio', entry, '--source-map'], {cwd}).status, 2)
  }
  execFileSync(dx, ['build', '--module', entry, '--source-map'], {cwd})
  assert.equal(JSON.parse(readFileSync(join(cwd, 'main.wasm.map'))).file, 'main.wasm')
  for (const args of [['--format', 'native'], ['-o', entry]]) {
    assert.equal(spawnSync(dx, ['build', '--stdio', entry, ...args], {cwd}).status, 2)
    assert.equal(spawnSync(dx, ['build', '--module', entry, ...args], {cwd}).status, 2)
    assert.equal(spawnSync(dx, ['build', '--module', '--stdio', entry, ...args], {cwd}).status, 2)
  }
  writeFileSync(entry, '(import leaf) (export/fn answer [] i32/T (leaf/value))')
  writeFileSync(leaf, '(export/fn value [] i32/T 42)')
  const build = ['build', '--module', entry]
  execFileSync(dx, [...build, '--format', 'wat'], {cwd})
  execFileSync('wasm-tools', ['parse', wat, '-o', output])
  const answer = () => new WebAssembly.Instance(new WebAssembly.Module(readFileSync(output))).exports.answer()
  assert.equal(answer(), 42)
  writeFileSync(leaf, '(export/fn value [] i32/T 43)')
  execFileSync(dx, [...build, '-o', output], {cwd})
  assert.equal(answer(), 43)
  writeFileSync(leaf, '(export/fn value [] i32/T false)')
  assert.equal(spawnSync(dx, [...build, '-o', output], {cwd}).status, 1)
  assert.equal(answer(), 43)

  const resident = ['build', '--module', '--stdio', entry]
  // Block the fallback only in the native worker so fresh builds remain an independent comparison.
  const residentEnv = {...process.env}
  if (installed) {
    const bin = join(cwd, 'no-node')
    mkdirSync(bin)
    writeFileSync(join(bin, 'node'), '#!/bin/sh\nexit 1\n', {flag: 'wx', mode: 0o755})
    residentEnv.PATH = bin + ':' + process.env.PATH
  }
  const worker = spawn(dx, [...resident, '-o', output], {cwd, env: residentEnv, stdio: ['pipe', 'pipe', 'inherit']})
  const exit = once(worker, 'close')
  const results = protocolLines(worker.stdout)
  async function rebuild() {
    worker.stdin.write('build\n')
    return JSON.parse((await results.next()).value)
  }
  async function verify(value) {
    assert.deepEqual(await rebuild(), {ok: true})
    assert.deepEqual(readFileSync(output), fresh('wasm', '--module'))
    assert.equal(answer(), value)
  }
  try {
    assert.equal((await rebuild()).ok, false)
    assert.equal(answer(), 43)
    // Exercise dependency edits above the ordinary one-million-unit retention limit.
    edit(entry, ';' + 'x'.repeat(1048576) + '\n(import leaf) (export/fn answer [] i32/T (leaf/value))')
    edit(leaf, '(export/fn value [] i32/T 42)')
    await verify(42)
    edit(leaf, '(export/fn value [] i32/T 43)')
    await verify(43)
    edit(leaf, '(export/fn value [] i32/T true)')
    assert.match((await rebuild()).diagnostic, /leaf\.dx:1:27: function result expects i32\/T, got bool\/T/)
    assert.equal(answer(), 43)
    edit(leaf, '(export/fn value [] i32/T 44)')
    await verify(44)
    const stable = join(cwd, 'stable.dx')
    const extra = join(cwd, 'added.dx')
    writeFileSync(stable, '(export/fn value [] i32/T 1)', {flag: 'wx'})
    writeFileSync(extra, '(export/fn value [] i32/T 43)', {flag: 'wx'})
    edit(entry, '(import leaf) (import stable) (export/fn answer [] i32/T (+ (leaf/value) (stable/value)))')
    edit(leaf, '(import added) (export/fn value [] i32/T (added/value))')
    await verify(44)
    edit(leaf, '(export/fn value [] i32/T true)')
    assert.match((await rebuild()).diagnostic, /leaf\.dx:1:27: function result expects i32\/T, got bool\/T/)
    assert.equal(answer(), 44)
    edit(leaf, '(export/fn value [] i32/T 44)')
    await verify(45)
    edit(extra, '(export/fn value [] i32/T 45)')
    edit(leaf, '(import added) (export/fn value [] i32/T (added/value))')
    await verify(46)
    edit(leaf, '(export/fn value [] i32/T 44)')
    writeFileSync(entry, '(import leaf) (export/fn answer [] i32/T (+ 1 (leaf/value)))')
    await verify(45)
    const good = readFileSync(output)
    unlinkSync(leaf)
    assert.equal((await rebuild()).ok, false)
    assert.deepEqual(readFileSync(output), good)
    writeFileSync(leaf, '(export/fn value [] i32/T 45)')
    await verify(46)
    unlinkSync(output)
    linkSync(leaf, output)
    assert.match((await rebuild()).diagnostic, /Invalid output path/)
    assert.equal(readFileSync(output, 'utf8'), '(export/fn value [] i32/T 45)')
    unlinkSync(output)
    await verify(46)
    // A fixed declaration offset must never authorize a changed callback field.
    const job = bound => '(import leaf) (export/fn answer [] i32/T (leaf/value)) ' +
      '(export/fn inspect [(value Job)] i32/T 1) (export/struct Job [(work (-> i32/T' + bound + '))])'
    edit(entry, job(''))
    await verify(45)
    edit(entry, job(' :effects []'))
    assert.match((await rebuild()).diagnostic, /cannot export a function with checked callback fields or payloads/)
    assert.equal(answer(), 45)
    edit(entry, job(''))
    edit(leaf, '(export/fn value [] i32/T 46)')
    await verify(46)
    // Exercise scalar exchanges before a frame that spans multiple pipe buffers.
    const large = '雪\\n'.repeat(40000)
    writeFileSync(entry, '(export/fn answer [] i32/T (compile (+ 40 7))) (export/fn label [] text/T "' + large + '")')
    await verify(47)
    assert.ok(readFileSync(output).length > 131072)
    await verify(47)

    // Queued public requests must stay separate from the private evaluator replies.
    const scalars = operand => '(export/fn answer [] i32/T (compile (i32/div 96 ' + operand + ')))\n' +
      '(export/fn wide [] i64/T (compile (i64/literal "-9007199254740993")))\n' +
      '(export/fn flag [] bool/T (compile (> 21 5)))\n' +
      '(export/fn label [] text/T (compile "雪🌍"))\n' +
      '(export/fn length [] i32/T (text/code-unit-length (label)))'
    const beforeTrap = readFileSync(output)
    writeFileSync(entry, scalars(0))
    worker.stdin.write('build\ncheck\nbuild\n')
    const next = async () => JSON.parse((await results.next()).value)
    const trap = await next()
    assert.equal(trap.ok, false)
    assert.match(trap.diagnostic, /main\.dx:1:\d+: compile-time expression trapped/)
    assert.deepEqual(await next(), {ok: false, diagnostic: 'expected build'})
    assert.deepEqual(await next(), trap)
    assert.deepEqual(readFileSync(output), beforeTrap)
    for (const [source, reason] of [
      ['(fn spin [] i32/T (spin)) (export/fn answer [] i32/T (compile (spin)))', /compile-time fuel exhausted/],
      ['(export/fn label [] text/T (compile (ref/cast text/T (u16-array/repeat 65 129))))', /at most 128 compile-time UTF-16/],
      ['(export/fn label [] text/T (compile (ref/cast text/T (u16-array/repeat 65 5000000))))', /compile-time memory limit exceeded/],
    ]) {
      writeFileSync(entry, source)
      const failed = await rebuild()
      assert.equal(failed.ok, false)
      assert.match(failed.diagnostic, reason)
      assert.deepEqual(readFileSync(output), beforeTrap)
    }
    writeFileSync(entry, scalars(2))
    await verify(48)
    const values = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(output))).exports
    assert.equal(values.wide(), -9007199254740993n)
    assert.equal(values.flag(), 1)
    assert.equal(values.length(), 3)
  } finally {
    worker.stdin.end()
    assert.deepEqual(await exit, [0, null])
  }
  const library = execFileSync(dx, [...resident, '--format', 'wat'], {cwd, input: 'build\n'})
  assert.deepEqual(JSON.parse(library), {ok: true})
  assert.deepEqual(readFileSync(wat), fresh('wat', '--module'))
  await replacedDirectory()
  if (installed) invalidFrames()
  await mixedBuilds()
  await batchBuilds()
  await restoredBuild()
}

try {
  writeFileSync(standalone, readFileSync(seed), {flag: 'wx'})
  if (workerData?.launcher) {
    const {launcher, app, blocked, module, explicit} = workerData
    await libraryBuilds(launcher, app, blocked, module, explicit)
  } else if (workerData?.libraryJobs) await checkoutSessions(false, workerData.libraryJobs)
  else if (process.argv[4] === '--native-check') await checkoutSessions(true, bootstrapJobs(process.argv[5]))
  else if (process.argv[4] === '--native' && process.platform === 'linux' && process.arch === 'x64') {
    // Leave room for the compiler and reference processes in each library check.
    const slots = Math.min(bootstrapJobs(), bootstrapJobs(process.argv[5]))
    const jobs = Math.floor(slots / 3)
    if (jobs >= 2) await runWorkerCheck(import.meta.url, {libraryJobs: jobs}, buildSessions)
    else {
      await buildSessions()
      await checkoutSessions(false)
    }
  } else await buildSessions()
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
