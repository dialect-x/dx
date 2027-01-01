import {byteOptions, inferredByteOptions, byteResults, packedVariants, listExpressions, mapExpressions, memberExpressions, memberImports, nestedMembers, indexedExpressions, indexedImports, nestedSequences, orderedExpressions, orderedImports, nestedEntries, treeExpressions, aggregateExpressions, aggregateImports, recursiveExpressions, linkedExpressions, packedRows, nullableRoots, nullableTrees, setExpressions, nullablePairs, nullableResults, referenceOptions, sequenceExpressions} from './evaluation-sequences.mjs'
import {bootstrapJobs, runPool, runWorker} from './bootstrap-worker.mjs'
import {workerData} from 'node:worker_threads'
import {parseArgs} from 'node:util'
import assert from 'node:assert/strict'
import {execFile, execFileSync, spawn, spawnSync} from 'node:child_process'
import {cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync} from 'node:fs'
import {once} from 'node:events'
import {protocolLines} from '../tools/standalone-session.mjs'
import {workerHeap} from '../tools/standalone.mjs'
import {tmpdir} from 'node:os'
import {join, relative} from 'node:path'
import {fileURLToPath} from 'node:url'

const {values, positionals} = parseArgs({allowPositionals: true, options: {
  jobs: {type: 'string'}, timings: {type: 'boolean'},
}})
const jobs = Number(values.jobs ?? bootstrapJobs())
assert.ok(Number.isSafeInteger(jobs) && jobs > 0, '--jobs requires a positive integer')
const comparisonJobs = Math.min(2, jobs)

const root = fileURLToPath(new URL('../', import.meta.url))
const cwd = mkdtempSync(join(tmpdir(), 'dx test host '))
const compiler = process.env.DX_COMPILER
const cache = join(cwd, 'cache')
// WASI warnings include a process ID that differs between the reference and fallback.
const env = {...process.env, DX_CACHE_DIR: cache, NODE_NO_WARNINGS: '1'}
delete env.DX_COMPILER
const bin = join(cwd, 'bin')
const blocked = {...env, PATH: bin + ':' + env.PATH}
const file = 'value.test.dx'
const entry = join(cwd, file)
const dependency = join(cwd, 'leaf.dx')
const checkout = workerData?.checkout ?? cwd
const launcher = join(checkout, 'dx')
const host = join(checkout, 'lib/test-host')

// A fresh reference reads the same sources but uses its own suite cache.
async function compareInput(directory, input, status, ...args) {
  function run(command, argv, environment) {
    return new Promise((resolve, reject) => {
      const child = execFile(command, argv, {cwd: directory, env: environment, encoding: 'utf8'}, (error, stdout, stderr) => {
        if (error && error.code !== 1) reject(error)
        else resolve({status: error?.code ?? 0, stdout, stderr})
      })
      child.stdin.end(input)
    })
  }
  let expected, automatic, explicit
  // Keep the two installed commands in order so the second sees the first one's cache.
  await runPool([
    async () => { expected = await run(process.execPath, [join(root, 'tools/test.mjs'), '--compiler', compiler, ...args], env) },
    async () => {
      automatic = await run(launcher, ['test', ...args], blocked)
      explicit = await run(launcher, ['test', '--compiler', compiler, ...args], blocked)
    },
  ], comparisonJobs, run => run())
  assert.equal(expected.status, status, expected.stdout + expected.stderr)
  assert.deepEqual(automatic, expected)
  assert.deepEqual(explicit, expected)
  return expected
}

function compareAt(directory, status, ...args) {
  return compareInput(directory, undefined, status, ...args)
}

function compare(status, ...options) {
  return compareAt(cwd, status, ...options, file)
}

async function sourceExamples() {
  const directory = mkdtempSync(join(cwd, 'examples '))
  const name = 'documented.dx'
  const path = join(directory, name)
  const lines = [
    '; @module', '; @example', '; ~~~dx', '; (test "header λ" (answer))', '; ~~~', '',
    '; @example', '; ~~~dx', '; (test "detached" missing)', '; ~~~', '',
    '; Summary.', '; ~~~dx', '; (test "unmarked" missing)', '; ~~~',
    '; @example', '; ~~~dx', '; (test "marked" (answer))', '; ~~~',
    '(fn answer [] bool/T true)', '(test "ordinary" true)'
  ]
  writeFileSync(path, lines.join('\n'), {flag: 'wx'})
  for (const ending of ['\n', '\r\n', '\r']) {
    writeFileSync(path, lines.join(ending))
    await compareAt(directory, 0, '--list', name)
    await compareAt(directory, 0, name)
  }
  await compareAt(directory, 0, '--filter', 'marked', name)
  await compareAt(directory, 1, '--filter', 'detached', name)
  await compareAt(directory, 0, '--list', '--filter', 'marked', name)
  await compareAt(directory, 1, '--list', '--filter', 'detached', name)
  writeFileSync(path, lines.join('\n').replace('"marked" (answer)', '"marked" missing'))
  utimesSync(path, 1, 1)
  await compareAt(directory, 1, '--list', name)
  await compareAt(directory, 1, '--filter', 'ordinary', name)
  writeFileSync(path, '(test "ordinary" true)\n; prose @example\n; ~~~dx\n; (test "bad" missing)\n; ~~~\n(export/fn value [] bool/T true)')
  await compareAt(directory, 0, '--list', name)
  writeFileSync(path, '(export/fn value [] text/T "@example")\n(test "ordinary" true)')
  await compareAt(directory, 0, '--list', name)
  await compareAt(directory, 0, name)

  const helper = join(directory, 'leaf.dx')
  const module = 'example.test.dx'
  const example = join(directory, module)
  const source = ['(import leaf)', '; @example', '; ~~~dx', '; (test "computed"',
    ';   (= (compile (leaf/value)) 42))', '; ~~~', '(export/fn value [] i32/T 42)', '(test "plain" true)'].join('\r\n')
  writeFileSync(helper, '(export/fn value [] i32/T 42)', {flag: 'wx'})
  writeFileSync(example, source, {flag: 'wx'})
  await compareAt(directory, 0, module)
  await compareAt(directory, 0, '.')
  writeFileSync(helper, '(export/fn value [] i32/T 41)')
  utimesSync(helper, 1, 1)
  await compareAt(directory, 1, module)
  await compareAt(directory, 1, '--jobs', '2', name, module)
  writeFileSync(example, source.replace('42))', '41))'))
  utimesSync(example, 1, 1)
  await compareAt(directory, 0, module)
  await compareAt(directory, 0, '--jobs', '1', '.')
  writeFileSync(example, source.replace('42))', 'missing))'))
  utimesSync(example, 1, 1)
  await compareAt(directory, 1, module)

  const suite = relative(cwd, example)
  const ordinary = '(test "ordinary" true)'
  change(example, ordinary)
  await resident([], blocked, async check => {
    await check(0)
    change(example, source)
    const listing = await check(0, 'list')
    assert.match(listing.stdout, /computed/)
    await check(1)
    change(example, '\r\n' + source)
    await check(1)
    await check(0, 'list')
    change(helper, '(export/fn value [] i32/T 42)')
    await check(0)
    change(example, source.replace('42))', 'missing))'))
    await check(1, 'list')
    await check(1)
    change(example, source.replace('@example', 'prose @example'))
    await check(0, 'list')
    await check(0)
    change(example, ordinary)
    await check(0)
  }, suite)
  change(example, source)
  const selected = ['--filter', 'computed']
  await resident(selected, blocked, async check => { await check(0) }, suite)
  await resident(selected, blocked, async check => {
    await check(0)
    change(example, ordinary)
    await check(1)
    change(example, source)
    await check(0)
  }, suite)
  change(example, source.replace('42))', '41))'))
  await resident(selected, blocked, async check => { await check(1) }, suite)
  writeFileSync(join(directory, 'lib.dx'), '(library "examples")', {flag: 'wx'})
  await compareAt(directory, 1, '--filter', 'computed', '.')
  change(example, source)
  await compareAt(directory, 0, '--filter', 'computed', '.')
  change(path, lines.join('\n'))
  await resident([], blocked, async check => {
    await check(0, 'list')
    await check(0)
    change(path, lines.join('\r').replace('bool/T true', 'bool/T false'))
    await check(1)
  }, relative(cwd, path))
}

async function mixedInputs() {
  const project = mkdtempSync(join(cwd, 'mixed '))
  const page = 'docs/guide.MD'
  const module = 'sample.dx'
  const create = (file, source) => writeFileSync(join(project, file), source, {flag: 'wx'})
  mkdirSync(join(project, 'docs'))
  create('docs/leaf.dx', '(export/fn page [] bool/T true)')
  create('leaf.dx', '(export/fn sample [] bool/T true)')
  create(page, '~~~dx\n(import leaf)\n(test "page" (leaf/page))\n~~~\n')
  create(module, '(import leaf)\n; @example\n; ~~~dx\n; (test "example" (leaf/sample))\n; ~~~\n(export/fn value [] bool/T true)\n(test "ordinary" true)')
  create('empty.md', 'No tests here.')
  create('broken.dx', '(test "broken" missing)')
  const list = (status, ...args) => compareAt(project, status, '--list', ...args)
  await list(0, '--jobs', '1', page, module, './' + page)
  await list(0, '--jobs', '2', module, page, './' + module)
  await list(0, '--filter', 'example', page, module)
  await list(0, '--filter', 'page', module, page)
  await list(1, '--filter', 'absent', page, module)
  await list(0, 'empty.md', module)
  await list(1, 'broken.dx', page)
  await list(1, page, 'broken.dx')
  const run = (status, ...args) => compareAt(project, status, ...args)
  create('plain.dx', '(test "plain" true)')
  const folder = join(cache, 'dx-test-v1')
  mkdirSync(folder, {recursive: true})
  const prior = new Set(readdirSync(folder))
  await run(0, '--jobs', '1', page, module, 'plain.dx', './' + page)
  const fresh = readdirSync(folder).filter(name => name.endsWith('.wasm') && !prior.has(name))
  assert.equal(fresh.length, 3)
  const identities = () => fresh.map(name => statSync(join(folder, name)).ino)
  const first = identities()
  await run(0, '--jobs', '2', module, page, 'plain.dx', './' + module)
  assert.deepEqual(identities(), first)
  const alternate = join(project, 'selected.wasm')
  const bytes = readFileSync(compiler)
  create('selected.wasm', bytes)
  const explicit = join(cache, 'explicit', 'dx-test-v1', fresh[0])
  const chosen = (environment, ...args) => {
    const result = spawnSync(launcher, ['test', ...args, page, module, 'plain.dx'],
      {cwd: project, env: environment, encoding: 'utf8'})
    assert.equal(result.status, 0, result.stderr)
    return result.stdout
  }
  const selected = {...blocked, DX_COMPILER: alternate}
  const output = chosen(blocked, '--compiler', alternate)
  const saved = statSync(explicit).ino
  assert.equal(chosen(selected), output)
  assert.equal(statSync(explicit).ino, saved)
  assert.equal(chosen(selected, '--list'), chosen(blocked, '--compiler', alternate, '--list'))
  writeFileSync(alternate, Buffer.concat([bytes, Buffer.of(0, 1, 0)]))
  utimesSync(alternate, 1, 1)
  assert.equal(chosen(selected), output)
  assert.notEqual(statSync(explicit).ino, saved)
  assert.deepEqual(identities(), first)
  await run(0, '--filter', 'example', page, module)
  await run(0, '--filter', 'page', module, page)
  await run(1, '--filter', 'absent', page, module)
  await run(0, 'empty.md', module)
  await run(1, 'broken.dx', page)
  await run(1, page, 'broken.dx')
  create('failure.dx', '(test "failure" false)')
  await run(1, 'failure.dx', page, module)
  writeFileSync(join(project, 'leaf.dx'), '(export/fn sample [] bool/T false)')
  utimesSync(join(project, 'leaf.dx'), 1, 1)
  await run(1, page, module)
  create('errors.md', '~~~dx\n(test "bad" missing)\n~~~\n~~~dx\n(test "bad2" missing)\n~~~\n')
  await run(1, 'broken.dx', 'errors.md', page, module)
  mkdirSync(join(project, 'docs/nested.md'))
  create('docs/nested.md/one.test.dx', '(test "nested" true)')
  create('docs/two.test.dx', '(import leaf)\n(test "sibling" (leaf/page))')
  create('docs/implicit.md', '~~~dx\n(test "ignored" missing)\n~~~\n')
  create('docs/ignored.dx', '(test "also ignored" missing)')
  for (const check of [list, run]) {
    await check(0, '--jobs', '1', 'docs', page, 'docs/nested.md', './docs/two.test.dx')
    await check(0, '--jobs', '3', page, 'docs/two.test.dx', 'docs/', './' + page)
    await check(0, '--filter', 'nested', 'empty.md', 'docs/nested.md')
    await check(1, '--filter', 'absent', 'docs', page)
  }
  create('docs/bad.test.dx', '(test "invalid" missing)')
  await list(1, 'errors.md', 'docs')
  await run(1, 'docs', 'errors.md')
  create('foreign.dx', '(export/import/fn read "extra" "read" [] bool/T)\n(test "foreign" (read))')
  await run(1, page, 'foreign.dx')
  create('docs/nested.md/foreign.test.dx', readFileSync(join(project, 'foreign.dx')))
  await run(1, page, 'docs/nested.md')
}

async function checkoutPages() {
  const page = 'guide.md'
  const path = join(cwd, page)
  const fence = '~~~dx\n(test "first" true)\n~~~\n'
  writeFileSync(path, fence, {flag: 'wx'})
  await compareAt(cwd, 0, page)
  await compareAt(cwd, 0, page)
  writeFileSync(path, fence + fence.replace('first', 'second'))
  await compareAt(cwd, 0, '--list', page)
  await compareAt(cwd, 0, '--filter', 'second', page)
  await compareAt(cwd, 0, '--jobs', '2', page)
  await compareAt(cwd, 1, '--list', '--filter', 'absent', page)
  const folder = 'more pages'
  const other = folder + '/other.MD'
  const empty = folder + '/empty.md'
  mkdirSync(join(cwd, folder))
  writeFileSync(join(cwd, folder, 'helper.dx'), '(export/fn value [] bool/T true)', {flag: 'wx'})
  writeFileSync(join(cwd, other), '~~~dx\n(import helper)\n(test "猫" (helper/value))\n~~~\n', {flag: 'wx'})
  writeFileSync(join(cwd, empty), '', {flag: 'wx'})
  await compareAt(cwd, 0, '--list', '--jobs', '2', page, other, './' + page, empty)
  await compareAt(cwd, 0, '--list', '--jobs', '1', '--filter', '猫', page, empty, other)
  await compareAt(cwd, 1, '--list', '--filter', 'absent', other, page)
  await compareAt(cwd, 1, '--list', empty, './' + empty)
  await compareAt(cwd, 0, '--jobs', '2', page, other, './' + page, empty)
  await compareAt(cwd, 0, '--jobs', '1', '--filter', '猫', page, empty, other)
  await compareAt(cwd, 1, '--filter', 'absent', other, page)
  await compareAt(cwd, 1, empty, './' + empty)
  const helper = join(cwd, folder, 'helper.dx')
  writeFileSync(helper, '(export/fn value [] bool/T false)')
  utimesSync(helper, 1, 1)
  await compareAt(cwd, 1, page, other)
  writeFileSync(helper, '(export/fn value [] bool/T true)')
  writeFileSync(join(cwd, empty), fence.replace('true', 'missing') + fence)
  await compareAt(cwd, 1, '--list', other, empty, page)
  await compareAt(cwd, 1, '--list', '--filter', 'absent', empty, page)
  await compareAt(cwd, 1, other, empty, page)
  await compareAt(cwd, 1, '--filter', 'absent', empty, page)
  writeFileSync(join(cwd, empty), '~~~dx\n(test "wrap" [seed] (= seed 2147483647))\n~~~\n')
  await compareAt(cwd, 1, '--cases', '2', '--seed', '2147483647', page, empty)
  await compareAt(cwd, 0, '--cases', '1', '--seed', '2147483647', page, empty)
  // A missing host import on the last page leaves earlier results intact.
  writeFileSync(join(cwd, empty), '~~~dx\n(export/import/fn read "extra" "read" [] bool/T)\n(test "foreign" (read))\n~~~\n')
  const general = await compareAt(cwd, 1, page, empty)
  assert.match(general.stderr, /Missing test host function "extra" "read"/)
  assert.equal(general.stdout.match(/ok guide\.md · first/g)?.length, 1)
  await compareAt(cwd, 0, '--filter', 'first', page, empty)
  const run = (environment, ...args) =>
    spawnSync(launcher, ['test', ...args, page], {cwd, env: environment, encoding: 'utf8'})
  const lookup = join(cwd, 'compiler/lookup.dx')
  const source = readFileSync(lookup, 'utf8')
  writeFileSync(lookup, source.replace('No tests match ', 'No page tests match '))
  utimesSync(lookup, 1, 1)
  const edited = run(blocked, '--list', '--filter', 'absent')
  assert.equal(edited.status, 1, edited.stderr)
  assert.equal(edited.stderr, 'No page tests match "absent"\n')
  // Only filtered compiler suites using the edited command pay for a fresh engine image.
  const engines = mkdtempSync(join(cwd, 'engine '))
  const trace = join(engines, 'calls')
  writeFileSync(join(engines, 'wasmtime'), `#!/bin/sh
case "$*" in */session-line.wasm) echo portable >>"$TRACE" ;; esac
case " $* " in *" --test-block tests "*) printf '%s\\n' "$*" >>"$TRACE" ;; esac
PATH="$ENGINE_PATH" exec wasmtime "$@"
`, {flag: 'wx', mode: 0o755})
  const observed = {...blocked, PATH: engines + ':' + blocked.PATH, ENGINE_PATH: blocked.PATH, TRACE: trace}
  const focused = (path, ...args) => {
    writeFileSync(trace, '')
    const child = spawnSync(launcher, ['test', ...args, '--filter', 'focus', path],
      {cwd, env: observed, encoding: 'utf8'})
    assert.equal(child.status, 0, child.stderr)
    const calls = readFileSync(trace, 'utf8')
    assert.match(calls, /--test-block tests /)
    if (!args.length) {
      // Compare the complete captured list with one independent pass in compiler input order.
      const folder = join(cache, 'dx-run-v1')
      const key = readFileSync(join(folder, 'lookup.dx.key'), 'utf8').split(' ')[0]
      const deps = readFileSync(join(folder, key + '.inputs'), 'utf8').trimEnd().split('\n').slice(1)
      const inputs = [join(cwd, 'lib/dx.wasm'), lookup,
        ...deps.map(name => join(cwd, name.startsWith('std/') ? '' : 'compiler', name))]
      const digests = execFileSync('sha256sum', inputs, {encoding: 'utf8'}).trimEnd()
      assert.ok(calls.includes(' ' + digests + ' ' + path + ' focus\n'))
    }
    return calls.includes('-O opt-level=0 ')
  }
  for (const path of ['compiler/focused.test.dx', 'focused.test.dx']) {
    writeFileSync(join(cwd, path), '(test "focus" true)', {flag: 'wx'})
    assert.equal(focused(path), path.startsWith('compiler/'))
    assert.equal(focused(path, '--compiler', compiler), false)
  }
  writeFileSync(lookup, source)
  await compareAt(cwd, 1, '--list', '--filter', 'absent', page)

  // A stale installation can run the page with private helpers while evaluation checks the host separately.
  const report = await compareAt(cwd, 0, page)
  const listing = await compareAt(cwd, 0, '--list', page)
  for (const name of ['tools/test-files.dx', 'lib/test-record.wasm', 'tools/test-host.c', 'lib/test-host']) {
    const helper = join(cwd, name)
    const original = readFileSync(helper)
    const changed = Buffer.concat([original, Buffer.from('\n')])
    writeFileSync(helper, changed)
    utimesSync(helper, 1, 1)
    const checkPage = (expected, environment, ...args) => {
      const {status, stdout, stderr} = run(environment, ...args)
      assert.deepEqual({status, stdout, stderr}, expected, name)
    }
    checkPage(report, blocked)
    checkPage(report, blocked, '--compiler', compiler)
    checkPage(listing, {...blocked, DX_COMPILER: compiler}, '--list')
    if (name === 'tools/test-files.dx') checkPage(report, env)
    assert.deepEqual(readFileSync(helper), changed, name)
    // Only a stale native host needs the portable line reader, even with Node unavailable.
    writeFileSync(trace, '')
    const evaluation = spawnSync(launcher, ['eval', '--stdio'], {cwd, env: observed, input: '42\n43', encoding: 'utf8'})
    assert.equal(evaluation.status, 0, evaluation.stderr)
    assert.equal(evaluation.stdout, '{"ok":true,"type":"i32/T","value":"42"}\n{"ok":true,"type":"i32/T","value":"43"}\n')
    const stale = name === 'tools/test-host.c' || name === 'lib/test-host'
    assert.equal(readFileSync(trace, 'utf8'), stale ? 'portable\n' : '', name)
    writeFileSync(helper, original)
  }
}

async function unsaved() {
  const project = mkdtempSync(join(cwd, 'unsaved '))
  const dir = 'nested dir'
  const name = dir + '/draft.test.dx'
  const named = ['--stdin-file', name]
  const saved = '(test "on disk" true)'
  mkdirSync(join(project, dir))
  writeFileSync(join(project, dir, 'leaf.dx'), '(export/fn value [] i32/T 42)', {flag: 'wx'})
  writeFileSync(join(project, name), saved, {flag: 'wx'})
  await compareAt(project, 0, name)
  const records = join(cache, 'dx-test-v1')
  const snapshot = () => readdirSync(records).sort().map(path => [path, readFileSync(join(records, path))])
  const before = snapshot()
  const run = (source, status, ...args) => compareInput(project, source, status, ...args)
  const source = '(import leaf)\n(test "pick λ" (= (compile (leaf/value)) 42))\n(test "skip" false)'
  await run(source, 0, '--filter', 'pick', ...named)
  await run(source, 0, '--workspace', dir, '--filter', 'pick', '-')
  await run('(test "wrap" [seed] (= -1 seed))', 1, '--cases', '2', '--seed', '-1', '-')
  await run('(test "trap" (trap))', 1, ...named)
  await run('(test "bad" (= 1 (compile (i32/div 1 0))))', 1, '-')
  await run('(test "bad" missing)', 1, ...named)
  await run(saved, 1, '--filter', 'absent', '-')
  await run('', 1, '-')
  await run(Buffer.of(0xff), 1, ...named)
  await run('(test "recovered" true)', 0, '-')
  assert.equal(readFileSync(join(project, name), 'utf8'), saved)
  assert.deepEqual(snapshot(), before)
  await compareAt(project, 0, name)
}

async function discovery() {
  const project = mkdtempSync(join(cwd, 'loose project '))
  const list = (status, ...args) => compareAt(project, status, '--list', ...args)
  const add = (name, source) => writeFileSync(join(project, name), source, {flag: 'wx'})
  for (const name of ['empty', 'a dir', '.hidden', 'node_modules', '_build']) mkdirSync(join(project, name))
  for (const name of ['.hidden', 'node_modules', '_build']) add(name + '/bad.test.dx', '(test "ignored" missing)')
  add('.bad.test.dx', '(test "hidden" missing)')
  add('explicit.dx', '(test "explicit" true)')
  add('last.test.dx', '(test "last" false)')
  add('a dir/leaf.dx', '(export/fn value [] i32/T 42)')
  add('a dir/first.test.dx', '(import leaf)\n(test "match λ" (= 42 (leaf/value)))\n(test "other" true)')
  symlinkSync('a dir', join(project, 'alias'))
  symlinkSync('last.test.dx', join(project, 'alias.test.dx'))
  const all = (await list(0)).stdout
  assert.equal((await list(0, '--jobs', '1', '--seed', '-2', '--cases', '1', '.')).stdout, all)
  assert.equal((await list(0, './last.test.dx')).stdout, './last.test.dx:1:14 last\n')
  assert.equal(all, 'a dir/first.test.dx:2:17 match λ\na dir/first.test.dx:3:15 other\nlast.test.dx:1:14 last\n')
  assert.equal((await list(0, '--filter', 'match λ', 'empty', '.')).stdout, all.split('\n')[0] + '\n')
  assert.equal((await list(0, 'explicit.dx', 'a dir', '.', './last.test.dx')).stdout,
    'explicit.dx:1:18 explicit\n' + all.replace('last.test.dx', './last.test.dx'))
  assert.equal((await list(1, 'empty')).stderr, 'No tests found\n')
  assert.equal((await list(1, '--filter', 'absent "λ"', '.')).stderr, 'No tests match "absent \\"λ\\""\n')
  // A broken file must not hide successful suites on either side of it.
  add('broken.test.dx', '(test "broken" missing)')
  const mixed = await list(1, '--jobs', '1', '.')
  assert.equal(mixed.stdout, all)
  assert.match(mixed.stderr, /broken\.test\.dx/)
  add('invalid.test.dx', Buffer.from([0xff]))
  assert.match((await list(1, '--filter', 'other', '.')).stderr, /invalid UTF-8/)
}

// Count individual preparations to distinguish a batch hit from per-file verification.
function looseBatches() {
  const project = mkdtempSync(join(cwd, 'loose batches '))
  const trace = join(project, 'workers')
  const storage = join(project, 'cache')
  const env = {...blocked, PATH: project + ':' + blocked.PATH, DX_CACHE_DIR: storage, TRACE: trace, ENGINE_PATH: process.env.PATH}
  writeFileSync(join(project, 'mktemp'), `#!/bin/sh
case "$*" in
  *"/.suite-"*) echo worker >> "$TRACE" ;;
esac
PATH="$ENGINE_PATH" exec mktemp "$@"
`, {flag: 'wx', mode: 0o755})
  writeFileSync(join(project, 'wasmtime'), `#!/bin/sh
case " $* " in
  *" --selected "*) echo selection >> "$TRACE.plan" ;;
  *" --local-suites "*) echo reader >> "$TRACE.reader" ;;
esac
PATH="$ENGINE_PATH" exec wasmtime "$@"
`, {flag: 'wx', mode: 0o755})
  const inputs = ['a dir', 'b dir']
  for (const [i, name] of inputs.entries()) {
    const path = join(project, name)
    mkdirSync(path)
    writeFileSync(join(path, 'leaf.dx'), '(export/fn value [] i32/T ' + i + ')', {flag: 'wx'})
    writeFileSync(join(path, 'value.test.dx'), '(import leaf)\n(test "pick λ" (= ' + i +
      ' (leaf/value)))\n(test "seed" [seed] (! (= seed 8)))', {flag: 'wx'})
  }
  const run = (status, count, ...args) => {
    const options = ['--compiler', compiler, ...args, ...inputs]
    const expected = spawnSync(process.execPath, [join(root, 'tools/test.mjs'), ...options],
      {cwd: project, env: {...env, PATH: process.env.PATH, DX_CACHE_DIR: join(project, 'reference')}, encoding: 'utf8'})
    assert.equal(expected.status, status, expected.stdout + expected.stderr)
    writeFileSync(trace, '')
    writeFileSync(trace + '.plan', '')
    writeFileSync(trace + '.reader', '')
    const got = spawnSync(launcher, ['test', ...options], {cwd: project, env, encoding: 'utf8'})
    assert.equal(got.status, status, got.stdout + got.stderr)
    assert.equal(got.stdout, expected.stdout)
    assert.equal(got.stderr, expected.stderr)
    if (count !== null) assert.equal(readFileSync(trace, 'utf8'), 'worker\n'.repeat(count))
    if (count === 0) assert.equal(readFileSync(trace + '.plan', 'utf8'), '')
    if (count === 0 || count === 1) assert.equal(readFileSync(trace + '.reader', 'utf8'), 'reader\n')
  }
  const once = ['--seed', '7', '--cases', '1']
  run(0, 2, ...once)
  run(1, 0, '--seed', '7', '--cases', '2')
  run(0, 0, ...once)
  const modules = join(storage, 'dx-test-v1')
  const file = join(modules, readdirSync(modules).find(name => name.endsWith('.wasm')))
  const original = readFileSync(file)
  const corrupt = Buffer.from(original)
  corrupt[corrupt.length - 1] ^= 1
  writeFileSync(file, corrupt)
  run(0, 1, ...once)
  assert.deepEqual(readFileSync(file), original)
  for (const count of [2, 0]) {
    run(0, count, '--filter', 'pick λ')
    run(0, count, '--filter', 'seed', ...once)
  }
  const leaf = join(project, inputs[1], 'leaf.dx')
  change(leaf, '(export/fn value [] i32/T 0)')
  run(1, 1, ...once)
  run(1, 0, ...once)
  change(leaf, '(export/fn value [] i32/T 1)')
  run(0, 1, ...once)
  const manifest = join(project, inputs[1], 'lib.dx')
  writeFileSync(manifest, '(', {flag: 'wx'})
  run(1, 1, ...once)
  rmSync(manifest)
  run(0, 0, ...once)
  run(0, 0, ...once, 'b dir/value.test.dx', './b dir/value.test.dx')
  // If the first suite no longer matches, the second suite moves to the first slot.
  const first = join(project, inputs[0], 'value.test.dx')
  const source = readFileSync(first, 'utf8')
  change(first, source.replace('pick λ', 'other'))
  run(0, null, '--filter', 'pick λ')
  change(first, source)
  // A filter absent from the first suite's slots can go straight to name selection.
  const second = join(project, inputs[1], 'value.test.dx')
  change(second, readFileSync(second, 'utf8') + '\n(test "unique δ" true)')
  for (let i = 0; i < 2; i++) {
    run(0, null, '--filter', 'unique δ')
    assert.equal(readFileSync(trace + '.reader', 'utf8'), '')
    assert.match(readFileSync(trace + '.plan', 'utf8'), /selection/)
  }
  // The skipped file must still contribute any diagnostics and newly selected tests.
  change(first, '(test "other" bogus)')
  run(1, null, '--filter', 'unique δ')
  change(first, source + '\n(test "unique δ" false)')
  run(1, null, '--filter', 'unique δ')
  change(first, source)
  // A focused empty module must still produce the aggregate empty selection diagnostic.
  for (const name of inputs) {
    const got = spawnSync(launcher, ['test', '--compiler', compiler, '--filter', 'absent', join(name, 'value.test.dx')],
      {cwd: project, env, encoding: 'utf8'})
    assert.equal(got.status, 1, got.stdout + got.stderr)
  }
  run(1, null, '--filter', 'absent')
}

async function filteredDiscovery() {
  const project = mkdtempSync(join(cwd, 'filtered project '))
  const add = (name, source) => writeFileSync(join(project, name), source, {flag: 'wx'})
  const run = (status, ...args) => compareAt(project, status, '--filter', 'pick', ...args)
  mkdirSync(join(project, 'z lib'))
  add('explicit.dx', '(test "pick explicit" true)')
  add('a.test.dx', '(test "pick first" (= 42 (compile (+ 1 (compile 41))))) (test "excluded" false)')
  add('b.test.dx', '(test "other" false)')
  add('z lib/lib.dx', '(library "sample")')
  add('z lib/leaf.dx', '(export/fn value [] i32/T 8)')
  add('z lib/property.test.dx', '(import leaf)\n(test "pick seed" [seed] (! (= seed (compile (leaf/value)))))')
  const all = await compareAt(project, 1, '--seed', '5', '--cases', '2')
  assert.match(all.stdout, /2 passed, 2 failed, 0 file errors/)
  assert.match(all.stderr, /FAIL excluded[\s\S]*FAIL other/)
  assert.equal((await compareAt(project, 1, '--jobs', '1', '--seed', '5', '--cases', '2', '.')).stdout, all.stdout)
  const first = join(project, 'a.test.dx')
  const original = readFileSync(first, 'utf8')
  writeFileSync(first, original.replace('compile 41', 'compile 40'))
  utimesSync(first, 1, 1)
  assert.match((await compareAt(project, 1, '--seed', '5', '--cases', '2')).stderr, /FAIL pick first/)
  writeFileSync(first, original)
  const cold = await run(0, '--seed', '5', '--cases', '2')
  assert.match(cold.stdout, /pick first[\s\S]*pick seed \(2 cases\)\n2 passed, 0 failed, 0 file errors/)
  const leaf = join(project, 'z lib/leaf.dx')
  change(leaf, '(export/fn value [] i32/T 6)')
  assert.match((await run(1, '--seed', '5', '--cases', '2')).stderr, /FAIL pick seed[\s\S]*case 2 of 2/)
  change(leaf, '(export/fn value [] i32/T (i32/div 1 0))')
  const trapped = await run(1, '--seed', '5', '--cases', '2')
  assert.match(trapped.stdout, /1 passed, 0 failed, 1 file error/)
  assert.match(trapped.stderr, /property\.test\.dx:2:.*compile-time expression trapped/)
  await run(1, 'z lib')
  change(first, original.replace('compile 41', 'compile (i32/div 1 0)'))
  const errors = await run(1, '--jobs', '2')
  assert.match(errors.stderr, /a\.test\.dx[\s\S]*property\.test\.dx/)
  change(first, original)
  change(leaf, '(export/fn value [] i32/T 8)')
  const warm = await run(0, '--seed', '5', '--cases', '2', 'explicit.dx', '.', './a.test.dx', 'z lib')
  assert.match(warm.stdout, /pick explicit\nok \.\/a\.test\.dx[\s\S]*3 passed, 0 failed, 0 file errors/)
  assert.equal((await compareAt(project, 1, '--filter', 'absent')).stderr, 'No tests match "absent"\n')
  // A later guest requiring WASI must print its output exactly once.
  add('z lib/z.test.dx', '(import std/cli) (test "pick guest" (do (cli/println "one marker") true))')
  const redirected = spawnSync(launcher, ['test', '--filter', 'pick', '--seed', '5', '--cases', '2'],
    {cwd: project, env, encoding: 'utf8'})
  assert.equal(redirected.status, 0, redirected.stdout + redirected.stderr)
  for (const marker of ['pick first', 'pick seed', 'one marker']) {
    assert.equal(redirected.stdout.split(marker).length, 2, redirected.stdout)
  }
  rmSync(join(project, 'z lib/z.test.dx'))
  // A backdated edit in a skipped suite still reports its error before the next failure.
  const skipped = join(project, 'b.test.dx')
  writeFileSync(skipped, '(test "other" bogus)')
  utimesSync(skipped, 1, 1)
  assert.match((await compareAt(project, 1, '--filter', 'absent')).stderr, /b\.test\.dx/)
  const mixed = await run(1, '--jobs', '1', '--seed', '7', '--cases', '3')
  assert.match(mixed.stdout, /1 passed, 1 failed, 1 file error\n$/)
  assert.match(mixed.stderr, /b\.test\.dx[\s\S]*FAIL pick seed[\s\S]*case 2 of 3, replay with --seed 8 --cases 1/)
}

// Broad compilation can reuse the discovery heap while an isolated edit keeps its focused heap.
function batchCompilation(project, files, trace, env, initial) {
  const library = join(project, 'batch')
  mkdirSync(library)
  writeFileSync(join(library, 'lib.dx'), '(library "batch")', {flag: 'wx'})
  writeFileSync(join(library, 'sample.test.dx'), '(test "library" true)', {flag: 'wx'})
  const sibling = join(project, 'sibling.dx')
  const consumers = files.slice(4, 8)
  writeFileSync(sibling, '(export/fn answer [] i32/T 42)', {flag: 'wx'})
  for (const name of consumers) {
    const file = join(project, name)
    assert.equal(readFileSync(file, 'utf8'), '(test "range" true)')
    writeFileSync(file, '(import sibling) (test "range" (> (sibling/answer) 0))')
  }
  const edited = join(project, files[1])
  utimesSync(edited, 1, 1)
  const builds = (jobs = '3') => {
    writeFileSync(trace + '.single', '')
    writeFileSync(trace + '.build', '')
    writeFileSync(trace + '.images', '')
    writeFileSync(trace + '.readers', '')
    const got = spawnSync(launcher, ['test', '--compiler', compiler, '--jobs', jobs, ...files,
      'batch/sample.test.dx', './batch/sample.test.dx'],
      {cwd: project, env, encoding: 'utf8'})
    assert.equal(got.status, 0, got.stdout + got.stderr)
    assert.match(got.stdout, /36 passed, 0 failed, 0 file errors/)
    assert.match(got.stdout, /^ok \.\/batch\/sample\.test\.dx · library$/m)
    if (readFileSync(edited, 'utf8').includes('edits')) assert.match(got.stdout, /range 01\.test\.dx · edits/)
    return readFileSync(trace + '.build', 'utf8').trim().split('\n').filter(Boolean)
  }
  const compiled = builds()
  const groups = compiled.filter(line => line.includes(' --table --siblings '))
  const loose = compiled.filter(line => !line.includes(' --library '))
  // Only the slot changed after compilation needs an individual retry.
  for (const file of files) {
    const expected = groups.length && file === files[2] ? 2 : 1
    assert.equal(loose.filter(line => line.includes(file)).length, expected, file)
  }
  assert.equal(compiled.length, loose.length + 1)
  if (groups.length) {
    assert.equal(groups.length, 8)
    assert.equal(loose.length, 12)
    assert.ok(groups.every(line => !line.includes(files[17])))
  }
  // Every loose compiler must read discovery's private image, including paths containing spaces.
  const images = readFileSync(trace + '.images', 'utf8').trimEnd().split('\n')
  assert.equal(images.length, loose.length)
  assert.equal(new Set(images).size, 1)
  assert.notEqual(images[0], compiler)
  assert.equal(existsSync(images[0]), false)
  const heap = line => line.match(/-O gc-heap-initial-size=(\d+)/)[1]
  const small = compiled.find(line => line.includes(files[1]))
  if (heap(small) === '536870912') assert.ok(groups.length)
  // Compare the complete stored proofs and modules with independent single-file builds.
  const serial = join(project, '_build-serial')
  const solo = spawnSync(launcher, ['test', '--compiler', compiler, '--jobs', '1', ...files],
    {cwd: project, env: {...env, DX_CACHE_DIR: serial}, encoding: 'utf8'})
  assert.equal(solo.status, 0, solo.stdout + solo.stderr)
  const savedDir = join(serial, 'dx-test-v1')
  const records = readdirSync(savedDir).filter(name => /\.(inputs|wasm)$/.test(name))
  assert.equal(records.length, files.length * 2)
  for (const name of records) {
    assert.deepEqual(readFileSync(join(env.DX_CACHE_DIR, 'dx-test-v1', name)), readFileSync(join(savedDir, name)), name)
  }
  if (Number(execFileSync('nproc', {encoding: 'utf8'})) > 1) {
    assert.equal(heap(small), heap(compiled.find(line => line.includes('--library'))))
    assert.equal(heap(small), heap(initial.calls.split('\n').find(line => line.includes(files[1]))))
  }
  writeFileSync(sibling, '(export/fn answer [] i32/T 43)')
  utimesSync(sibling, 1, 1)
  const changed = builds()
  assert.equal(changed.length, consumers.length)
  for (const name of consumers) assert.ok(changed.some(line => line.includes(name)), name)
  writeFileSync(edited, '(test "edits" true)')
  utimesSync(edited, 1, 1)
  const rebuilds = builds()
  assert.equal(rebuilds.length, 1)
  assert.equal(heap(rebuilds[0]), '134217728')
  const readers = () => readFileSync(trace + '.readers', 'utf8').trim().split('\n').sort()
  if (Number(execFileSync('nproc', {encoding: 'utf8'})) > 1) {
    assert.deepEqual(readers(), ['0 2', '1 2'])
    writeFileSync(trace + '.reject', '', {flag: 'wx'})
    assert.deepEqual(builds(), [])
    rmSync(trace + '.reject')
  }
  assert.deepEqual(builds('1'), [])
  assert.deepEqual(readers(), ['0 1'])
  assert.equal(readFileSync(trace + '.single', 'utf8'), '')
  const modules = join(env.DX_CACHE_DIR, 'dx-test-v1')
  const saved = join(modules, readdirSync(modules).find(name => name.endsWith('.library')))
  const bytes = readFileSync(saved)
  writeFileSync(saved, bytes.subarray(0, 63))
  assert.equal(builds().length, 1)
  assert.deepEqual(readFileSync(saved), bytes)
  assert.deepEqual(builds(), [])
  assert.equal(readFileSync(trace + '.single', 'utf8'), '')
}

// Count compiler requests separately from discovery and cache checks.
function cachedDiscovery() {
  const project = mkdtempSync(join(cwd, 'cached project '))
  const trace = join(project, 'calls')
  const storage = join(project, '_build')
  const env = {...blocked, PATH: project + ':' + blocked.PATH, DX_CACHE_DIR: storage, TRACE: trace, ENGINE_PATH: process.env.PATH}
  writeFileSync(join(project, 'wasmtime'), `#!/bin/sh
case " $* " in
  *" test-list "*) echo "$*" >> "$TRACE" ;;
  *" --test-block tests "*|*" --table --siblings "*)
    echo "$*" >> "$TRACE.build"
    case " $* " in
      *" --library "*) ;;
      *) for arg do
           if test "$arg" = --std-preopen; then echo "$previous" >> "$TRACE.images"; break; fi
           previous=$arg
         done ;;
    esac
    case " $* " in
      *" --table --siblings "*"range 02.test.dx "*)
        PATH="$ENGINE_PATH" wasmtime "$@" || exit 1
        printf '%s\\n' '(test "updated" true)' >"range 02.test.dx"
        exit 0 ;;
    esac ;;
  *"/test-files.wasm "*) echo walk >> "$TRACE.walk" ;;
  *" --load-library "*) echo single >> "$TRACE.single" ;;
  *" --local-suites "*)
    trace_reader() {
      while test "$1" != --local-suites; do shift; done
      echo "$2 $3" >> "$TRACE.readers"
      if test "$2" = 1 && test -f "$TRACE.reject"; then exit 1; fi
    }
    trace_reader "$@" ;;
  *"/test-record.wasm "*)
    if test -f "$TRACE.fail" || rm "$TRACE.fail-once" 2>/dev/null; then
      printf 'partial output'
      exit 1
    fi
    case " $* " in
      *" --discover "*)
        PATH="$ENGINE_PATH" wasmtime "$@"
        status=$?
        if test "$status" = 3; then echo complete >> "$TRACE.complete"; fi
        exit "$status" ;;
    esac ;;
esac
PATH="$ENGINE_PATH" exec wasmtime "$@"
`, {flag: 'wx', mode: 0o755})
  writeFileSync(trace, '', {flag: 'wx'})
  const list = (status, ...args) => {
    writeFileSync(trace, '')
    const got = spawnSync(launcher, ['test', '--compiler', compiler, '--list', ...args],
      {cwd: project, env, encoding: 'utf8'})
    assert.equal(got.status, status, got.stdout + got.stderr)
    return {...got, calls: readFileSync(trace, 'utf8')}
  }
  const leaf = join(project, 'leaf.dx')
  const code = '(export/fn value [] i32/T 42)'
  writeFileSync(leaf, code, {flag: 'wx'})
  writeFileSync(join(project, 'a.test.dx'), '(import leaf) (test "one" (= 42 (leaf/value)))', {flag: 'wx'})
  writeFileSync(join(project, 'steady.test.dx'), '(test "steady" true)', {flag: 'wx'})
  const cold = list(0)
  assert.match(cold.calls, /steady\.test\.dx/)
  const warm = list(0, '--filter', 'one', '.', './a.test.dx')
  assert.equal(warm.stdout, './' + cold.stdout.split('\n')[0] + '\n')
  assert.equal(warm.calls, '')
  // An explicit file can use the verified listing before starting discovery.
  const focused = () => {
    writeFileSync(trace + '.walk', '')
    const single = list(0, '--filter', 'one', './a.test.dx')
    assert.equal(single.stdout, warm.stdout)
    assert.equal(single.stderr + single.calls + readFileSync(trace + '.walk', 'utf8'), '')
    const empty = list(1, '--filter', 'not "there"', './a.test.dx')
    assert.equal(empty.stdout, '')
    assert.equal(empty.stderr, 'No tests match ' + JSON.stringify('not "there"') + '\n')
  }
  focused()
  const records = join(storage, 'dx-tests-v4')
  const record = readdirSync(records).map(name => join(records, name))
    .find(path => readFileSync(path).includes('a.test.dx'))
  const damaged = readFileSync(record)
  damaged[0] ^= 1
  writeFileSync(record, damaged)
  const repaired = list(0)
  assert.equal(repaired.stdout, cold.stdout)
  assert.match(repaired.calls, /a\.test\.dx/)
  assert.doesNotMatch(repaired.calls, /steady\.test\.dx/)
  writeFileSync(leaf, code.replace('42', 'xx'))
  utimesSync(leaf, 1, 1)
  const stale = list(1, '--filter', 'one', './a.test.dx')
  assert.equal(stale.stdout, '')
  assert.match(stale.stderr, /leaf\.dx/)
  const edited = list(1, '--filter', 'steady')
  assert.match(edited.stderr, /leaf\.dx/)
  assert.match(edited.stdout, /steady/)
  assert.match(edited.calls, /a\.test\.dx/)
  assert.doesNotMatch(edited.calls, /steady\.test\.dx/)
  writeFileSync(leaf, code)
  const manifest = join(project, 'lib.dx')
  writeFileSync(manifest, '(', {flag: 'wx'})
  assert.match(list(1).stderr, /lib\.dx/)
  writeFileSync(manifest, '(library "cached")')
  const library = list(0)
  assert.equal(library.stdout, cold.stdout)
  assert.match(library.calls, /steady\.test\.dx/)
  focused()
  assert.equal(list(0).calls, '')
  const lock = join(project, 'dx.lock')
  writeFileSync(lock, '(broken)', {flag: 'wx'})
  utimesSync(lock, 1, 1)
  assert.match(list(1).stderr, /dx\.lock/)
  rmSync(lock)
  rmSync(manifest)
  assert.equal(list(0).stdout, cold.stdout)
  // A complete execution record supplies the same listing without running its tests again.
  const complete = spawnSync(process.execPath, [join(root, 'tools/test.mjs'), '--compiler', compiler, '.'],
    {cwd: project, env, encoding: 'utf8'})
  assert.equal(complete.status, 0, complete.stderr)
  const afterRun = list(0)
  assert.equal(afterRun.stdout, cold.stdout)
  assert.equal(afterRun.calls, '')
  // Mix completed ranges and misses at both ends of a parallel listing.
  const files = Array.from({length: 35}, (_, i) => 'range ' + String(i).padStart(2, '0') + '.test.dx')
  for (const name of files) writeFileSync(join(project, name), '(test "range" true)', {flag: 'wx'})
  const large = join(project, files[17])
  writeFileSync(large, '(test "range" true)\n; ' + 'x'.repeat(65536))
  const initial = list(0, '--jobs', '3')
  const serial = list(0, '--jobs', '1')
  assert.equal(initial.stdout, serial.stdout)
  assert.equal(serial.stdout.trim().split('\n').length, files.length + 2)
  writeFileSync(trace + '.complete', '')
  const parallel = list(0, '--jobs', '3')
  assert.equal(parallel.stdout, serial.stdout)
  assert.equal(parallel.calls, '')
  assert.match(readFileSync(trace + '.complete', 'utf8'), /^complete\n/)
  const filtered = list(0, '--jobs', '3', '--filter', 'steady')
  assert.equal(filtered.stdout, cold.stdout.split('\n')[1] + '\n')
  assert.equal(filtered.calls, '')
  const absent = list(1, '--jobs', '3', '--filter', 'not here')
  assert.equal(absent.stdout, '')
  assert.equal(absent.stderr, 'No tests match "not here"\n')
  const added = join(project, 'range 12 extra.test.dx')
  writeFileSync(added, '(test "extra 🌱" true)', {flag: 'wx'})
  const expanded = list(0, '--jobs', '3')
  assert.match(expanded.stdout, /extra 🌱/)
  assert.equal(expanded.stdout, list(0, '--jobs', '1').stdout)
  assert.match(expanded.calls, /range 12 extra/)
  assert.doesNotMatch(expanded.calls, /range 17/)
  rmSync(added)
  assert.equal(list(0, '--jobs', '3').stdout, serial.stdout)
  for (const i of [0, 34]) writeFileSync(join(project, files[i]), '(test "changed" true)')
  const partial = list(0, '--jobs', '3')
  assert.equal(partial.stdout, list(0, '--jobs', '1').stdout)
  assert.match(partial.calls, /range 00/)
  assert.match(partial.calls, /range 34/)
  assert.doesNotMatch(partial.calls, /range 17/)
  // Failed readers must discard all partial output before recompiling the original files.
  writeFileSync(trace + '.fail', '', {flag: 'wx'})
  const retried = list(0, '--filter', 'one', './a.test.dx')
  assert.equal(retried.stdout, warm.stdout)
  assert.match(retried.calls, /a\.test\.dx/)
  renameSync(trace + '.fail', trace + '.fail-once')
  writeFileSync(trace + '.complete', '')
  const failed = list(0, '--jobs', '3')
  assert.equal(existsSync(trace + '.fail-once'), false)
  if (Number(execFileSync('nproc', {encoding: 'utf8'})) > 1) {
    assert.match(readFileSync(trace + '.complete', 'utf8'), /^complete\n/)
    for (const {calls} of [initial, failed]) {
      const worker = calls.split('\n').find(line => line.includes(files[17]))
      assert.ok(worker)
      assert.doesNotMatch(worker, /range (16|18)\.test\.dx/)
    }
  }
  assert.equal(failed.stdout, partial.stdout)
  assert.match(failed.calls, /range 17/)
  batchCompilation(project, files, trace, env, initial)
  // A workspace listing verifies the nested manifest and imports before skipping the compiler.
  const nested = join(project, 'nested')
  mkdirSync(nested)
  writeFileSync(join(nested, 'lib.dx'), '(library "nested")', {flag: 'wx'})
  writeFileSync(join(nested, 'item.test.dx'), '(test "saved" (trap))', {flag: 'wx'})
  const saved = (status, root = '.') => {
    writeFileSync(trace, '')
    const got = spawnSync(launcher, ['test', '--compiler', compiler, '--workspace', root,
      '--list', 'nested/item.test.dx'], {cwd: project, env, encoding: 'utf8'})
    assert.equal(got.status, status, got.stdout + got.stderr)
    return {...got, calls: readFileSync(trace, 'utf8')}
  }
  const first = saved(0)
  assert.match(first.calls, /--list-file/)
  const hit = saved(0)
  assert.equal(hit.stdout, first.stdout)
  assert.equal(hit.calls, '')
  const second = join(nested, 'second.test.dx')
  writeFileSync(second, '(test "more" true)', {flag: 'wx'})
  const batch = () => {
    writeFileSync(trace, '')
    const got = spawnSync(launcher, ['test', '--compiler', compiler, '--workspace', '.',
      '--list', '--jobs', '1', 'nested'], {cwd: project, env, encoding: 'utf8'})
    assert.equal(got.status, 0, got.stdout + got.stderr)
    assert.equal(got.stdout, hit.stdout + 'nested/second.test.dx:1:14 more\n')
    return readFileSync(trace, 'utf8')
  }
  const miss = batch()
  assert.match(miss, /second\.test\.dx/)
  assert.doesNotMatch(miss, /item\.test\.dx/)
  assert.equal(batch(), '')
  writeFileSync(trace + '.fail', '', {flag: 'wx'})
  assert.match(batch(), /item\.test\.dx.*second\.test\.dx/)
  rmSync(trace + '.fail')
  assert.match(saved(0, 'nested').calls, /--list-file/)
  change(join(nested, 'lib.dx'), '(')
  assert.match(saved(1, 'nested').stderr, /lib\.dx/)
  // The bytes still match after the import moves outside the suite's directory grant.
  const outside = join(cwd, 'outside.dx')
  writeFileSync(outside, code, {flag: 'wx'})
  rmSync(leaf)
  symlinkSync(outside, leaf)
  assert.match(list(1).stderr, /leaf/)
}

// Compare both output streams on each edit against a fresh execution.
async function resident(options, environment, script, suite = file) {
  const child = spawn(launcher, ['test', ...options, '--stdio', suite], {cwd, env: environment})
  const replies = protocolLines(child.stdout)
  const closed = once(child, 'close')
  let errors = ''
  child.stderr.setEncoding('utf8').on('data', text => { errors += text })
  // A long edit sequence can spend most of its time in the independent reference commands.
  let timeout
  function bounded(pending, operation) {
    const watchdog = setTimeout(() => {
      timeout = `Timed out waiting for resident ${operation} in ${suite}\n${errors}`
      child.kill()
    }, 60000)
    return pending.finally(() => clearTimeout(watchdog))
  }
  const next = async () => {
    const {value, done} = await bounded(replies.next(), 'reply')
    assert.equal(done, false, timeout ?? errors)
    return JSON.parse(value)
  }
  async function check(status, request = 'test') {
    child.stdin.write(request + '\n')
    // A session with Node enabled can fall back to the same cache as the reference.
    const serial = comparisonJobs === 1 || environment.PATH === env.PATH
    const reply = serial ? await next() : undefined
    const args = [join(root, 'tools/test.mjs'), '--compiler', compiler, ...options,
      ...(request === 'list' ? ['--list'] : []), suite]
    const expected = spawnSync(process.execPath, args, {cwd, env, encoding: 'utf8'})
    assert.equal(expected.status, status, expected.stdout + expected.stderr)
    const actual = reply ?? await next()
    assert.deepEqual(actual, {stdout: expected.stdout, stderr: expected.stderr, status})
    return actual
  }
  let status
  try {
    await script(check, next, child.stdin)
  } finally {
    child.stdin.end()
    status = await bounded(closed, 'shutdown')
  }
  // Report a failed request before checking how its worker shut down.
  assert.deepEqual(status, [0, null], timeout ?? errors)
  assert.equal(errors, '')
  assert.equal((await replies.next()).done, true)
}

// A repeated worker request must omit module bytes and consume a fresh outcome.
function repeatedFrame(pooled = false) {
  const success = JSON.stringify([[false, 0, '', '', '', '']])
  const failure = JSON.stringify([[false, 0, 'returned false', '', '', '']])
  const bytes = execFileSync('wasmtime', ['run', '-W', 'gc=y,function-references=y,tail-call=y,exceptions=y',
    '--dir', cwd + '::.', '--dir', join(checkout, 'std') + '::std', compiler, '--std-preopen', '--entry', file,
    'session', '--', 'tests', file, pooled ? 'focus pool' : 'focus value', '0', '100'],
    {cwd, env: blocked, input: (pooled ? 'edit\n' : 'test\n') + success + '\ntest\n' + failure + '\n'})
  let offset = 0
  if (pooled) {
    const line = bytes.subarray(0, bytes.indexOf(10) + 1).toString()
    assert.match(line, /^DXPOOL1 [1-9][0-9]*\n$/)
    offset = line.length + Number(line.split(' ')[1])
    const data = bytes.subarray(line.length, offset)
    const directory = data.readUInt32LE()
    // The 32 unit strings, pad, empty string and emoji have 36 offsets.
    assert.equal(data.readUInt32LE(35 * 4), data.length)
    assert.ok(directory > 36 * 4 && directory % 4 === 0)
    const words = Array.from({length: directory / 4 - 36}, (_, i) => data.readInt32LE((36 + i) * 4))
    assert.ok(words.includes(56898))
    assert.ok(data.subarray(directory).includes(Buffer.from('🙂', 'utf16le')))
  }
  const start = bytes.indexOf(10, offset) + 1
  const header = bytes.subarray(offset, start).toString()
  assert.match(header, /^DXTEST1 [1-9][0-9]*\n$/)
  const end = start + Number(header.split(' ')[1])
  const module = new WebAssembly.Module(bytes.subarray(start, end))
  assert.deepEqual(WebAssembly.Module.imports(module), pooled ? [{module: 'dx', name: 'text', kind: 'memory'}] : [])
  const [first, repeat, next, tail] = bytes.subarray(end).toString().split('\n')
  assert.equal(JSON.parse(first).status, 0)
  assert.equal(repeat, 'DXTEST1 0')
  assert.equal(JSON.parse(next).status, 1)
  assert.equal(tail, '')
}

// Backdate edits so a stale timestamp cannot hide a content change.
function change(path, text) {
  writeFileSync(path, text)
  utimesSync(path, 1, 1)
}

// Block the compiler once a complete native record has been published.
function cachedCommand(expected, mode, args, batch = false) {
  const path = mkdtempSync(join(cwd, 'verify suite '))
  const trace = join(path, 'compiler')
  writeFileSync(join(path, 'wasmtime'), `#!/bin/sh
case " $* " in
  *" --load-library "*) if test "${batch}" != false; then echo "$*" >> "$TRACE"; exit 45; fi ;;
  *" --selected-workspace "*|*"/test-files.wasm "*) if test "${batch}" = complete; then echo "$*" >> "$TRACE"; exit 45; fi ;;
  *" --std-preopen "*) echo "$*" >> "$TRACE"; exit 45 ;;
esac
PATH="$ENGINE_PATH" exec wasmtime "$@"
`, {flag: 'wx', mode: 0o755})
  const env = {...blocked, PATH: path + ':' + blocked.PATH, TRACE: trace, ENGINE_PATH: process.env.PATH}
  const got = spawnSync(launcher, [mode, '--compiler', compiler, ...args], {cwd, env, encoding: 'utf8'})
  assert.equal(existsSync(trace), false, existsSync(trace) ? readFileSync(trace, 'utf8') : '')
  assert.equal(got.status, expected.status, got.stdout + got.stderr)
  assert.equal(got.stdout, expected.stdout)
  assert.equal(got.stderr, expected.stderr)
}

function cachedSuite(expected, ...args) {
  cachedCommand(expected, 'test', args)
}

function checkLibraries() {
  const project = mkdtempSync(join(cwd, 'check project '))
  const consumer = join(project, 'consumer')
  const provider = join(project, 'provider')
  mkdirSync(consumer)
  mkdirSync(provider)
  const entry = join(consumer, 'main.dx')
  const manifest = join(consumer, 'lib.dx')
  const lock = join(consumer, 'dx.lock')
  const leaf = join(provider, 'api.dx')
  const library = '(library "app" (depend dep (path "../provider")))'
  const code = '(import dep/api)\n(export/fn main [] i32/T (api/value))'
  const value = '(export/fn value [] i32/T 42)'
  writeFileSync(entry, code, {flag: 'wx'})
  writeFileSync(manifest, library, {flag: 'wx'})
  writeFileSync(join(provider, 'lib.dx'), '(library "provider" (expose api))', {flag: 'wx'})
  writeFileSync(leaf, value, {flag: 'wx'})
  function check(status, file = entry, workspace = project) {
    const flags = workspace ? ['--workspace', workspace, file] : [file]
    const expected = spawnSync(process.execPath,
      [join(root, 'tools/standalone.mjs'), compiler, '', workspace, file, '', 'wasm'],
      {cwd, env, encoding: 'utf8'})
    assert.equal(expected.status, status, expected.stderr)
    const actual = spawnSync(launcher, ['check', '--compiler', compiler, ...flags],
      {cwd, env: blocked, encoding: 'utf8'})
    assert.deepEqual([actual.status, actual.stdout, actual.stderr], [status, expected.stdout, expected.stderr])
    if (!status) cachedCommand(expected, 'check', flags)
  }
  const directory = join(cache, 'dx-library-check-v1')
  mkdirSync(directory, {recursive: true})
  const prior = new Set(readdirSync(directory))
  check(0)
  const records = readdirSync(directory).filter(name => !prior.has(name))
  assert.equal(records.length, 1)
  change(join(directory, records[0]), 'damaged')
  check(0)
  check(1, entry, consumer)
  change(entry, code.replace('api/value', 'api/missing'))
  check(1)
  change(entry, code)
  change(leaf, value.replace('42', 'false'))
  check(1)
  change(leaf, value)
  change(manifest, '(library')
  check(1)
  change(manifest, library)
  writeFileSync(lock, 'broken', {flag: 'wx'})
  check(1)
  rmSync(lock)
  check(0)
  change(leaf, '; @example\n; ```dx\n; (test "bad" missing)\n; ```\n' + value)
  check(0, leaf, '')
  // An unusable cache still permits direct checks and source diagnostics.
  for (const status of [0, 1]) {
    if (status) change(leaf, value.replace('42', 'false'))
    const options = {cwd, env: {...blocked, DX_CACHE_DIR: entry}, encoding: 'utf8'}
    const got = spawnSync(launcher, ['check', '--compiler', compiler, leaf], options)
    assert.equal(got.status, status, got.stderr)
    assert.equal(got.stdout, '')
    if (status) assert.ok(got.stderr.includes(leaf), got.stderr)
    else assert.equal(got.stderr, '')
  }
}

async function libraryDiscovery() {
  const folder = 'cached library'
  const project = join(cwd, folder)
  const manifest = join(project, 'lib.dx')
  const lock = join(project, 'dx.lock')
  const leaf = join(project, 'leaf.dx')
  const entry = join(project, 'value.test.dx')
  const code = '(import leaf)\n(test "answer" (= 42 (compile (leaf/value))))\n(test "seed" [seed] (= seed 7))'
  mkdirSync(project)
  writeFileSync(entry, code, {flag: 'wx'})
  writeFileSync(manifest, '(library "app")', {flag: 'wx'})
  writeFileSync(leaf, '(export/fn value [] i32/T 42)', {flag: 'wx'})
  const directory = join(cache, 'dx-test-v1')
  mkdirSync(directory, {recursive: true})
  const prior = new Set(readdirSync(directory))
  const run = (status, ...args) => compareAt(cwd, status, ...args, folder)
  const flags = ['--cases', '1', '--seed', '7']
  const cold = spawnSync(launcher, ['test', '--compiler', compiler, ...flags, folder], {cwd, env: blocked, encoding: 'utf8'})
  assert.equal(cold.status, 0, cold.stdout + cold.stderr)
  cachedSuite(cold, ...flags, folder)
  const records = readdirSync(directory).filter(name => !prior.has(name) && name.endsWith('.library'))
  assert.equal(records.length, 1)
  const saved = join(directory, records[0])
  const bytes = readFileSync(saved)
  const broken = Buffer.from(bytes)
  broken[broken.length - 1] ^= 1
  writeFileSync(saved, broken)
  assert.equal((await run(0, ...flags)).stdout, cold.stdout)
  assert.deepEqual(readFileSync(saved), bytes)
  const replay = ['--cases', '1', '--seed', '8']
  const changedSeed = spawnSync(process.execPath, [join(root, 'tools/test.mjs'), '--compiler', compiler, ...replay, folder],
    {cwd, env, encoding: 'utf8'})
  assert.equal(changedSeed.status, 1, changedSeed.stdout + changedSeed.stderr)
  cachedSuite(changedSeed, ...replay, folder)
  await run(0, '--filter', 'answer')
  await run(1, '--filter', 'seed')
  change(leaf, '(export/fn value [] i32/T 41)')
  await run(1, ...flags)
  change(leaf, '(export/fn value [] i32/T 42)')
  await run(0, ...flags)
  writeFileSync(lock, '(broken)', {flag: 'wx'})
  await run(1, ...flags)
  rmSync(lock)
  change(manifest, '(')
  await run(1, ...flags)
  change(manifest, '(library "renamed")')
  await run(0, ...flags)
  assert.notDeepEqual(readFileSync(saved), bytes)
  change(entry, code.replace('42', '41'))
  await run(1, ...flags)
  const loose = 'discovery-loose.test.dx'
  writeFileSync(join(cwd, loose), '(test "earlier" true)', {flag: 'wx'})
  const mixed = [...flags, loose, folder]
  const expected = await compareAt(cwd, 1, ...mixed)
  assert.match(expected.stdout, /earlier[\s\S]*seed/)
  cachedSuite(expected, '--jobs', '1', ...mixed)
  cachedSuite(expected, '--jobs', '2', ...mixed)
}

async function librarySessions() {
  const suite = 'local/value.test.dx'
  const project = join(cwd, 'local')
  const manifest = join(project, 'lib.dx')
  const lock = join(project, 'dx.lock')
  const leaf = join(project, 'leaf.dx')
  const source = join(cwd, suite)
  const code = '(import leaf)\n(import std/text)\n(test "value" (text/= (text/format (leaf/value)) "42"))'
  mkdirSync(project)
  writeFileSync(manifest, '(library "demo")', {flag: 'wx'})
  writeFileSync(leaf, '(export/fn value [] i32/T 42)', {flag: 'wx'})
  writeFileSync(source, code, {flag: 'wx'})
  const records = join(cache, 'dx-resident-v1')
  mkdirSync(records, {recursive: true})
  const prior = new Set(readdirSync(records))
  const runOnce = () => resident([], blocked, async check => { await check(0) }, suite)
  await runOnce()
  const fresh = readdirSync(records).filter(name => !prior.has(name))
  assert.equal(fresh.length, 1)
  const saved = join(records, fresh[0])
  const initial = readFileSync(saved)
  // A first rebuild from an older seed can differ from the checkout's next compiler.
  const identity = statSync(saved).ino
  await runOnce()
  assert.equal(statSync(saved).ino, identity)
  const expected = await compareAt(cwd, 0, suite)
  const explicit = statSync(saved).ino
  cachedSuite(expected, suite)
  assert.equal(statSync(saved).ino, explicit)
  await compareAt(project, 0, 'value.test.dx')
  await runOnce()
  assert.deepEqual(readFileSync(saved), initial)
  writeFileSync(lock, '(broken)', {flag: 'wx'})
  await resident([], blocked, async check => { await check(1) }, suite)
  await compareAt(cwd, 1, suite)
  rmSync(lock)
  change(manifest, '(library "renamed")')
  await runOnce()
  assert.notDeepEqual(readFileSync(saved), initial)
  await resident([], blocked, async check => {
    await check(0)
    await check(0, 'list')
    change(leaf, '(export/fn value [] i32/T 41)')
    await check(1)
    change(source, code.replace('42', '41'))
    await check(0)
    change(manifest, '(')
    await check(1, 'list')
    await check(1)
    change(manifest, '(library "demo" (depend other (path "../outside")))')
    await check(1)
    change(manifest, '(library "new")')
    await check(0)
    writeFileSync(lock, '(broken)', {flag: 'wx'})
    await check(1)
    rmSync(lock)
    await check(0)
    change(source, code.replace('(leaf/value)', '(compile (leaf/value))').replace('42', '41'))
    await check(0)
    change(leaf, '(export/fn value [] i32/T 42)')
    await check(1)
  }, suite)
  change(source, code)
  // A guest exit after an edit must leave the next request usable.
  await resident([], env, async check => {
    await check(0)
    change(source, '(import std/cli) (test "exit" (do (cli/exit 7) true))')
    await check(1)
    change(source, code)
    await check(0)
  }, suite)
  // Losing the manifest switches back to a loose file before the next request.
  await resident([], env, async check => {
    await check(0)
    rmSync(manifest)
    change(leaf, '(export/fn value [] i32/T 41)')
    await check(1)
    await check(0, 'list')
  }, suite)
}

async function workspaceSessions() {
  const workspace = 'test workspace'
  const suite = workspace + '/consumer/value.test.dx'
  const source = join(cwd, suite)
  const project = join(cwd, workspace, 'consumer')
  const provider = join(cwd, workspace, 'provider')
  const api = join(provider, 'api.dx')
  const manifest = join(project, 'lib.dx')
  const library = '(library "demo" (depend dep (path "../provider")))'
  const code = '(import dep/api)\n(test "value" (= 42 (api/value)))'
  const options = ['--workspace', workspace]
  mkdirSync(project, {recursive: true})
  mkdirSync(provider)
  writeFileSync(manifest, library, {flag: 'wx'})
  writeFileSync(join(provider, 'lib.dx'), '(library "provider" (expose api))', {flag: 'wx'})
  writeFileSync(api, '(export/fn value [] i32/T 42)', {flag: 'wx'})
  writeFileSync(source, code, {flag: 'wx'})
  const draft = code.replace('(api/value)', '(compile (api/value))')
  const checkDraft = (text, status, ...flags) => compareInput(cwd, text, status, ...options, ...flags, '--stdin-file', suite)
  const list = (status, ...flags) => compareAt(cwd, status, ...options, '--list', ...flags, suite)
  const sibling = workspace + '/consumer/second.test.dx'
  const loose = workspace + '/loose/plain.test.dx'
  mkdirSync(join(cwd, workspace, 'loose'))
  writeFileSync(join(cwd, sibling), code.replace('"value"', '"second"'), {flag: 'wx'})
  writeFileSync(join(cwd, loose), '(test "plain" (trap))', {flag: 'wx'})
  const many = (status, ...args) => compareAt(cwd, status, ...options, '--list', ...args)
  await many(0, '--jobs', '1', suite, sibling, loose, './' + suite)
  await many(0, sibling, loose, suite)
  await many(0, '--filter', 'plain', suite, loose)
  await many(1, '--filter', 'missing "λ"', suite, loose)
  await many(0, workspace)
  await compareAt(cwd, 1, '--workspace', project, '--list', sibling, suite)
  change(join(cwd, loose), '(import dep/api) (test "plain" (= 42 (api/value)))')
  await many(1, suite, loose, sibling)
  await many(1, '--filter', 'absent', loose, suite)
  change(join(cwd, loose), '(test "plain" true)')
  change(api, '(export/fn value [] i32/T missing)')
  await many(1, '--jobs', '1', sibling, suite, loose)
  change(api, '(export/fn value [] i32/T 42)')
  await many(0, workspace, suite)
  const execute = (status, ...args) => compareAt(cwd, status, ...options, ...args)
  const files = [sibling, loose, suite]
  const modules = join(cache, 'dx-test-v1')
  const recordsBefore = new Set(existsSync(modules) ? readdirSync(modules) : [])
  const created = () => readdirSync(modules).filter(name => !recordsBefore.has(name) && name.endsWith('.library'))
  const full = await execute(0, ...files)
  assert.equal(created().length, 2)
  cachedCommand(full, 'test', [...options, '--jobs', '1', ...files], 'mixed')
  cachedCommand(full, 'test', [...options, '--jobs', '3', ...files], 'mixed')
  const libraries = [sibling, suite]
  cachedCommand(await execute(0, ...libraries), 'test', [...options, ...libraries], 'complete')
  const record = join(modules, created()[0])
  const intact = readFileSync(record)
  const damaged = Buffer.from(intact)
  damaged[0] ^= 1
  writeFileSync(record, damaged)
  await execute(0, ...libraries)
  assert.deepEqual(readFileSync(record), intact)
  await execute(0, sibling, suite, './' + sibling)
  // A wider root can still resolve the same modules but needs different input paths.
  await compareAt(cwd, 0, '--workspace', '.', ...files)
  assert.equal(created().length, 4)
  await many(0, ...files)
  cachedSuite(full, ...options, ...files)
  await execute(0, '--filter', 'second', workspace)
  await execute(1, '--filter', 'missing', ...files)
  await compareAt(cwd, 1, '--workspace', project, sibling, suite)
  change(api, '(export/fn value [] i32/T 41)')
  await execute(1, ...files)
  change(api, '(export/fn value [] i32/T invalid)')
  await execute(1, ...files)
  change(api, '(export/fn value [] i32/T 42)')
  change(join(cwd, sibling), '(test "second" (= 1 (compile (i32/div 1 0))))')
  await execute(1, ...files)
  change(join(cwd, sibling), code.replace('"value"', '"second"'))
  await execute(0, workspace)
  await list(0)
  await list(0, '--filter', 'val')
  await list(1, '--filter', 'missing')
  await compareAt(cwd, 1, '--workspace', project, '--list', suite)
  await compareAt(cwd, 0, ...options, '--filter', 'val', '--list', './' + suite)
  change(source, code + '\n(test "never execute" (trap))')
  await list(0, '--filter', 'never execute')
  change(source, '(import dep/api)\n; @example\n; ```dx\n; (test "example" (= 42 (api/value)))\n; ```\n(export/fn helper [] bool/T true)')
  await list(0, '--filter', 'example')
  change(source, code + '\n(test "error" invalid)')
  await list(1)
  change(source, code)
  change(api, '(export/fn value [] i32/T missing)')
  await list(1)
  change(api, '(export/fn value [] i32/T 42)')
  await list(0)
  await checkDraft(draft, 0)
  await checkDraft(draft.replace('42', '41'), 1)
  await checkDraft(draft.replace('api/value', 'api/missing'), 1)
  await checkDraft(draft.replace('(api/value)', '(i32/div 1 0)'), 1)
  await checkDraft(draft, 1, '--filter', 'absent')
  assert.equal(readFileSync(source, 'utf8'), code)
  const run = (status, ...flags) => compareAt(cwd, status, ...options, ...flags, suite)
  cachedSuite(await run(0), ...options, suite)
  await run(0)
  const records = join(cache, 'dx-resident-v1')
  const before = new Set(readdirSync(records))
  await compareAt(cwd, 0, '--workspace', '.', suite)
  assert.equal(readdirSync(records).filter(name => !before.has(name)).length, 1)
  // A narrower workspace must not restore the suite that could reach its sibling.
  await compareAt(cwd, 1, '--workspace', project, suite)
  await run(0)
  change(api, '(export/fn value [] i32/T 41)')
  await run(1)
  change(api, '(export/fn value [] i32/T 42)')
  change(source, code + '\n(test "other" false)')
  await run(0, '--filter', 'value')
  cachedSuite(await run(1, '--filter', 'other'), ...options, '--filter', 'other', suite)
  await run(1, '--filter', 'missing')
  await run(1)
  change(source, '(export/fn helper [] bool/T true)')
  await run(1)
  change(source, code.replace('(api/value)', '(compile (api/value))'))
  await run(0)
  change(source, '(test "seed" [seed] (= seed 7))')
  await run(0, '--cases', '1', '--seed', '7')
  const replay = ['--cases', '1', '--seed', '8']
  const failed = spawnSync(process.execPath, [join(root, 'tools/test.mjs'), '--compiler', compiler, ...options, ...replay, suite],
    {cwd, env, encoding: 'utf8'})
  assert.equal(failed.status, 1)
  cachedSuite(failed, ...options, ...replay, suite)
  change(source, code + '\n(import std/cli)\n(test "guest" (do (cli/println "once") true))')
  await run(0, '--filter', 'value')
  // A selected guest must print its output once.
  const guest = spawnSync(launcher, ['test', ...options, suite], {cwd, env, encoding: 'utf8'})
  assert.equal(guest.status, 0, guest.stdout + guest.stderr)
  assert.equal(guest.stdout.split('once').length, 2, guest.stdout)
  change(source, code)
  await resident(options, blocked, async check => {
    await check(0, 'list')
    await check(0)
    change(api, '(export/fn value [] i32/T 41)')
    await check(1)
    await check(0, 'list')
    change(api, '(export/fn value [] i32/T true)')
    await check(1, 'list')
    await check(1)
    change(api, '(export/fn value [] i32/T 42)')
    await check(0)
  }, suite)
  // Restore the library after fallback so the original workspace is needed again.
  await resident(options, env, async check => {
    await check(0)
    rmSync(manifest)
    await check(1)
    writeFileSync(manifest, library, {flag: 'wx'})
    await check(0, 'list')
    await check(0)
  }, suite)
  rmSync(manifest)
  writeFileSync(join(project, 'leaf.dx'), '(export/fn value [] i32/T 42)', {flag: 'wx'})
  change(source, code.replace('dep/api', 'leaf').replace('api/value', 'leaf/value'))
  cachedSuite(await run(0), ...options, suite)
  await resident(options, blocked, async check => {
    await check(0)
    change(source, code.replace('dep/api', 'provider/api'))
    await check(1)
  }, suite)
}

function sessionSource() {
  change(dependency, '(export/fn value [] i32/T 42)')
  return `(import leaf)
(global (mut n) i32/T 0)
(test "focus 🙂" [seed] (let old (global/get n) (do (global/set n seed) (= old 0))))
(test "focus value" (= 42 (leaf/value)))
(test "ignore" false)`
}

async function sessions() {
  const code = sessionSource()
  change(entry, code)
  repeatedFrame()
  // Change inputs after startup and retain their old timestamps.
  const selection = ['--filter', 'focus']
  const records = join(cache, 'dx-resident-v1')
  await resident(selection, blocked, async check => { await check(0) })
  assert.equal(readdirSync(records).length, 1)
  const saved = join(records, readdirSync(records)[0])
  const original = readFileSync(saved)
  const identity = statSync(saved).ino
  await resident([...selection, '--cases', '2'], blocked, async check => {
    await check(0)
    assert.equal(statSync(saved).ino, identity)
    await check(0, 'list')
    change(entry, code.replace('false', 'true'))
    await check(0)
    const failing = code.replace('42 (leaf/value)', '43 (leaf/value)')
    change(entry, failing)
    await check(1)
    // Keep the executable and read the failing expression from the current source.
    const moved = '; 🌱\r\n' + failing.replace('(test "focus value"', '; gap\n  (test "focus value"')
    change(entry, moved)
    const failure = await check(1)
    assert.match(failure.stderr, /:6:23: FAIL focus value/)
    change(entry, moved.replace('false', 'bogus'))
    await check(1)
    change(entry, code.replace('false', 'missing'))
    await check(1)
    // Edit a helper and then change only tests under its new definition.
    const withHelper = code.replace('(test "focus value" (= 42 (leaf/value)))',
      '(fn answer [] i32/T (+ (leaf/value) 1))\n(test "focus value" (= 43 (answer)))')
    change(entry, withHelper)
    await check(0)
    change(entry, withHelper.replace('false', '(= 1 2)'))
    await check(0)
    change(entry, withHelper.replace('false', '42'))
    await check(1)
    change(entry, withHelper.replace('43', '44'))
    await check(1)
    change(entry, withHelper.replace('(leaf/value) 1', '(leaf/value) 2').replace('43', '44'))
    await check(0)
    change(entry, code)
    await check(0)
    change(dependency, '(export/fn value [] i32/T 41)')
    await check(1)
    change(dependency, '(export/fn value [] i32/T 42)')
  })
  const damaged = Buffer.from(original)
  damaged[damaged.length - 1] ^= 1
  writeFileSync(saved, damaged)
  await resident(selection, blocked, async check => { await check(0) })
  assert.deepEqual(readFileSync(saved), original)
  const alternate = join(cwd, 'alternate.wasm')
  writeFileSync(alternate, Buffer.concat([readFileSync(compiler), Buffer.from([0, 1, 0])]), {flag: 'wx'})
  await resident(selection, {...blocked, DX_COMPILER: alternate}, async check => { await check(0) })
  assert.notDeepEqual(readFileSync(saved), original)
  await resident(selection, blocked, async check => {
    await check(0, 'list')
    change(dependency, '(export/fn value [] i32/T 41)')
    await check(1)
  })
  change(dependency, '(export/fn value [] i32/T 42)')
  await resident(selection, blocked, async check => {
    change(entry, code.replace('= 42', '= 41'))
    await check(1)
    change(entry, code)
    await check(0)
  })
  await resident(['--filter', 'focus', '--seed', '2147483647', '--cases', '3'], blocked, async (check, next, input) => {
    const listing = await check(0, 'list')
    const clean = await check(0)
    input.write('test\r')
    assert.deepEqual(await next(), clean)
    input.write('\nother\nlist\ntest\n')
    assert.deepEqual(await next(), {status: 2, stdout: '', stderr: 'expected test, list, results, test-import, list-import or results-import\n'})
    assert.deepEqual(await next(), listing)
    assert.deepEqual(await next(), clean)
    change(dependency, '(export/fn value [] i32/T 41)')
    await check(1)
    await check(1)
    change(entry, code.replace('false', 'missing'))
    await check(1, 'list')
    await check(1)
    change(entry, code.replace('(leaf/value)', '(compile (leaf/value))'))
    await check(1)
    change(dependency, '(export/fn value [] i32/T 42)')
    await check(0)
    await check(0)
    change(entry, '(test "excluded" false)')
    await check(1)
    await check(1, 'list')
    change(entry, '(test "focus replay" [seed] (= seed 2147483647))')
    await check(1)
    change(entry, code)
    await check(0)
  })
  // Switch between large modules with the same length and restore each one under new source positions.
  const large = n => `(import std/text)
(export/fn size [(x text/T)] i32/T (text/code-unit-length x))
(global (mut count) i32/T 0)
(test "focus edit" (do (global/set count (+ (global/get count) 1))
  (and (= (global/get count) 1) (= (size "${'a'.repeat(270000)}") ${n}))))
(test "ignore" false)`
  const pass = large(270000)
  const fail = large(270001)
  change(entry, pass)
  await resident(selection, blocked, async check => {
    await check(0)
    change(entry, fail)
    await check(1)
    await check(1)
    change(entry, '\n' + pass)
    await check(0)
    change(entry, '\n' + fail)
    await check(1)
    // Restore the original width with a different result and current failure coordinates.
    change(entry, fail)
    await check(1)
    change(entry, '\n' + pass)
    await check(0)
    change(entry, fail.replace('global/get count', 'global/get other'))
    await check(1)
    // Move a failing selection and its helper without changing their spelling.
    const shifted = fail.replace('(test "ignore" false)', '').replace('(export/fn size', '(test "ignore" true)\n(export/fn size')
    change(entry, shifted)
    await check(1)
    change(entry, shifted.replace('true)', '(=\n  1 1))'))
    await check(1)
    change(entry, shifted.replace('(text/code-unit-length x)', '(+ 1 (text/code-unit-length x))'))
    await check(0)
    change(entry, fail.replace('global/get count', 'global/get missing'))
    await check(1)
    change(entry, pass)
    await check(0)
    change(entry, code)
    await check(0)
  })
}

// Change UTF-16 units, offsets and code while a large selected test retains the same name.
async function poolEdits() {
  const code = sessionSource()
  const terms = Array.from({length: 32}, (_, i) => `(= (text/code-unit-at "unit${i}" 0) 117)`).join('\n    ')
  const pooled = (value, op = '=', keep = '(if (= 1 1) true false)', count = 1) => `(import std/text)
(fn keep [] bool/T ${keep})
(global (mut count) i32/T 0)
(test "focus pool" [seed]
  (do (global/set count (+ (global/get count) 1))
    (and (keep) (= (global/get count) ${count})
      (= (text/code-unit-length "${'x'.repeat(135000)}") 135000)
      (= (text/code-unit-length "") 0)
      ${terms}
      (${op} (text/code-unit-at "${value}" 1) 56898))))`
  change(entry, pooled('🙂'))
  repeatedFrame(true)
  await resident(['--filter', 'focus', '--cases', '2'], blocked, async check => {
    await check(0)
    change(entry, pooled('🙃'))
    await check(1)
    change(entry, pooled('🙂'))
    await check(0)
    await check(0)
    for (const [a, b, status] of [[-2147483648, 2147483647, 1], [63, 63, 0], [64, 0, 1],
      [0, 0, 0], [2147483648, 0, 1], [1, 1, 0]]) {
      change(entry, pooled('🙂', '=', `(if (= ${a} ${b}) true false)`))
      await check(status)
    }
    // The same operand expressions must run once in order across every dispatch target.
    const compare = ['<', '<=', '>', '>=', 'i32/less-unsigned', 'i32/less-equal-unsigned',
      'i32/greater-unsigned', 'i32/greater-equal-unsigned']
    const math = ['+', '-', '*', 'i32/&', 'i32/|', 'i32/^', 'i32/<<', 'i32/>>', 'i32/>>>',
      'i32/rotate-left', 'i32/rotate-right']
    const operations = offset => {
      const choose = (ops, i) => ops[(i + offset) % ops.length]
      const a = -19, b = 3
      const values = [a + b, a - b, a * b, a & b, a | b, a ^ b, a << b, a >> b, a >>> b,
        (a << b) | (a >>> (32 - b)), (a >>> b) | (a << (32 - b))]
      const predicates = [1, 1, 0, 0, 0, 0, 1, 1]
      return '(and ' + math.map((_, i) =>
        `(= (${choose(math, i)} ${a} ${b}) ${choose(values, i)})`).join(' ') + ' ' +
        compare.map((_, i) => `(= (if (${choose(compare, i)} ${a} ${b}) 1 0) ${choose(predicates, i)})`).join(' ') + ')'
    }
    for (const offset of [0, 1, 0]) {
      change(entry, pooled('🙂', '=', operations(offset)))
      await check(0)
    }
    for (const [op, expected] of [['-', -1], ['+', 3], ['*', 2]]) {
      const ordered = `(do (global/set count 0)
        (= (${op} (do (global/set count (+ (global/get count) 1)) (global/get count))
          (do (global/set count (* (global/get count) 2)) (global/get count))) ${expected}))`
      change(entry, pooled('🙂', '=', ordered, 2))
      await check(0)
    }
    for (const sign of ['<', '>', '<']) {
      const shadow = `(let > (lambda [(a i32/T) (b i32/T)] true) (${sign} 1 2))`
      change(entry, pooled('🙂', '=', shadow))
      await check(0)
    }
    // A run must stop on the first mismatch and preserve the observed pair before a later trap.
    const rows = (values, count) => pooled('🙂', '=', 'true', count)
      .replace('(test "focus pool"', `(fn next [] i32/T
  (if (>= (global/get count) 4) (trap)
    (do (global/set count (+ (global/get count) 1)) (global/get count))))
(test "focus pool"`)
      .replace('(keep)', values.map(n => `(= (next) ${n})`).join(' '))
    for (const [values, count] of [[[2], 2], [[2, 3, 4], 4], [[2, 3], 3]]) {
      change(entry, rows(values, count))
      await check(0)
    }
    const mismatch = rows([2, 99, 4, 5], 4)
    change(entry, mismatch)
    await check(1)
    change(entry, '\n\n' + mismatch)
    await check(1)
    change(entry, rows([2, 3, 4, 5], 4))
    await check(1)
    change(entry, rows([2], 2))
    await check(0)
    // The captured call runs once per reached row and the first failure skips a later trap.
    const queries = (checks, count) => pooled('🙂', '=', 'true', count)
      .replace('(keep)', `(let/* [
        (suffix "a🙂")
        (query (lambda [(x i32/T) (y i32/T)] text/T
          (do (global/set count (+ (global/get count) 1))
            (if (= y 0) (trap) (if (< x y) "" suffix)))))]
        (and ${checks}))`)
    const first = '(text/= (query -1 1) "")'
    const next = '(text/= (query 3 2) "a🙂")'
    const bad = '(text/= (query 3 2) "a🙃")'
    const trap = '(text/= (query 1 0) "")'
    for (const [checks, count, status] of [
      [first, 2, 0], [first + next + next, 4, 0], [next + first, 3, 0],
      [first + bad + trap, 4, 1], [first + next + trap, 4, 1],
      [first + next, 3, 0], [next + 'false', 2, 1],
      ['(if (and ' + next + first + ') true false)', 3, 0]
    ]) {
      change(entry, queries(checks, count))
      await check(status)
    }
    // Crossing the private memory limit must remove the table loads along with the import.
    const oversized = '(if (and (text/= (query 3 2) "' + 'x'.repeat(1000000) + '")) false true)'
    change(entry, queries(oversized, 2))
    await check(0)
    change(entry, queries(first + next, 3))
    await check(0)
    // Argument literals retain the ordinary references shared with globals and other calls.
    const references = (checks, count) => pooled('🙂', '=', 'true', count)
      .replace('(test "focus pool"', `(export/global key text/T "shared")
(fn probe [(a text/T) (b text/T) (n i32/T)] i32/T
  (do (global/set count (+ (global/get count) 1))
    (if (= n 0) (trap)
      (if (ref/same a b) (if (ref/same a (global/get key)) 99 n) -1))))
(test "focus pool"`)
      .replace('(keep)', `(let/* [(x "a🙂") (y "else")] (and ${checks}))`)
    const shared = '(= (probe "shared" "shared" 1) 99)'
    const local = '(= (probe x "a🙂" 3) 3)'
    const different = '(= (probe x "else" 4) -1)'
    for (const [checks, count, status] of [
      [shared, 2, 0], [shared + shared, 3, 0],
      [local + different, 3, 0], [local + different + local, 4, 0],
      [local + different + '(= (probe :b "else" :n 7 :a x) -1)', 4, 0],
      [local + different + '(= (probe y "else" 7) 7)', 4, 0],
      [local + '(= (probe x "else" 4) 4) (= (probe x "a🙂" 0) 0)', 4, 1],
      ['(= (probe "" "" 3) 3) (= (probe "a🙂" "" 5) -1)', 3, 0],
      [local + '(= (probe x "a🙂" (do (global/set count 8) 5)) 5)', 9, 0]
    ]) {
      change(entry, references(checks, count))
      await check(status)
    }
    // Reordered labels and optional payloads share rows only with matching checked calls.
    const examples = (terms, count = 1) => pooled('🙂', '=', 'true', count)
      .replace('(import std/text)', '(import std/text) (import std/option)')
      .replace('(test "focus pool"', `(fn delta [(x i32/T) (y i32/T :default 3)] i32/T
  (do (global/set count (+ (global/get count) 1))
    (if (= y 0) (trap) (- x y))))
(fn add [(x i32/T) (y i32/T :default 3)] i32/T (+ x y))
(fn (pick A) [(x A) (y (option/T A) :optional)] A
  (match y ((Some n) n) (_ x)))
(test "focus pool"`)
      .replace('(keep)', terms)
    const badPair = examples('(= (delta 6 2) 4) (= (delta 8 1) 5) (= (delta 1 0) 0)', 4)
    for (const [revision, status] of [
      [examples('(= (delta 6 2) 4)', 2), 0],
      [examples('(= (delta :y 2 :x 6) 4) (= (delta 4 5) -1)', 3), 0],
      [badPair, 1], ['\n\n' + badPair, 1],
      [examples('(= (delta 6 2) 4) (= (delta 1 0) 1)', 3), 1],
      [examples('(= (delta 6) 3) (= (delta 8) 5)', 3), 0],
      [examples('(= (add 6) 9) (= (add 8) 11)'), 0],
      [examples('(= (pick 6) 6) (= (pick 8) 8)'), 0],
      [examples('(= (pick 1 :y 2) 2)'), 0],
      [examples('(= (pick :y -2 :x 1) -2) (= (pick 0 :y 8) 8)'), 0],
      [examples('(= ((pick i32/T) 5 :y 6) 6) (= ((pick i32/T) 3) 3)'), 0],
      [examples('(= (delta (do (global/set count 5) 6) 2) 4)', 6), 0],
      [examples('(= (delta 6 2) 4)', 2), 0]
    ]) {
      change(entry, revision)
      await check(status)
    }
    change(entry, pooled('🙂 with a longer tail'))
    await check(0)
    change(entry, pooled('🙃', '>'))
    await check(0)
    change(entry, pooled('🙃', 'missing'))
    await check(1)
    change(entry, pooled('🙃'))
    await check(1)
    change(entry, code)
    await check(0)
  })
  // Guest exits must leave the resident protocol available after an edit.
  await resident([], env, async check => {
    await check(1)
    change(entry, '(import std/cli) (test "exit" (do (cli/exit 7) true))')
    await check(1)
    change(entry, '(test "back" true)')
    await check(0)
  })
}

// Saved filtered suites carry their private data in the same verified file as their code.
async function savedPools() {
  const name = 'saved-pool.test.dx'
  const path = join(cwd, name)
  const directory = join(cache, 'dx-test-v1')
  mkdirSync(directory, {recursive: true})
  const prior = new Set(readdirSync(directory))
  const helpers = Array.from({length: 1024}, (_, i) => `(fn f${i} [] bool/T true)`).join('\n')
  const terms = Array.from({length: 32}, (_, i) => `(= (text/code-unit-at "unit${i}" 0) 117)`).join('\n    ')
  const suite = value => `(import std/text)
${helpers}
(global (mut count) i32/T 0)
(test "saved pool" [seed]
  (do (global/set count (+ (global/get count) 1))
    (and (= (global/get count) 1) ${terms}
      (= (text/code-unit-at "${value}" 1) 56898))))`
  const run = status => compareAt(cwd, status, '--filter', 'saved pool', '--cases', '3', name)
  writeFileSync(path, suite('🙂'), {flag: 'wx'})
  await run(0)
  const files = readdirSync(directory).filter(item => !prior.has(item) && item.endsWith('.wasm'))
  assert.equal(files.length, 2)
  const saved = join(directory, files[0])
  const original = readFileSync(saved)
  const data = bytes => {
    const module = new WebAssembly.Module(bytes)
    assert.deepEqual(WebAssembly.Module.imports(module), [{module: 'dx', name: 'text', kind: 'memory'}])
    const pools = WebAssembly.Module.customSections(module, 'dx.test-pool')
    assert.equal(pools.length, 1)
    return Buffer.from(pools[0])
  }
  const before = data(original)
  assert.ok(before.includes(Buffer.from('🙂', 'utf16le')))
  // A damaged pool must force a rebuild even if its module prefix still matches.
  const damaged = Buffer.from(original)
  damaged[damaged.length - 1] ^= 1
  writeFileSync(saved, damaged)
  await run(0)
  assert.deepEqual(readFileSync(saved), original)
  change(path, suite('🙃'))
  await run(1)
  assert.notDeepEqual(data(readFileSync(saved)), before)
  change(path, suite('🙂'))
  await run(0)
  assert.deepEqual(readFileSync(saved), original)

  // A first save carries the pool in the module and subsequent edits replace only live data.
  const records = join(cache, 'dx-resident-v1')
  mkdirSync(records, {recursive: true})
  const known = new Set(readdirSync(records))
  const edit = value => change(path, suite(value).replace('(and (= (global/get count)',
    `(and (= (text/code-unit-length "${'x'.repeat(135000)}") 135000) (= (global/get count)`))
  const session = script => resident(['--filter', 'saved pool', '--cases', '3'], blocked, script, name)
  edit('🙂')
  const exercise = async check => {
    await check(0)
    edit('🙃')
    await check(1)
    edit('🙂')
    await check(0)
  }
  await session(exercise)
  const fresh = readdirSync(records).filter(item => !known.has(item))
  assert.equal(fresh.length, 1)
  const record = join(records, fresh[0])
  const image = readFileSync(record)
  const inode = statSync(record).ino
  const literal = data(image.subarray(image.indexOf(10, 64) + 1))
  assert.ok(literal.includes(Buffer.from('🙂', 'utf16le')))
  const hints = JSON.parse(image.subarray(64, image.indexOf(10, 64)).toString().split('\t')[1])
  assert.equal(hints[0][0], 'slots')
  assert.ok(hints[0][4].length >= 6)
  const source = readFileSync(path, 'utf8')
  await session(async (check, next, input) => {
    await check(0)
    // The first report after a restore must use the changed text and report the failing seed.
    edit('🙃')
    input.write('results\n')
    const reply = await next()
    assert.equal(reply.status, 1)
    assert.equal(reply.outcome, 'failed')
    assert.deepEqual(reply.results, [
      {label: 'saved pool', line: 1028, column: 3, outcome: 'false', cases: 1, seed: 0}
    ])
    edit('🙂')
    await check(0)
    // Resizing the first table moves every cached string in the private memory.
    const resize = values => change(path, source.replace('(= (global/get count) 1)',
      values.map(value => `(= (global/get count) ${value})`).join(' ')))
    resize([1, 1, 1])
    await check(0)
    resize([1, 2])
    await check(1)
    resize([1])
    await check(0)
    // Both replacements use the original saved suffix across growth, failure and undo.
    const replace = (first, last) => change(path, source.replace('"unit0"', `"${first}"`).replace('"unit31"', `"${last}"`))
    replace('u', 'u🙂🇵🇱')
    await check(0)
    replace('u', 'x🙂🇵🇱')
    await check(1)
    replace('unit0', 'unit31')
    await check(0)
    edit('🙃')
    await check(1)
    edit('🙂')
    await check(0)
  })
  assert.equal(statSync(record).ino, inode)
  const corrupt = Buffer.from(image)
  corrupt[corrupt.length - 1] ^= 1
  writeFileSync(record, corrupt)
  await session(async check => { await check(0) })
  assert.deepEqual(readFileSync(record), image)
  // The saved source is stale even when the executable prefix is still identical.
  edit('🙃')
  await session(async check => { await check(1) })
  const replaced = readFileSync(record)
  assert.ok(data(replaced.subarray(replaced.indexOf(10, 64) + 1)).includes(Buffer.from('🙃', 'utf16le')))

  // Mutating a pool in one property case must not affect another seed or a sibling suite.
  const body = execFileSync('wasm-tools', ['parse'], {input: `(module
    (import "dx" "text" (memory 0))
    (func $check (param i32) (result i32)
      (i32.load8_u (i32.const 0))
      (i32.store8 (i32.const 0) (i32.const 0)))
    (table (export "dx.test:pool") 1 funcref)
    (elem (i32.const 0) $check))`})
  const stage = value => {
    const dir = mkdtempSync(join(cwd, 'pool '))
    const label = Buffer.from('dx.test-pool')
    const section = Buffer.concat([Buffer.of(0, label.length + 3, label.length), label, Buffer.of(value, 0)])
    writeFileSync(join(dir, 'suite.wasm'), Buffer.concat([body, section]), {flag: 'wx'})
    return dir
  }
  const result = execFileSync(host, ['--batch', '7', '3', '2', stage(1), stage(0)],
    {env: blocked, encoding: 'utf8'})
  assert.deepEqual(result.trim().split('\n').map(line => JSON.parse(line)[0].slice(0, 3)),
    [[true, 0, ''], [true, 0, 'returned false']])
}

async function focused() {
  writeFileSync(dependency, '(export/fn value [] i32/T 42)', {flag: 'wx'})
  const source = `(import leaf)
(import std/text)
(global (mut n) i32/T 0)
(test "fresh" [seed] (let old (global/get n) (do (global/set n seed) (= old 0))))
(test "value" (= (leaf/value) 42))
(test "emoji" (text/= "abc🙂" "abc🙃"))
(test "wide" (i64/= (i64/literal "9007199254740993") (i64/literal "-1")))
(test "trap" (trap))
(test "wrap" [seed] (= seed 2147483647))`
  writeFileSync(entry, source, {flag: 'wx'})
  const outcomes = await compare(1, '--cases', '3', '--seed', '2147483647')
  // Extra metadata must leave scheduling results and declaration order unchanged.
  const cacheDir = join(cache, 'dx-test-v1')
  const full = join(cacheDir, readdirSync(cacheDir).find(name => name.endsWith('.wasm')))
  // The reporter needs the source for failures but no second copy of suite.wasm.
  const stage = mkdtempSync(join(cwd, 'source only '))
  writeFileSync(join(stage, 'source'), source, {flag: 'wx'})
  const report = path => spawnSync(host, ['--report', stage, '5', join(checkout, 'lib/test-output.wasm'),
    file, '', '2147483647', '3', path, '2147483647', '3'], {env: blocked, encoding: 'utf8'})
  const {status, stdout, stderr} = report(full)
  assert.deepEqual({status, stdout, stderr}, outcomes)
  // A corrupt listing cannot add another line to the results stream.
  const broken = join(cwd, 'broken-list.wasm')
  const bytes = readFileSync(full)
  const offset = bytes.indexOf('dx.test-list[')
  assert.ok(offset > 0)
  bytes[offset + 'dx.test-list'.length] = 10
  writeFileSync(broken, bytes, {flag: 'wx'})
  const rejected = report(broken)
  assert.deepEqual([rejected.status, rejected.stdout], [1, ''])
  const padded = join(cwd, 'large.wasm')
  writeFileSync(padded, Buffer.concat([readFileSync(full), Buffer.of(0, 0x80, 0x80, 0x10), Buffer.alloc(262144)]),
    {flag: 'wx'})
  const rows = path => execFileSync(host, [path, '2147483647', '3'], {env: blocked})
  assert.deepEqual(rows(padded), rows(full))
  // Metadata can change without changing execution, but it cannot hide a malformed tail.
  const decorated = join(cwd, 'decorated.wasm')
  const metadata = Buffer.from('\x00\x0b\x09dx.inputs!')
  const extended = Buffer.concat([readFileSync(full), metadata])
  writeFileSync(decorated, extended, {flag: 'wx'})
  assert.deepEqual(rows(decorated), rows(full))
  for (const tail of [Buffer.of(0), Buffer.of(0, 0x80), Buffer.of(0, 0x80, 0x80, 0x80, 0x80, 16),
    Buffer.of(0, 12, 9), Buffer.of(0, 2, 1, 255), Buffer.of(10, 1, 0)]) {
    writeFileSync(decorated, Buffer.concat([extended, tail]))
    const invalid = spawnSync(host, [decorated, '0', '1'], {env: blocked})
    assert.equal(invalid.status, 1, tail.toString('hex'))
    assert.equal(invalid.stdout.length, 0)
  }
  // A reporter failure after execution must never return the preflight fallback status.
  const reporter = join(cwd, 'exit.wasm')
  const exit = execFileSync('wasm-tools', ['parse'], {input: `(module
    (import "wasi_snapshot_preview1" "proc_exit" (func $exit (param i32)))
    (memory (export "memory") 1)
    (func (export "_start") (call $exit (i32.const 2))))`})
  writeFileSync(reporter, exit, {flag: 'wx'})
  const failed = spawnSync(host, ['--report', cwd, '1', reporter, full, '0', '1'],
    {env: blocked, encoding: 'utf8'})
  assert.deepEqual([failed.status, failed.stdout, failed.stderr], [1, '', ''])
  // A later host import must redirect the batch before the first suite runs.
  const stages = ['first', 'second'].map(name => mkdtempSync(join(cwd, name)))
  const imported = Buffer.of(0, 97, 115, 109, 1, 0, 0, 0, 2, 8, 1, 1, 109, 1, 103, 3, 127, 0)
  assert.ok(WebAssembly.validate(imported))
  writeFileSync(join(stages[0], 'suite.wasm'), readFileSync(full), {flag: 'wx'})
  writeFileSync(join(stages[1], 'suite.wasm'), imported, {flag: 'wx'})
  for (const mode of ['--batch', '--page']) {
    const batch = spawnSync(host, [mode, '0', '1', '2', ...stages], {env: blocked})
    assert.equal(batch.status, 2)
    assert.equal(batch.stdout.length, 0)
  }
  // Instantiating this suite before the whole batch is accepted would trap.
  const early = mkdtempSync(join(cwd, 'early'))
  const missing = mkdtempSync(join(cwd, 'missing'))
  const startTrap = execFileSync('wasm-tools', ['parse'], {input: `(module
    (table (export "dx.test:early") 1 funcref)
    (func $start unreachable) (start $start))`})
  writeFileSync(join(early, 'suite.wasm'), startTrap, {flag: 'wx'})
  // The first input error decides between a file failure and a request for fallback.
  for (const mode of ['--batch', '--page']) {
    for (const jobs of ['1', '2', '12', '32']) {
      for (const [status, left, right] of [[1, missing, stages[1]], [2, stages[1], missing]]) {
        const result = spawnSync(host,
          [mode, '0', '1', jobs, early, stages[0], left, right], {env: blocked, encoding: 'utf8'})
        const error = status === 1 ? `${missing}/suite.wasm: No such file or directory\n` : ''
        assert.deepEqual([result.status, result.stdout, result.stderr], [status, '', error])
      }
    }
  }
  // Cross a suite boundary with properties, seed wraparound, traps and a mix of module sizes.
  writeFileSync(join(stages[1], 'suite.wasm'), readFileSync(padded))
  const expected = execFileSync(host, ['--batch', '2147483647', '3', '1', stages[0]], {env: blocked})
  assert.deepEqual(rows(full), expected)
  for (const jobs of ['1', '2', '12', '32']) {
    const results = execFileSync(host, ['--batch', '2147483647', '3', jobs, ...stages], {env: blocked})
    assert.deepEqual(results, Buffer.concat([expected, expected]))
  }
  await compare(0, '--filter', 'fresh')
  await compare(1, '--filter', 'missing λ')
  await compare(0, '--filter', 'value')
  const dir = join(cache, 'dx-test-v1')
  const records = readdirSync(dir).filter(name => name.endsWith('.wasm')).map(name => join(dir, name))
  // Each compiler selection retains a full suite and two filtered builds.
  assert.equal(records.length, 6)
  for (const path of records) utimesSync(path, 1, 1)
  // Swapping valid keys must recover the original slots without recompiling either suite.
  const whole = join(dir, file + '.key')
  const selected = join(dir, file + '.selected.key')
  const fullKey = readFileSync(whole, 'utf8')
  const filteredKey = readFileSync(selected, 'utf8')
  assert.notEqual(fullKey, filteredKey)
  writeFileSync(whole, filteredKey)
  writeFileSync(selected, fullKey)
  await compare(1, '--filter', 'missing λ')
  assert.equal(readFileSync(selected, 'utf8'), filteredKey)
  await compare(0, '--filter', 'value')
  await compare(1, '--cases', '3', '--seed', '2147483647')
  assert.equal(readFileSync(whole, 'utf8'), fullKey)
  assert.ok(records.every(path => statSync(path).mtimeMs === 1000))
  // A changed filter hint cannot make a passing selection stand in for a failing one.
  const hints = readdirSync(dir).filter(name => name.endsWith('.inputs')).map(name => join(dir, name))
  for (const hint of hints) {
    const text = readFileSync(hint, 'utf8')
    if (text.startsWith('value ')) writeFileSync(hint, 'trap ' + text.slice(6))
  }
  await compare(1, '--filter', 'trap')
  for (const path of records) writeFileSync(path, readFileSync(path).subarray(0, 8))
  await compare(0, '--filter', 'value')
  assert.equal(records.filter(path => statSync(path).size > 8).length, 2)
  writeFileSync(dependency, '(export/fn value [] i32/T 41)')
  utimesSync(dependency, 1, 1)
  await compare(1, '--filter', 'value')
  await compare(0, '--filter', 'fresh')
  await compare(1, '--filter', 'value')
  assert.equal(readdirSync(dir).filter(name => name.endsWith('.wasm')).length, 6)
  // Identical code still reports the new line of a failed comparison.
  writeFileSync(entry, '\n\n' + source)
  await compare(1, '--filter', 'value')
  writeFileSync(entry, source + '\n(test "broken" absent)')
  utimesSync(entry, 1, 1)
  await compare(1, '--filter', 'value')
  await compare(1, '--filter', 'fresh')
  writeFileSync(entry, '')
  await compare(1)
  // A cold focused suite can evaluate an import before any discovery or resident session.
  writeFileSync(entry, '(import leaf)\n(test "computed" (= (compile (+ (leaf/value) 1)) 42))')
  await compare(0)
  await compare(0, '--filter', 'computed')
  writeFileSync(dependency, '(export/fn value [] i32/T 40)')
  utimesSync(dependency, 1, 1)
  await compare(1, '--filter', 'computed')
  writeFileSync(entry, '(test "computed" (= (compile (i32/div 1 0)) 42))')
  await compare(1)
  // A filtered suite can eliminate a host requirement.
  writeFileSync(entry, '(export/import/fn read "extra" "read" [] bool/T) (test "pure" true) (test "foreign" (read))')
  await compare(0, '--filter', 'pure')
  const fallback = spawnSync(launcher, ['test', file], {cwd, env, encoding: 'utf8'})
  assert.equal(fallback.status, 1)
  assert.match(fallback.stderr, /Missing test host function "extra" "read"/)
  await compare(0, '--filter', 'pure')
  // Keep quoted filters on one metadata line and treat shell punctuation as data.
  writeFileSync(entry, '(test "a [x]*" true) (test "λ value" false)')
  for (let round = 0; round < 2; round++) {
    await compare(0, '--filter', 'a [x]*')
    await compare(1, '--filter', 'λ value')
  }
  assert.equal(readdirSync(dir).filter(name => name.endsWith('.wasm')).length, 6)
}

const missingDisplay = {ok: false, diagnostic: 'missing native display helper'}

async function mixedStream(args, native, options, reference) {
  // Delay the LF of a split CRLF until after the first reply.
  const nested = '(array/literal _ (array/literal i32/T 42))'
  const requests = ['42', '"native"', '(+ 1 true)', '(f32/from-bits 1)', 'false', nested,
    '(if true (trap) ' + nested + ')', '(array/literal _ (array/literal text/T "π🌱"))',
    '(array/literal _ (array/literal bool/T false))', '(array/literal _ (i32x4/splat 0))',
    '(cli/println "blocked")', '(i32// 1 0)', nested, '43']
  const answers = reference(requests.join('\n')).trimEnd().split('\n')
  const child = spawn(host, native, {cwd, env: blocked, timeout: 15000})
  const closed = once(child, 'close')
  const lines = protocolLines(child.stdout)
  let errors = ''
  child.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk })
  try {
    child.stdin.write(requests[0] + '\r')
    assert.equal((await lines.next()).value, answers[0])
    child.stdin.write('\n' + requests.slice(1, 3).join('\r') + '\r')
    for (const answer of answers.slice(1, 3)) assert.equal((await lines.next()).value, answer)
    child.stdin.end(requests.slice(3).join('\r\n'))
    for (const answer of answers.slice(3)) assert.equal((await lines.next()).value, answer)
    assert.ok((await lines.next()).done)
    assert.deepEqual(await closed, [0, null])
    assert.equal(errors, '')
  } finally {
    child.kill()
    await closed
  }
  // A large expression must leave the next scalar intact even when no display helpers are installed.
  const large = [JSON.stringify('π🌱'.repeat(16000)), '42', '"again"'].join('\n')
  const run = argv => execFileSync(host, argv, {...options, env: blocked, input: large})
  assert.equal(run(native), reference(large))
  assert.deepEqual(run(args).trimEnd().split('\n').map(line => JSON.parse(line)), [missingDisplay, JSON.parse(answers[0]), missingDisplay])
}

// Invoke the hosted evaluator directly so the launcher cannot select a native reference.
function pipedEvaluation(evaluate, native, options, installed) {
  const args = evaluate.slice(0, -1)
  const plain = ['--eval-stream', '--lines',
    ...native.slice(1).map(arg => arg === '--stream' ? '--lines' : arg)]
  const scalar = '; ignored\r\n(+ 20\r 22)\n(unknown\n\ufeff:cancel\u00a0\n(+ 1\n true)\n(i32// 1 0)\n42'
  const nested = '(array/literal _ (array/literal text/T "a🌱"))'
  const helpers = ['(list/prepend 1\n (list/empty))', '(list/of-array (array/repeat "π" 17))',
    '(pair/make "π"\n "🌱")', '(text/split-once "a=b"\n "=")', '(array/repeat "🌱" 17)', '(i32x4/splat 1)',
    '(variant (result/T i32/T text/T) Err "error")', '(if true (trap) "")',
    '(text/split-once "k=a" "=")', '(text/split-once "k=🌱" "=")', '(text/split-once "k=b" "=")', 'false'].join('\n')
  for (const [input, status, command, argv] of [
    [scalar, 0, launcher, args],
    [scalar, 0, launcher, ['eval', '--compiler', compiler, ...args.slice(1)]],
    [scalar + '\n(+ 1\n  (*', 1, launcher, args],
    ['(\n\u0085:cancel\n', 1, launcher, args],
    [helpers, 0, host, plain],
    [nullableRoots.slice(0, 10).join('\n'), 0, host, plain],
    [helpers + '\n' + nested + '\n(if true (trap) ' + nested + ')\n42', 0, installed, args],
    [Buffer.from([34, 0x80, 34, 13, 10, 52, 50]), 0, installed, args],
  ]) {
    const expected = spawnSync(process.execPath, [join(checkout, 'tools/eval.mjs'), '--compiler', compiler,
      ...args.slice(1)], {...options, input})
    const actual = spawnSync(command, argv, {...options, input, env: blocked})
    assert.equal(expected.status, status, expected.stderr)
    assert.equal(actual.status, status, actual.stderr)
    assert.equal(actual.stdout, expected.stdout)
    assert.equal(actual.stderr, expected.stderr)
  }
}

// Recheck transitive sources even when the expression and import names stay identical.
async function repeatedExpression(runtime) {
  const directory = join(cwd, 'repeated imports')
  mkdirSync(directory)
  const leaf = join(directory, 'leaf.dx')
  writeFileSync(join(directory, 'demo.dx'), '(import std/leaf) (export/fn read [] i32/T (leaf/get))', {flag: 'wx'})
  const pure = n => `(export/fn get [] i32/T ${n})`
  writeFileSync(leaf, pure(41), {flag: 'wx'})
  const child = spawn(host, ['--eval-stream', 'wasmtime', ...runtime, '--dir', directory + '::std',
    compiler, '--std', 'eval-once', '--', '--stream', 'std/demo'], {cwd, env: blocked, timeout: 15000})
  const lines = protocolLines(child.stdout)
  const closed = once(child, 'close')
  async function read() {
    child.stdin.write('(demo/read)\n')
    return JSON.parse((await lines.next()).value)
  }
  try {
    const first = {ok: true, type: 'i32/T', value: '41'}
    assert.deepEqual(await read(), first)
    assert.deepEqual(await read(), first)
    writeFileSync(leaf, pure(42))
    assert.deepEqual(await read(), {...first, value: '42'})
    renameSync(leaf, join(directory, 'saved.dx'))
    symlinkSync('saved.dx', leaf)
    assert.equal((await read()).ok, false)
    rmSync(leaf)
    renameSync(join(directory, 'saved.dx'), leaf)
    assert.deepEqual(await read(), {...first, value: '42'})
    writeFileSync(leaf, '(export/import/fn poll "host" "poll" [] i32/T) (export/fn get [] i32/T (poll))')
    assert.match((await read()).diagnostic, /cannot verify :effects \[\]/)
    writeFileSync(leaf, pure(41))
    assert.deepEqual(await read(), first)
    child.stdin.end()
    assert.deepEqual(await closed, [0, null])
  } finally {
    if (child.exitCode === null) child.kill()
    await closed
  }
}

// Give the host a private cache while the compiler keeps its usual configuration.
function displayCache(native, options, reference) {
  const root = join(cwd, 'display-cache')
  const config = join(root, 'config')
  const cache = join(root, 'cache')
  const settings = join(config, 'wasmtime/config.toml')
  mkdirSync(join(config, 'wasmtime'), {recursive: true})
  const args = [...native]
  const reset = ['env', '-u', 'XDG_CACHE_HOME', '-u', 'XDG_CONFIG_HOME']
  for (const key of ['XDG_CACHE_HOME', 'XDG_CONFIG_HOME']) {
    if (blocked[key] !== undefined) reset.push(key + '=' + blocked[key])
  }
  args.splice(args.indexOf('wasmtime'), 0, ...reset)
  const edits = ['"one"', '"π🌱"', '(if true (trap) "hidden")', '"two"', '42'].join('\n')
  const expected = reference(edits)
  const run = (input, extra = {}) => {
    const env = {...blocked, XDG_CACHE_HOME: cache, XDG_CONFIG_HOME: config, DX_NATIVE_CACHE: '1', ...extra}
    assert.equal(execFileSync(host, args, {...options, env, input}), input === edits ? expected : reference(input))
  }
  run(edits, {DX_NATIVE_CACHE: '0'})
  run(edits, {XDG_CONFIG_HOME: 'relative'})
  writeFileSync(settings, '[cache\n', {flag: 'wx'})
  run(edits)
  rmSync(settings)
  run('42\n(+ 1 2)\n(i32// 1 0)\n43')
  assert.ok(!existsSync(cache))

  const sdk = env.WASMTIME_C_API || join(env.XDG_DATA_HOME || join(env.HOME, '.local/share'), 'dx/wasmtime-v48.0.11')
  const supported = /^#define WASMTIME_FEATURE_CACHE\b/m.test(readFileSync(join(sdk, 'include/wasmtime/conf.h'), 'utf8'))
  function modules() {
    if (!supported) return []
    const dir = join(cache, 'wasmtime/modules')
    return readdirSync(dir, {recursive: true}).filter(name => !name.includes('.') && statSync(join(dir, name)).isFile()).sort()
  }
  run(edits)
  const first = modules()
  assert.equal(first.length, supported ? 1 : 0)
  run('"three"\n"four"\n(+ 8 9)')
  assert.deepEqual(modules(), first)
  run('(array/literal _ (array/literal _ true))')
  assert.equal(modules().length, supported ? 2 : 0)
}

// Finish every reader before the missing-helper checks modify the files.
async function compareStreams(native, evaluate, options, inputs) {
  const tasks = []
  const outputs = {}
  for (const [name, {input, extra = []}] of Object.entries(inputs)) {
    const imports = [...evaluate.slice(1, -1), ...extra.flatMap(path => ['--import', path]), '--stdio']
    const hosted = [join(checkout, 'tools/eval.mjs'), '--compiler', compiler, ...imports]
    const pair = {}
    outputs[name] = pair
    function schedule(key, command, args, env) {
      tasks.push(() => new Promise((resolve, reject) => {
        let failure
        const child = execFile(command, args, {cwd, env}, (error, stdout) => {
          clearTimeout(watchdog)
          if (error || failure) return reject(failure ?? error)
          pair[key] = stdout
          resolve()
        })
        // Bound silence while a long sequence is producing results under load.
        const watchdog = setTimeout(() => {
          failure ??= new Error(`Timed out waiting for ${key} evaluation output for ${name}`)
          child.kill()
        }, options.timeout)
        child.stdout.on('data', () => watchdog.refresh())
        child.stdin.on('error', error => { failure ??= error })
        child.stdin.end(input)
      }))
    }
    schedule('native', host, [...native, ...extra], blocked)
    schedule('hosted', process.execPath, hosted, options.env)
  }
  await runPool(tasks, Math.min(jobs, 8), run => run())
  for (const pair of Object.values(outputs)) assert.equal(pair.native, pair.hosted)
  return name => outputs[name].native.trimEnd().split('\n').map(line => JSON.parse(line))
}

// Wasmtime caches the compiler separately for each initial heap size.
function checkEvaluationCalls(log, ...modes) {
  assert.equal(readFileSync(log, 'utf8'), modes.map(mode => `${workerHeap} ${mode}\n`).join(''))
}

// Wait for each reply before sending the next request so a stuck guest cannot hide behind EOF.
async function checkDeadlines(timed, options, general, complete) {
  const path = join(timed, 'dx')
  const log = join(cwd, 'timed compiler.calls')
  const traced = {...blocked, DX_TEST_TRACE: log, PATH: join(checkout, 'trace-engine') + ':' + blocked.PATH}
  const args = ['eval', '--timeout', '50', '--stdio']
  const loop = '(while true ())'
  const timeout = {ok: false, diagnostic: 'execution timed out after 50 ms'}
  const answer = {ok: true, type: 'i32/T', value: '42'}
  const child = spawn(path, args, {cwd, env: traced, timeout: 15000})
  const closed = once(child, 'close')
  const replies = protocolLines(child.stdout)
  let errors = ''
  child.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk })
  async function request(source, expected) {
    child.stdin.write(source + '\n')
    const line = await replies.next()
    assert.equal(line.done, false, errors || source)
    assert.deepEqual(JSON.parse(line.value), expected, source)
  }
  try {
    await request(loop, timeout)
    await request(loop, timeout)
    await request('(+ 40 2)', answer)
    await request('(do (while true ()) "x")', timeout)
    await request('(do (i32/% 1 0) "x")', {ok: false, diagnostic: 'remainder by zero'})
    await new Promise(resolve => setTimeout(resolve, 100))
    await request('"ready"', {ok: true, type: 'text/T', value: '"ready"'})
    await request('(i32// 1 0)', {ok: false, diagnostic: 'divide by zero'})
    await request('42', answer)
    child.stdin.end()
    assert.equal((await replies.next()).done, true)
    assert.deepEqual(await closed, [0, null])
    assert.equal(errors, '')
    checkEvaluationCalls(log, '--stream')
  } finally {
    child.kill()
    await closed
  }
  const lines = spawnSync(path, args.slice(0, -1), {...options, env: blocked, input: loop + '\n(+ 40\n2)\n'})
  assert.equal(lines.status, 0, lines.stderr)
  assert.equal(lines.stdout, '42 : i32/T\n')
  assert.equal(lines.stderr, timeout.diagnostic + '\n')
  const input = '(do ' + loop + ' ' + general + ')\n42\n'
  const mixed = () => execFileSync(path, args, {...options, env: blocked, input}).trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(mixed(), [missingDisplay, answer])
  complete()
  assert.deepEqual(mixed(), [timeout, answer])
}

function report(name, start) {
  if (values.timings) console.error(`test-host/${name} ${((performance.now() - start) / 1000).toFixed(3)}s`)
}

async function scalarStream() {
  const input = ['42', '42', '43', 'false', '()', '(i64/literal "-9223372036854775808")',
    '(text/code-unit-length "a🌱")', '(i32// 1 0)', '(i32/% 1 0)', '(i32// -2147483648 -1)',
    '(if true (trap) 42)', '(if true (trap) 42)', '(array/get (array/literal i32/T) 1)', '(+ 1 true)',
    '(cli/println "blocked")', '42'].join('\n')
  const options = {cwd, env: {...env, DX_COMPILER: compiler}, input, encoding: 'utf8', timeout: 15000}
  const evaluate = ['eval', '--import', 'std/text', '--import', 'std/cli', '--import', 'std/option', '--import', 'std/result',
    '--import', 'std/pair', '--import', 'std/list', '--stdio']
  const reference = input => execFileSync(process.execPath, [join(checkout, 'tools/eval.mjs'), '--compiler', compiler,
    ...evaluate.slice(1)], {...options, input})
  const scalarOutput = reference(input)
  // The first automatic selection rebuilds the checkout compiler before starting the worker.
  // Give it the same cold start allowance as a changed compiler and keep the warm stream bounded.
  const cold = performance.now()
  assert.equal(execFileSync(launcher, evaluate, {...options, env: blocked, timeout: 60000}), scalarOutput)
  report('checkout-eval', cold)
  assert.equal(execFileSync(launcher, ['eval', '--timeout', '100', ...evaluate.slice(1)], {...options, env: blocked}), scalarOutput)
  // The same compiler bytes and engine need just the worker even at a different compiler path.
  const log = join(cwd, 'compiler.calls')
  const selected = join(cwd, 'selected.wasm')
  cpSync(compiler, selected, {force: false, errorOnExist: true})
  const traced = {...blocked, DX_COMPILER: selected, DX_TEST_TRACE: log,
    PATH: join(checkout, 'trace-engine') + ':' + blocked.PATH}
  assert.equal(execFileSync(launcher, evaluate, {...options, env: traced}), scalarOutput)
  checkEvaluationCalls(log, '--stream')
  // A custom section changes the selected bytes while preserving the protocol.
  writeFileSync(selected, Buffer.from([0, 1, 0]), {flag: 'a'})
  // The probe and the worker must share one cold compilation of the changed bytes.
  assert.equal(execFileSync(launcher, evaluate, {...options, env: traced, timeout: 60000}), scalarOutput)
  checkEvaluationCalls(log, '--stream', '--lines', '--stream')
  // An incompatible compiler must hand the entire stream back to the hosted evaluator.
  const legacy = join(cwd, 'legacy')
  mkdirSync(legacy)
  writeFileSync(join(legacy, 'wasmtime'), '#!/bin/sh\ncat >/dev/null\necho unsupported\n', {flag: 'wx', mode: 0o755})
  writeFileSync(join(legacy, 'node'), '#!/bin/sh\ncat\n', {flag: 'wx', mode: 0o755})
  const fallback = {...env, DX_COMPILER: compiler, PATH: legacy + ':' + env.PATH}
  assert.equal(execFileSync(launcher, evaluate, {...options, env: fallback}), input)
  const runtime = ['run', '-W', 'gc=y,function-references=y,tail-call=y,exceptions=y']
  const stream = ['--dir', join(checkout, 'std') + '::std', compiler, '--std', 'eval-once', '--', '--stream',
    'std/text', 'std/cli', 'std/option', 'std/result', 'std/pair', 'std/list']
  const args = ['--eval-stream', 'wasmtime', ...runtime, ...stream]
  assert.equal(execFileSync(host, args, {...options, env: blocked}), scalarOutput)
  assert.deepEqual(JSON.parse(execFileSync(host, args, {...options, env: blocked, input: '"hello"'})), missingDisplay)

  const readers = readFileSync(join(checkout, 'tools/eval-helpers.txt'), 'utf8').trimEnd().split('\n')
  const helper = name => join(cwd, 'eval-' + name + '.wasm')
  const nativeStream = names => ['--eval-stream', ...names.flatMap(name => ['--helper', name, helper(name)]),
    'wasmtime', ...runtime, '--env', 'DX_EVAL_HELPERS', ...stream]
  const build = [...runtime, '--dir', join(checkout, 'tools') + '::.', '--dir', join(checkout, 'std') + '::std',
    compiler, '--std-preopen', '--entry']
  const run = args => execFileSync('wasmtime', [...build, ...args], {cwd, env: blocked, input: ''})
  const [first, ...entries] = readers.map(name => 'eval-' + name + '.dx')
  const batch = run([first, 'build', '--', '--batch', ...entries])
  writeFileSync(join(cwd, 'unpack.wasm'), run(['unpack-builds.dx', 'build']), {flag: 'wx'})
  execFileSync('wasmtime', [...runtime, '--dir', '.', 'unpack.wasm', ...readers.map(name => 'eval-' + name + '.wasm')],
    {cwd, env: blocked, input: batch})
  // Use a private installation so concurrent checks keep their own set of helpers.
  const timed = join(cwd, 'timed')
  mkdirSync(join(timed, 'lib'), {recursive: true})
  mkdirSync(join(timed, 'tools'))
  for (const path of ['dx', 'tools/eval-command.sh', 'tools/eval-helpers.txt', 'lib/test-host']) {
    cpSync(join(checkout, path), join(timed, path), {force: false, errorOnExist: true})
  }
  const installHelper = name => cpSync(helper(name), join(timed, 'lib', 'eval-' + name + '.wasm'), {force: false, errorOnExist: true})
  const initial = ['text', 'text-array']
  for (const name of initial) installHelper(name)
  const deadline = (expr, status, expected, ms = '50') => {
    const child = spawnSync(join(timed, 'dx'), ['eval', '--compiler', compiler, '--timeout', ms, expr],
      {...options, env: blocked, input: '', timeout: 5000})
    assert.equal(child.status, status, expr + ': ' + (child.error ?? child.stderr))
    assert.equal(child.stdout, status ? '' : expected + '\n')
    assert.equal(child.stderr, status ? expected + '\n' : '')
  }
  deadline('(while true ())', 1, 'execution timed out after 50 ms')
  deadline('(do (while true ()) "literal")', 1, 'execution timed out after 50 ms')
  deadline('(do (i32/% 1 0) "literal")', 1, 'remainder by zero')
  deadline('"π🌱"', 0, '"π🌱" : text/T', '2147483647')
  deadline('(array/literal text/T "one" "two")', 0, '["one" "two"] : (array/T text/T)')
  deadline('(+ 40 2)', 0, '42 : i32/T')
  deadline('42', 2, '--timeout expects an integer from 1 to 2147483647 milliseconds', '2147483648')
  cpSync(compiler, join(timed, 'lib/dx.wasm'), {force: false, errorOnExist: true})
  // The private installation deliberately omits the recursive array helper.
  symlinkSync(join(checkout, 'std'), join(timed, 'std'))
  const installed = join(timed, 'dx')
  // The installed launcher probes an external compiler without the checkout's host script.
  const installedLog = join(cwd, 'installed.calls')
  assert.equal(execFileSync(installed, evaluate, {...options, env: {...traced, DX_TEST_TRACE: installedLog}}), scalarOutput)
  checkEvaluationCalls(installedLog, '--lines', '--stream')
  const general = '(array/literal _ (text/builder))'
  const mixedInput = [input, general, general, '(if true (trap) ' + general + ')', '43', general].join('\r\n')
  const partialOutput = execFileSync(installed, evaluate, {...options, env: blocked, input: mixedInput})
  const missingLine = JSON.stringify(missingDisplay) + '\n'
  assert.equal(partialOutput, scalarOutput + missingLine.repeat(3) + reference('43') + missingLine)
  const plain = spawnSync(installed, evaluate.slice(0, -1), {...options, env: blocked, input: '42\n' + general + '\n43\n'})
  assert.equal(plain.status, 0)
  assert.equal(plain.stdout, '42 : i32/T\n43 : i32/T\n')
  assert.equal(plain.stderr, missingDisplay.diagnostic + '\n')
  await checkDeadlines(timed, options, '(array/literal _ (i32x4/splat 0))', () => {
    for (const name of readers) if (!initial.includes(name)) installHelper(name)
  })
  assert.equal(execFileSync(installed, evaluate, {...options, env: blocked, input: mixedInput}), reference(mixedInput))
  const mixed = ['""', '"a🌱 : text/T"', '42', '(text/format "a" "b")',
    '(ref/cast text/T (u16-array/literal 55296 61 56320 34 92 10 0))',
    '(if true (trap) "hidden")', '(if (= (i32/% 1 0) 0) "a" "b")',
    '"recovered"', '"recovered"', '(cli/println "blocked")',
    '(ref/null text/T)', '(ref/nullable "null")', '(ref/nullable "🌱")', '(if true (trap) (ref/null text/T))',
    '(i31/from-i32 1073741824)', '(i31/from-i32 -1073741825)', '(ref/null i31/T)',
    '(ref/nullable (i31/from-i32 2147483647))', '(if true (trap) (ref/null i31/T))',
    '(f32/literal "0.1")', '(f32/from-bits -2147483648)', '(f32/from-bits 1)', '(f32/from-bits -1)',
    '(f32/from-bits 2139095040)', '(f32/from-bits -8388608)', '(if true (trap) (f32/from-bits 0))',
    '(f64/literal -0.0)', '(f64/from-bits 0 1)', '(f64/from-bits 2146435071 -1)', '(f64/from-bits -1 -1)',
    '(f64/from-bits 2146435072 0)', '(f64/from-bits -1048576 0)', '(if true (trap) (f64/literal 0.0))',
    JSON.stringify('π🌱\n'.repeat(12000)), 'false'].join('\n')
  const native = nativeStream(readers)
  displayCache(native, options, reference)
  const edits = [
    '"a"', '"🌱b"', '"🌱b"', '""', '"x\\ny"',
    '(text/code-unit-length "a")', '(text/code-unit-length "π🌱")', '(text/code-unit-length "λ")',
    '(text/split-once "a=b" "=")', '(text/split-once "a=🌱" "=")', '(text/split-once "missing" "=")',
    '(i32// 42 (text/code-unit-length "a"))', '(i32// 42 (text/code-unit-length ""))',
    '(i32// 42 (text/code-unit-length ""))', '(i32// 42 (text/code-unit-length "π🌱"))',
    '(array/literal _ "a" "b")', '(array/literal _ "c" "c")', '(array/literal _ "d" "e")',
    '0', '-2147483648', '2147483647', '0xffffffff', '2147483648', '1',
    '(+ 1 2)', '(+ -2147483648 -1)', '(+ 2147483647 1)', '(+ true 1)', '(+ 4 5)',
    '(= 1 0)', '(= 1 1)', '(= 0 0)', '(= 0 1)',
    '(i32// 10 2)', '(i32// -2147483648 -1)', '(i32// 5 0)', '(i32// 8 -2)',
    '(i32/% 4 2)', '(i32/% 1 0)', '(i32/% 6 5)',
    '(i64/literal "0")', '(i64/literal "-9223372036854775808")', '(i64/literal "9223372036854775807")',
    '(i64/literal "0xffffffffffffffff")', '(i64/literal "9223372036854775808")',
    '(f32/literal "1.25")', '(f32/literal "-0")', '(f32/literal "1e-45")',
    '(f64/literal 1e-7)', '(f64/literal -0.0)', '(f64/literal 5e-324)',
    '(pair/make (f64/literal 1.5) "a")', '(pair/make (f64/literal -0.0) "π🌱")',
    '(pair/make 1 (i64/literal "0"))', '(pair/make -2 (i64/literal "-4294967297"))',
    '(pair/make (i64/literal "1") "one")', '(pair/make (i64/literal "-9223372036854775808") "🌱")',
    '(pair/make 3 "first")', '(pair/make 4 "second")', '(pair/make 4 "second")',
    '(array/get (array/literal _ 11 22) 0)', '(array/get (array/literal _ 11 22) 1)',
    '(array/get (array/literal _ 11 22) 2)', '(array/get (array/literal _ 11 22) 0)',
    '(cli/println "denied")', '(cli/println "still denied")', '42',
  ].join('\n')
  // Reinterpret inside Wasm so a host float conversion cannot quiet a signaling NaN.
  const bits32 = [0, -2147483648, 1, 2139095040, 2139095041, -1]
  const bits64 = [[0, 0], [-2147483648, 0], [0, 1], [2146435072, 0], [2146435072, 42], [-1, -1]]
  const bitEdits = [...bits32.map(n => `(i32/reinterpret-f32 (f32/from-bits ${n}))`),
    ...bits64.map(([hi, lo]) => `(i64/reinterpret-f64 (f64/from-bits ${hi} ${lo}))`)].join('\n')
  pipedEvaluation(evaluate, native, options, installed)
  const boundary = [126, 127, 128, 129].flatMap(n => {
    const part = 'x'.repeat(n)
    return [
      '(variant (option/T text/T) Some "' + part + '")',
      '(variant (result/T text/T i32/T) Ok "' + part + '🌱")',
      '(variant (result/T i32/T text/T) Err "' + part + '🌱!")',
      '(variant (result/T text/T f64/T) Ok "' + part + '🌱")',
      '(variant (result/T i64/T text/T) Err "' + part + '🌱!")',
      '(pair/make "' + part + '🌱" "end")',
      '(pair/make "start" "' + part + '🌱")',
      '(variant (option/T (pair/T text/T unit/T)) Some (pair/make "' + part + '🌱" ()))',
      '(variant (option/T (pair/T bool/T text/T)) Some (pair/make true "' + part + '🌱"))',
      '(pair/make "' + part + '🌱" (i64/literal "-9223372036854775808"))',
      '(pair/make (f32/from-bits -1) "' + part + '🌱")',
      '(text/split-once "' + part + '🌱=a" "=")',
      '(text/split-once "a=' + part + '🌱" "=")',
    ]
  })
  const lists = [...listExpressions(), '42'].join('\n')
  const scalars = [
    ['bool/T', 'true'], ['unit/T', '()'], ['i31/T', '(i31/from-i32 1073741824)'],
    ['text/T', '(ref/cast text/T (u16-array/literal 0 34 92 55296))'],
    ['i32/T', '-2147483648'], ['i64/T', '(i64/literal "9223372036854775807")'],
    ['f32/T', '(f32/from-bits 1)'], ['f64/T', '(f64/literal -0.0)'],
  ]
  const optionalPairs = scalars.flatMap(([a, x]) => scalars.flatMap(([b, y]) => [
    `(variant (option/T (pair/T ${a} ${b})) None)`,
    `(variant (option/T (pair/T ${a} ${b})) Some (pair/make ${x} ${y}))`,
  ])).concat(nullablePairs).join('\n')
  const scalarConstructors = scalars.flatMap(([a, x]) => scalars.flatMap(([b, y]) => [
    `(pair/make ${x} ${y})`,
    `(variant (result/T ${a} ${b}) Ok ${x})`, `(variant (result/T ${a} ${b}) Err ${y})`,
  ]))
  const enums = ['(variant (option/T i32/T) Some -2147483648)', '(variant (option/T i32/T) None)',
    '(variant (option/T i64/T) Some (i64/literal "-9223372036854775808"))',
    '(variant (option/T f32/T) Some (f32/literal "0.1"))',
    '(variant (option/T f64/T) Some (f64/literal -0.0))',
    '(variant (option/T text/T) Some "literal \\"…")', '(variant (option/T text/T) None)',
    '(pair/make (ref/cast text/T (u16-array/literal 55296 34 92)) (ref/cast text/T (u16-array/literal 56320)))',
    '(text/split-once "a=b" "=")', '(text/split-once "missing" "=")',
    '(text/split-once (ref/cast text/T (u16-array/literal 55296 61 56320 34 92)) "=")',
    '(variant (result/T text/T i32/T) Err -1)', '(variant (result/T i32/T text/T) Ok 42)',
    '(variant (option/T bool/T) Some false)', '(variant (option/T bool/T) None)',
    '(variant (option/T bool/T) Some true)',
    '(variant (option/T unit/T) Some ())', '(variant (option/T unit/T) None)',
    '(result/of-option (variant (option/T i32/T) None) "missing")',
    '(variant (option/T i32/T) Some (i32// 1 0))', '(if true (trap) (variant (option/T text/T) None))',
    '(pair/make false ())', '(pair/make () false)', '(pair/make (if true (trap) ()) ())',
    '(variant (result/T bool/T unit/T) Ok false)', '(variant (result/T unit/T bool/T) Err false)',
    ...scalarConstructors,
    '(variant (result/T i64/T f32/T) Err (f32/from-bits -1))',
    '(variant (result/T f32/T i32/T) Ok (f32/from-bits 2139095040))',
    '(result/map (variant (result/T i32/T f32/T) Ok 42) (lambda [(n i32/T)] (i64/from-i32 n)))',
    ...referenceOptions, ...boundary, ...nullableResults, '42'].join('\n')
  const vectors = ['((vector/create i32/T))', '(vector/with-capacity 32 99)',
    '(let v (vector/with-capacity 32 99) (do (vector/push v 7) v))',
    '(vector/of-iter (iter/range 0 16))', '(vector/of-iter (iter/range 0 19))',
    '(vector/single "' + 'x'.repeat(126) + '🌱")', '(vector/single "' + 'x'.repeat(127) + '🌱")',
    '(vector/single (ref/nullable "' + 'x'.repeat(129) + '"))',
    '(let v (vector/with-capacity 20 (ref/null text/T)) (do (vector/push v (ref/null text/T)) ' +
      '(vector/push v (ref/nullable "null")) v))',
    '(vector/with-capacity 2 "' + 'x'.repeat(129) + '")',
    '(vector/of-iter (iter/map (iter/range 0 17) (lambda [_] "a")))',
    '(vector/single "a")', '(vector/single "π")', '(vector/single "🌱")',
    '(vector/single (if true (trap) "a"))', '(vector/single "a\\n\\"b")',
    ...['true', '()', '(i31/from-i32 -1073741824)', '(ref/null i31/T)', '(ref/nullable (i31/from-i32 3))',
      '(i64/literal "-9223372036854775808")', '(f32/from-bits -2147483648)', '(f64/from-bits -1 -1)',
      '1', '2', '(i32// 1 0)', '3'].map(value => '(vector/single ' + value + ')')].join('\n')
  const sequences = [...sequenceExpressions(), '(array/literal _ "literal …" "a\\nb")',
    '(immutable-array/literal text/T "' + 'x'.repeat(126) + '🌱")',
    '(array/literal text/T "' + 'x'.repeat(127) + '🌱")', '42'].join('\n')
  const nested = ['(array/repeat (array/repeat 7 8) 3)', '(array/repeat (array/literal i32/T) 17)',
    '(array/repeat (array/repeat 7 15) 1)', '(array/repeat (array/repeat 7 16) 1)',
    '(if true (trap) (array/literal (array/T i32/T)))', '(array/literal (array/T i32/T))']
  for (const outer of ['array', 'immutable-array']) {
    for (const inner of ['array', 'immutable-array']) {
      for (const [type, value] of [['i31/T', '(i31/from-i32 -1073741824)'], ['i32/T', '-2147483648'],
        ['i64/T', '(i64/literal "-9223372036854775808")'], ['bool/T', 'true false'], ['i32/T', '1 0'],
        ['unit/T', '() ()'], ['(Nullable i31/T)', '(ref/null i31/T) (ref/nullable (i31/from-i32 0))'],
        ['f32/T', '(f32/from-bits 1) (f32/from-bits -2147483648) (f32/from-bits 2139095040) (f32/from-bits -1)'],
        ['f64/T', '(f64/from-bits 0 1) (f64/literal -0.0) (f64/from-bits -1048576 0) (f64/from-bits -1 -1)']]) {
        nested.push(`(${outer}/literal _ (${inner}/literal ${type}) (${inner}/literal _ ${value}))`)
      }
      for (const n of [126, 127]) {
        const value = JSON.stringify('a'.repeat(n) + '🌱')
        nested.push(`(${outer}/literal _ (${inner}/literal text/T) (${inner}/literal _ ${value}))`,
          `(${outer}/literal _ (${inner}/literal _ (ref/null text/T) (ref/nullable ${value})))`)
      }
    }
  }
  nested.push('(array/literal _ (array/literal unit/T ' + '() '.repeat(15) + '(if true (trap) ())))',
    '(array/repeat (array/repeat () 8) 2)', '(array/repeat (array/repeat (ref/null i31/T) 8) 2)',
    '(array/repeat (array/repeat "π" 8) 3)', '(if true (trap) (array/literal (array/T text/T)))',
    '(array/literal (array/T text/T))')
  const arrays = nested.join('\n')
  // Keep the source shape stable across edits that change the active constructor or trap.
  const constructorEdits = [
    '(pair/make (i32// 12 $) (ref/nullable "null"))',
    '(if (= $ 0) (variant (option/T (pair/T i32/T (Nullable text/T))) None) ' +
      '(variant (option/T (pair/T i32/T (Nullable text/T))) Some (pair/make $ (ref/null text/T))))',
    '(option/map (variant (option/T i32/T) Some $) (lambda [(n i32/T)] (pair/make n (ref/null text/T))))',
    '(if (= $ 0) (variant (result/T i32/T (Nullable i31/T)) Err (ref/null i31/T)) ' +
      '(variant (result/T i32/T (Nullable i31/T)) Ok $))',
  ].flatMap(expr => [2, 0, -3].map(i => expr.replaceAll('$', String(i)))).join('\n')
  // Start the longest comparisons first.
  const repliesFor = await compareStreams(native, evaluate, options, {
    byteOptions: {input: byteOptions.join('\n')},
    inferredByteOptions: {input: inferredByteOptions.join('\n'), extra: ['std/array']},
    bytes: {input: byteResults.join('\n'), extra: ['std/utf8', 'std/utf16']},
    packed: {input: packedVariants.join('\n')},
    simd: {input: [
      '(v128/literal [255 1 128 3 4 0 6 7 8 11 10 9 12 13 14 254])',
      '(i32x4/splat 67305985)', '(i32x4/splat -1)', '(if true (trap) (i32x4/splat 0))',
      '(f32x4/splat (f32/literal "-0.0"))',
    ].join('\n')},
    constructorEdits: {input: constructorEdits},
    enums: {input: enums}, optionalPairs: {input: optionalPairs}, sequences: {input: sequences},
    edits: {input: edits}, lists: {input: lists}, arrays: {input: arrays}, mixed: {input: mixed},
    records: {extra: ['std/line-index', 'std/shrink'], input: [
      '(new line-index/Position 3 7)', '(if true (trap) (new line-index/Position 3 7))',
      '(new (shrink/Report (Nullable text/T)) (ref/null text/T) (ref/nullable "null") true 2)',
      '(new shrink/Report (ref/nullable (i31/from-i32 -1073741824)) (ref/null i31/T) false 0)',
      ...[128, 129].map(n => `(new shrink/Report "${'a'.repeat(n)}" "π" false 1)`),
    ].join('\n')},
    publicEnums: {extra: ['std/json', 'std/reader'], input: [
      '(variant json/WriteError Cycle)', '(variant json/WriteError InvalidNumber 7)',
      '(if true (trap) (variant json/WriteError Cycle))', '(variant reader/Error UnexpectedClose 12 34)',
      '(variant json/Kind Object)', '(variant json/WriteError Cycle)',
    ].join('\n')},
    maps: {input: mapExpressions.join('\n'), extra: ['std/map', 'std/iter']},
    aggregates: {input: aggregateExpressions.join('\n'), extra: aggregateImports.filter(path => path !== 'std/option')},
    formatted: {extra: ['std/duration', 'std/uuid'], input: [
      '(text/builder)', '(ref/null duration/T)', '(ref/nullable (duration/of-milliseconds 1500))',
      '(array/literal _ (ref/null text/Builder) (ref/nullable (let b (text/builder) (do (text/append b "' +
        'x'.repeat(127) + '🙂") b))))',
      '(uuid/try-parse "123E4567-E89B-12D3-A456-426614174000")',
      '(if true (trap) (text/builder))', '(duration/of-milliseconds 1500)',
    ].join('\n')},
    packedRows: {input: packedRows.join('\n')},
    nullableRoots: {input: nullableRoots.join('\n'), extra: ['std/json', 'std/line-index']},
    nullableTrees: {input: nullableTrees.join('\n'), extra: ['std/json', 'std/line-index', 'std/shrink']},
    linked: {input: linkedExpressions.join('\n'), extra: ['std/json']},
    recursive: {input: recursiveExpressions.join('\n'), extra: ['std/json', 'std/reader']},
    trees: {input: treeExpressions.join('\n')},
    nestedEntries: {input: nestedEntries.join('\n'), extra: [...orderedImports, 'std/map', 'std/set']},
    ordered: {input: orderedExpressions.join('\n'), extra: orderedImports},
    nestedSequences: {input: nestedSequences.join('\n'), extra: [...indexedImports, 'std/vector', 'std/iter']},
    indexed: {input: indexedExpressions.join('\n'), extra: indexedImports},
    nestedMembers: {input: nestedMembers.join('\n'), extra: [...memberImports, 'std/set']},
    members: {input: memberExpressions.join('\n'), extra: memberImports},
    sets: {input: setExpressions.join('\n'), extra: ['std/set', 'std/iter']},
    vectors: {input: vectors, extra: ['std/vector', 'std/iter']}, bitEdits: {input: bitEdits},
  })
  const optionalBytes = repliesFor('byteOptions')
  for (const offset of [0, 6]) {
    const [none, empty, exact, clipped, long, trap] = optionalBytes.slice(offset, offset + 6)
    assert.equal(none.value, '(None)')
    assert.equal(empty.value, '(Some [])')
    assert.equal(exact.truncated, false)
    assert.equal(clipped.truncated, true)
    assert.match(clipped.value, / … 1 more\]\)$/)
    assert.match(long.value, / … 25 more\]\)$/)
    assert.equal(trap.ok, false)
  }
  assert.deepEqual(repliesFor('inferredByteOptions').map(reply => reply.value),
    ['(Some [0xff])', '(None)', '(Some [0xff])', '(None)'])
  const bytes = repliesFor('bytes')
  assert.deepEqual(bytes.map(reply => reply.ok ? reply.truncated : null),
    [false, false, false, true, false, false, true, false, null, false])
  assert.equal(bytes[0].value, '(Ok [])')
  assert.match(bytes[3].value, / … 1 more\]\)$/)
  assert.equal(bytes[4].value, '(Err 1)')
  assert.equal(bytes[7].value, '(Err 0)')
  assert.deepEqual(repliesFor('packed').map(reply => reply.value), ['(Err [0x00 0xff])', '(Ok [0x80])', '(Err null)'])
  const simd = repliesFor('simd')
  assert.deepEqual(simd.filter(row => !row.ok).map(row => row.diagnostic), ['unreachable'])
  assert.ok(simd.filter(row => row.ok).every(row => row.type === 'v128/T' && row.length === 16 && row.truncated === false))
  assert.equal(simd[0].value, '[0xff 0x01 0x80 0x03 0x04 0x00 0x06 0x07 0x08 0x0b 0x0a 0x09 0x0c 0x0d 0x0e 0xfe]')
  assert.deepEqual(repliesFor('constructorEdits').map(row => row.ok ? row.value : row.diagnostic), [
    '(Pair 6 "null")', 'divide by zero', '(Pair -4 "null")',
    '(Some (Pair 2 null))', '(None)', '(Some (Pair -3 null))',
    '(Some (Pair 2 null))', '(Some (Pair 0 null))', '(Some (Pair -3 null))',
    '(Ok 2)', '(Err null)', '(Ok -3)',
  ])
  const publicEnums = repliesFor('publicEnums')
  assert.deepEqual(publicEnums.map(r => r.value), [
    '(Cycle)', '(InvalidNumber 7)', undefined, '(UnexpectedClose 12 34)', '(Object)', '(Cycle)',
  ])
  assert.equal(publicEnums[2].diagnostic, 'unreachable')
  assert.deepEqual(publicEnums.filter(r => r.ok).map(r => r.type),
    ['json/WriteError', 'json/WriteError', 'reader/Error', 'json/Kind', 'json/WriteError'])
  const records = repliesFor('records')
  assert.equal(records[0].type, 'line-index/Position')
  assert.equal(records[0].value, '{:line 3 :column 7}')
  assert.equal(records[1].diagnostic, 'unreachable')
  assert.equal(records[2].value, '{:original null :value "null" :passed true :attempts 2}')
  assert.equal(records[3].value, '{:original -1073741824 :value null :passed false :attempts 0}')
  assert.deepEqual(records.slice(4).map(reply => reply.truncated), [false, true])
  assert.deepEqual(repliesFor('bitEdits').map(reply => reply.value),
    [...bits32.map(String), ...bits64.map(([hi, lo]) => String((BigInt(hi) << 32n) | BigInt(lo >>> 0)))])
  const listReplies = repliesFor('lists')
  assert.deepEqual(listReplies.filter(reply => !reply.ok).map(reply => reply.diagnostic), ['unreachable'])
  assert.ok(listReplies.every(reply => !('length' in reply)))
  const pairs = repliesFor('optionalPairs')
  assert.ok(pairs.slice(0, -nullablePairs.length).every(reply => reply.ok))
  const fields = pairs.slice(-nullablePairs.length)
  assert.equal(fields.length, nullablePairs.length)
  assert.deepEqual(fields.filter(reply => !reply.ok).map(reply => reply.diagnostic), ['unreachable', 'unreachable'])
  assert.equal(fields[0].value, '(Pair null "null")')
  assert.equal(fields[1].value, '(Pair -1073741824 null)')
  assert.equal(fields[7].value, '(None)')
  assert.equal(fields[8].value, '(Some (Pair null null))')
  assert.deepEqual(fields.slice(-6).map(reply => reply.truncated), [false, false, true, true, true, true])
  const replies = repliesFor('enums')
  assert.deepEqual(replies.filter(reply => !reply.ok).map(reply => reply.diagnostic), ['divide by zero', 'unreachable', 'unreachable'])
  const payloads = replies.slice(-1 - nullableResults.length, -1)
  assert.deepEqual(payloads.slice(0, 4).map(reply => reply.value),
    ['(Ok null)', '(Err "null")', '(Ok -1073741824)', '(Err null)'])
  assert.equal(payloads.filter(reply => reply.truncated).length, 2)
  assert.equal(replies[5].truncated, false)
  assert.ok(replies.some(reply => reply.truncated))
  const maps = repliesFor('maps')
  assert.ok(maps.slice(0, -1).every(reply => reply.ok))
  assert.deepEqual(maps.slice(0, 5).map(reply => [reply.length, reply.truncated]),
    [[0, false], [1, false], [10, true], [1, true], [1, true]])
  assert.equal(maps[3].value, '(map … 1 more)')
  assert.equal(maps.at(-1).diagnostic, 'unreachable')
  const aggregates = repliesFor('aggregates')
  assert.ok(aggregates.slice(0, -1).every(reply => reply.ok))
  assert.deepEqual(aggregates.slice(0, -1).map(reply => reply.truncated),
    [true, true, false, false, false, true, true, true, false])
  assert.equal(aggregates[0].length, 6)
  assert.ok(aggregates[0].value.endsWith(' {…}]'))
  assert.equal(aggregates[2].value, '[(InvalidNumber 7) (Cycle)]')
  assert.equal(aggregates[3].value, '[{:original null :value "null" :passed true :attempts 2}]')
  assert.equal(aggregates[4].value, '[(Some null) (None)]')
  assert.ok(aggregates[7].value.endsWith(' (InvalidNumber …)]'))
  assert.equal(aggregates.at(-1).diagnostic, 'unreachable')
  const formatted = repliesFor('formatted')
  assert.deepEqual(formatted.map(reply => reply.value), [
    '""', 'null', '"1.5 s"', '[null "' + 'x'.repeat(127) + '"…]',
    '(Ok "123e4567-e89b-12d3-a456-426614174000")', undefined, '"1.5 s"',
  ])
  assert.equal(formatted[5].diagnostic, 'unreachable')
  const packedRowsOut = repliesFor('packedRows')
  assert.ok(packedRowsOut.slice(0, -1).every(reply => reply.ok))
  assert.equal(packedRowsOut[0].value, '[[0x00 0xff] [0x01]]')
  assert.equal(packedRowsOut[2].value, '[[0x0001 0xffff]]')
  assert.equal(packedRowsOut[3].value, '[[0x0100 0x8000]]')
  assert.equal(packedRowsOut[4].value, '[null [0x2a]]')
  assert.equal(packedRowsOut[5].value, 'null')
  assert.equal(packedRowsOut[6].value, '[0x0100 0xffff]')
  assert.equal(packedRowsOut[7].truncated, false)
  assert.equal(packedRowsOut[8].truncated, true)
  assert.equal(packedRowsOut[9].value, '[[' + '0x01 0x02 0x03 0x04 '.repeat(3) + '0x01 0x02 0x03 … 1 more]]')
  assert.ok(packedRowsOut[10].value.endsWith(' … 1 more] … 1 more]'))
  assert.equal(packedRowsOut.at(-1).diagnostic, 'unreachable')
  const roots = repliesFor('nullableRoots')
  for (const i of [0, 3, 4, 6, 8, 10, 12, 16]) {
    assert.deepEqual(roots[i], {ok: true, type: roots[i].type, value: 'null'})
  }
  assert.equal(roots[0].type, '(Nullable (array/T i32/T))')
  assert.deepEqual(roots[1], {ok: true, type: roots[0].type, truncated: false, length: 0, value: '[]'})
  assert.equal(roots[2].length, 17)
  assert.equal(roots[2].truncated, true)
  assert.equal(roots[9].value, '(Some null)')
  assert.equal(roots[11].value, '(Null)')
  assert.equal(roots[13].value, '{:line 42 :column 1}')
  assert.equal(roots[14].value, '[null]')
  assert.equal(roots[15].diagnostic, 'unreachable')
  const references = repliesFor('nullableTrees')
  assert.ok(references.slice(0, -1).every(reply => reply.ok))
  assert.deepEqual(references.slice(0, -1).map(reply => reply.truncated),
    [false, false, false, false, false, false, false, false, false, true, true])
  assert.equal(references[0].value, '[null [1 2]]')
  assert.equal(references[1].value, '[null (Null)]')
  assert.equal(references[4].value, '(list null)')
  assert.equal(references[8].value, '[' + Array(16).fill('null').join(' ') + ']')
  assert.equal(references[9].value, '[' + 'null '.repeat(16) + '… 1 more]')
  assert.equal(references[10].value, '[null ' + '(Array ['.repeat(7) + '(Array …)' + '])'.repeat(7) + ']')
  assert.equal(references.at(-1).diagnostic, 'unreachable')
  const linked = repliesFor('linked')
  assert.ok(linked.slice(0, -1).every(reply => reply.ok))
  assert.deepEqual(linked.slice(0, -1).map(reply => reply.truncated),
    [false, false, true, true, true, true, false, true, true, true, true, false])
  assert.equal(linked[0].value, '(list)')
  assert.equal(linked[1].value, '(list (Pair "one" 1))')
  assert.ok(linked[2].value.endsWith(' (Pair … …))'))
  assert.equal(linked[3].length, 6)
  assert.ok(linked[4].value.endsWith(' (Pair "a" …))'))
  assert.ok(linked[5].value.endsWith(' (Pair … …))'))
  assert.ok(linked[6].value.endsWith(' (list))'))
  assert.ok(linked[7].value.endsWith(' (list …))'))
  assert.equal(linked[10].value, '(list' + ' (Null)'.repeat(16) + ' …)')
  assert.equal(linked[11].value, '(Some (Pair (list 4) "b"))')
  assert.equal(linked.at(-1).diagnostic, 'unreachable')
  const recursive = repliesFor('recursive')
  assert.ok(recursive.slice(0, -1).every(reply => reply.ok))
  assert.deepEqual(recursive.slice(0, -1).map(reply => reply.truncated),
    [false, false, false, false, true, true, false, true, true])
  assert.equal(recursive[0].value, '(Ok (Object [{:key "nums" :value (Array [(Number "1") (Bool true) (Null)])}]))')
  assert.equal(recursive[1].value, '(Err 1)')
  assert.equal(recursive[5].value, '(Array ['.repeat(8) + '(Array …)' + '])'.repeat(8))
  assert.equal(recursive[6].length, 2)
  assert.ok(recursive[8].value.endsWith(' … 985 more])'))
  assert.equal(recursive.at(-1).diagnostic, 'unreachable')
  const trees = repliesFor('trees')
  assert.ok(trees.slice(0, -1).every(reply => reply.ok))
  assert.deepEqual(trees.slice(0, -1).map(reply => reply.truncated),
    [false, true, true, false, true, false, false, false, false, true, true])
  assert.equal(trees[1].length, 3)
  assert.equal(trees[2].value, '[[' + Array(15).fill('[]').join(' ') + '] … 1 more]')
  assert.equal(trees[3].value, '[[[null "λ"]]]')
  assert.equal(trees[9].value, '['.repeat(17) + '… 1 more' + ']'.repeat(17))
  assert.equal(trees.at(-1).diagnostic, 'unreachable')
  const ordered = repliesFor('ordered')
  assert.ok(ordered.slice(0, -1).every(reply => reply.ok))
  assert.deepEqual(ordered.slice(0, -1).map(reply => [reply.length, reply.truncated]),
    [[0, false], [1, false], [2147483647, true], [1, false], [10, true], [1, true], [5, false], [6, true], [100, true]])
  assert.equal(ordered[1].value, '(rb-tree [2 null])')
  assert.equal(ordered[2].value, '(rb-tree' + ' [1 "x"]'.repeat(8) + ' … 2147483639 more)')
  assert.equal(ordered[3].value, '(range-set (range 1 5))')
  assert.ok(ordered[7].value.endsWith('(range 10 … …))'))
  assert.ok(ordered[8].value.endsWith('(range 10 … …) … 94 more)'))
  assert.equal(ordered.at(-1).diagnostic, 'unreachable')
  const nestedReplies = repliesFor('nestedSequences')
  assert.deepEqual(nestedReplies.filter(reply => !reply.ok).map(reply => reply.diagnostic), ['unreachable'])
  assert.deepEqual(nestedReplies.slice(0, 2).map(reply => [reply.length, reply.value]), [[0, '(vector)'], [1, '(vector [7])']])
  assert.deepEqual(nestedReplies.slice(2, 5).map(reply => reply.value), ['null', '[null (vector 42)]', '(vector (vector "x"))'])
  assert.ok(nestedReplies[5].value.endsWith('… 1 more])'))
  assert.ok(nestedReplies[6].value.endsWith('(vector … 14 more)]'))
  assert.equal(nestedReplies[7].value, '['.repeat(16) + '(vector … 1 more)' + ']'.repeat(16))
  assert.equal(nestedReplies[8].value, '(vector (line-index 0 4 6))')
  assert.equal(nestedReplies[9].value, '[(bag' + ' 4'.repeat(15) + ' … 2147483632 more)]')
  assert.equal(nestedReplies[10].value, '[(sorted-array 3 1 2 4)]')
  assert.equal(nestedReplies[11].value, '(sorted-array (vector 4) (vector 9))')
  assert.equal(nestedReplies[13].value, '(vector 7)')
  const indexed = repliesFor('indexed')
  assert.ok(indexed.slice(0, -1).every(reply => reply.ok))
  assert.deepEqual(indexed.slice(0, -1).map(reply => [reply.length, reply.truncated]),
    [[3, false], [100001, true], [0, false], [2, false], [2147483647, true], [1, true], [4, false], [19, true], [2, false]])
  assert.equal(indexed[0].value, '(line-index 0 4 6)')
  assert.equal(indexed[4].value, '(bag' + ' 4'.repeat(16) + ' … 2147483631 more)')
  assert.equal(indexed[6].value, '(sorted-array 3 1 2 4)')
  assert.equal(indexed.at(-1).diagnostic, 'unreachable')
  const memberRows = repliesFor('nestedMembers')
  assert.deepEqual(memberRows.filter(reply => !reply.ok).map(reply => reply.diagnostic), ['unreachable'])
  assert.equal(memberRows[0].value, '[(set) (set … 1 more)]')
  assert.equal(memberRows[1].value, '[(bitset … 1 more) (bitset 2047 … 1 more)]')
  assert.equal(memberRows[2].length, 65)
  assert.equal(memberRows[2].value, '(digraph … 65 more)')
  assert.equal(memberRows[3].value, '[(radix-trie) (radix-trie "' + 'x'.repeat(127) + '"…)]')
  assert.ok(memberRows[4].value.endsWith(' … 1 more)]'))
  assert.equal(memberRows[5].value, '['.repeat(16) + '(digraph … 2 more)' + ']'.repeat(16))
  assert.equal(memberRows[6].value, 'null')
  assert.equal(memberRows[7].value, 'null')
  assert.equal(memberRows[8].value, '[null (bitset … 1 more)]')
  assert.equal(memberRows[10].value, '(set "λ🙂")')
  assert.equal(memberRows[11].value, '(digraph (Some 4))')
  const entryRows = repliesFor('nestedEntries')
  assert.deepEqual(entryRows.filter(reply => !reply.ok).map(reply => reply.diagnostic), ['unreachable'])
  assert.ok(entryRows[0].value.endsWith(' … 4 more)])'))
  assert.ok(entryRows[1].value.endsWith('[7 …] … 2 more)]'))
  assert.equal(entryRows[2].value, '[(map … 1 more)]')
  assert.ok(entryRows[3].value.endsWith('[1 …] … 2147483639 more)]'))
  assert.ok(entryRows[4].value.endsWith('(range 14 …) … 2 more)]'))
  assert.ok(entryRows[5].value.endsWith('(range 8 9 …) … 1 more)]]'))
  assert.equal(entryRows[6].value, '(range-map (range 1 2 [7 8]))')
  assert.equal(entryRows[7].value, '(rb-tree [1 [9]])')
  assert.equal(entryRows[8].value, 'null')
  assert.equal(entryRows[9].value, '['.repeat(15) + '(map [2 …])' + ']'.repeat(15))
  assert.equal(entryRows[11].value, '(rb-tree [2 null])')
  const members = repliesFor('members')
  assert.ok(members.slice(0, -1).every(reply => reply.ok))
  assert.deepEqual(members.slice(0, -1).map(reply => [reply.length, reply.truncated]),
    [[1, true], [2, true], [2, false], [65, true], [1, false], [0, false], [2, false], [1, true], [20, true]])
  assert.equal(members[1].value, '(bitset 2047 … 1 more)')
  assert.equal(members[3].value, '(digraph … 65 more)')
  assert.equal(members[7].value, '(radix-trie "' + 'x'.repeat(127) + '"…)')
  assert.equal(members.at(-1).diagnostic, 'unreachable')
  const sets = repliesFor('sets')
  assert.ok(sets.slice(0, -1).every(reply => reply.ok))
  assert.deepEqual(sets.slice(0, -1).map(reply => [reply.length, reply.truncated]),
    [[0, false], [1, false], [16, false], [17, true], [1, true], [1, true]])
  assert.equal(sets[4].value, '(set … 1 more)')
  assert.equal(sets.at(-1).diagnostic, 'unreachable')
  const rows = repliesFor('vectors')
  assert.deepEqual(rows.filter(row => !row.ok).map(row => row.diagnostic), ['unreachable', 'divide by zero'])
  assert.deepEqual(rows.slice(5, 11).map(row => row.truncated), [false, true, true, false, false, true])
  assert.equal(rows[6].value, '(vector "' + 'x'.repeat(127) + '"…)')
  assert.equal(rows[8].value, '(vector null "null")')
  assert.equal(rows[9].length, 0)
  assert.equal(rows[10].length, 17)
  assert.deepEqual(rows.slice(0, 5).map(row => row.length), [0, 0, 1, 16, 19])
  assert.equal(rows[2].value, '(vector 7)')
  assert.equal(rows.at(-1).value, '(vector 3)')
  const results = repliesFor('sequences')
  assert.deepEqual(results.filter(reply => !reply.ok).map(reply => reply.diagnostic), Array(26).fill('unreachable'))
  assert.equal(results.at(-4).truncated, false)
  assert.equal(results.at(-3).truncated, false)
  assert.equal(results.at(-2).truncated, true)
  await mixedStream(args, native, options, reference)
  const withoutTree = nativeStream(readers.filter(name => name !== 'tree-array'))
  const missingTree = execFileSync(host, withoutTree, {...options, env: blocked, input: '(array/literal _ (i32x4/splat 0))'})
  assert.deepEqual(JSON.parse(missingTree), missingDisplay)

  // A missing helper affects only its request and an unused helper must never be compiled.
  rmSync(helper('f32'))
  writeFileSync(helper('f64'), 'unused')
  const partial = execFileSync(host, native, {...options, env: blocked, input: '(f32/from-bits 1)\n"ok"\n42'})
  assert.equal(partial, missingLine + reference('"ok"\n42'))
  const invalid = spawnSync(host, native, {...options, env: blocked, input: '(f64/literal 1.0)'})
  assert.equal(invalid.status, 1)
  assert.equal(invalid.stdout, '')
  assert.equal(spawnSync(host, nativeStream(['text', 'text']), options).status, 2)

  // A pool is optional and belongs only to the next module.
  const frames = helpers => execFileSync('wasmtime', [...runtime, '--env', 'DX_EVAL_HELPERS=' + helpers, ...stream],
    {...options, encoding: 'latin1', input: '"a"\ntrap probe\n"bb"\ntrap probe\n"c"\ntrap probe\n42\nvalue 42\n'})
  assert.doesNotMatch(frames('text'), /DXPOOL1 /)
  const pooled = frames('@pool text')
  assert.deepEqual(pooled.match(/DXPOOL1 \d+\n/g), ['DXPOOL1 12\n', 'DXPOOL1 10\n'])
  assert.match(pooled, /DXPOOL1 12\n.{8}b\0b\0text \d+\n/s)
  assert.match(pooled, /"value":"42"}\n$/)

  const numbers = execFileSync('wasmtime', [...runtime, '--env', 'DX_EVAL_HELPERS=@pool text', ...stream],
    {...options, encoding: 'latin1', input: '1\nvalue 1\n-1\nvalue -1\n(i64/literal "1")\nvalue 1\n(i64/literal "2")\nvalue 2\n'})
  assert.deepEqual(numbers.match(/DXPOOL1 \d+\n/g), ['DXPOOL1 8\n', 'DXPOOL1 12\n'])
  assert.match(numbers, /DXPOOL1 8\n\x08\0\0\0\xff{4}scalar /)

  // Only the last successful short request can supply the next literal pattern.
  const boundedFrames = execFileSync('wasmtime', [...runtime, '--env', 'DX_EVAL_HELPERS=@pool text', ...stream],
    {...options, encoding: 'latin1', input: [
      '1', 'value 1', '2 (', '3', 'value 3', '(', '4', 'value 4',
      '"' + 'a'.repeat(4094) + '"', 'trap probe', '"b"', 'trap probe',
      '"' + 'c'.repeat(4095) + '"', 'trap probe', '"d"', 'trap probe', ''
    ].join('\n')})
  assert.deepEqual(boundedFrames.match(/DXPOOL1 \d+\n/g), ['DXPOOL1 10\n'])
  assert.match(boundedFrames, /DXPOOL1 10\n.{8}b\0text /s)
  assert.equal(boundedFrames.match(/"ok":false/g).length, 6)

  await repeatedExpression(runtime)

  for (const reply of ['display "wrong" : i32/T', 'value 42']) {
    const bad = spawnSync('wasmtime', [...runtime, '--env', 'DX_EVAL_HELPERS=text', ...stream],
      {...options, input: '"text"\n' + reply + '\n'})
    assert.equal(bad.status, 3)
    assert.match(bad.stdout, /^text [1-9][0-9]*\n/)
    assert.match(bad.stderr, /invalid display helper result|expected an evaluation result or trap/)
  }

  const malformed = spawnSync('wasmtime', [...runtime, '--env', 'DX_EVAL_HELPERS=option-text', ...stream],
    {...options, input: '(variant (option/T text/T) None)\ndisplay maybe (None) : (option/T text/T)\n'})
  assert.equal(malformed.status, 3)
  assert.match(malformed.stdout, /^option-text [1-9][0-9]*\t--stream\t16\t128\t\(option\/T text\/T\)\n/)
  assert.match(malformed.stderr, /invalid display truncation flag/)

  for (const [tag, source, metadata] of [
    ['vector', '(vector/single 1)', 'true 1'],
    ['vector', '((vector/create text/T))', 'true 0'],
    ['simd', '(i32x4/splat 0)', 'false 15'],
    ['i32-array', '(array/repeat 0 17)', 'false 17'],
    ['i32-array', '(array/literal i32/T)', 'true 0'],
    ['nested-array', '(array/literal (array/T i32/T))', 'true 0'],
    ['text-array', '(array/literal text/T)', 'false -1'],
    ['text-array', '(array/literal text/T)', 'false 00'],
  ]) {
    const bad = spawnSync('wasmtime', [...runtime, '--env', 'DX_EVAL_HELPERS=' + tag, ...stream, 'std/vector'],
      {...options, input: source + '\ndisplay ' + metadata + ' [] : invalid\n'})
    assert.equal(bad.status, 3)
    assert.match(bad.stderr, /invalid display length/)
  }

  // The exported function increments a mutable global before returning it.
  // Reusing an instance would make the second answer 2.
  const counter = '0061736d010000000105016000017f030201000606017f0141000b0709010576616c75650000' +
    '0a0d010b00230041016a240023000b'
  const imported = '0061736d010000000105016000017f0207010161016200000709010576616c75650000'
  const worker = `
    require('node:readline').createInterface({input: process.stdin}).on('line', line => {
      if (line.startsWith('run')) {
        const bytes = Buffer.from(line.slice(3) || process.argv[1], 'hex')
        if (line === 'run' && process.argv[2]) process.stdout.write(Buffer.from(process.argv[2], 'hex'))
        console.log('scalar ' + bytes.length)
        process.stdout.write(bytes)
      } else console.log(JSON.stringify({line}))
    })
  `
  const probe = (hex, prefix = '', input = 'run\nrun\n') => spawnSync(host, ['--eval-stream', process.execPath, '-e', worker, hex,
    Buffer.from(prefix).toString('hex')],
    {...options, input})
  assert.ok(WebAssembly.validate(Buffer.from(counter, 'hex')))
  assert.ok(WebAssembly.validate(Buffer.from(imported, 'hex')))
  const fresh = probe(counter)
  assert.equal(fresh.status, 0, fresh.stderr)
  assert.equal(fresh.stdout, '{"line":"value 1"}\n'.repeat(2))
  // Revisit counters before and after eviction, changing only the immediate in i32.const.
  const increments = [1, 2, 1, ...Array.from({length: 20}, (_, i) => i + 3), 20, 2, 1]
  const programs = increments.map(n => counter.replace('41016a', '41' + n.toString(16).padStart(2, '0') + '6a'))
  const revisit = probe(counter, '', programs.map(hex => 'run' + hex + '\n').join(''))
  assert.equal(revisit.status, 0, revisit.stderr)
  assert.equal(revisit.stdout, increments.map(n => JSON.stringify({line: 'value ' + n}) + '\n').join(''))
  assert.equal(probe(imported).status, 1)
  for (const prefix of ['DXPOOL1 0\n', 'DXPOOL1 3\nabc', 'DXPOOL1 2097154\n', 'DXPOOL1 2\nab']) {
    assert.equal(probe(counter, prefix).status, 1)
  }
  assert.equal(probe(imported, 'DXPOOL1 2\nab').status, 1)
  const withPool = counter.replace('03020100', '020c01026478047465787402000003020100')
  assert.ok(WebAssembly.validate(Buffer.from(withPool, 'hex')))
  assert.equal(probe(withPool).status, 1)
  const reset = probe(withPool, 'DXPOOL1 2\nab')
  assert.equal(reset.status, 0, reset.stderr)
  assert.equal(reset.stdout, fresh.stdout)
  // A cached module with a pool must still reject the same bytes without a pool.
  const missing = probe(withPool, 'DXPOOL1 2\nab', 'run\nrun' + counter + '\nrun' + withPool + '\n')
  assert.equal(missing.status, 1)
  assert.equal(missing.stdout, fresh.stdout)
}

// Keep the first compiler run cold in core and leave the destructive page checks last in serial runs.
const batches = [
  {focused},
  {sessions},
  {poolEdits},
  {scalarStream},
  {nativePreviews() {
    execFileSync(process.execPath, [join(root, 'tests/launcher.mjs'), '--compiler', compiler, '--previews', host], {env})
  }},
  {workspace: workspaceSessions},
  {mixed: mixedInputs},
  {examples: sourceExamples, unsaved},
  {filtered: filteredDiscovery, library: librarySessions, checks: checkLibraries},
  {modules: libraryDiscovery, discovery, loose: looseBatches, cache: cachedDiscovery, pool: savedPools},
  {pages: checkoutPages},
]
const checks = Object.assign(Object.create(null), ...batches)

function prepare() {
  for (const path of ['std', 'compiler', 'tools', 'support', 'dx']) {
    cpSync(join(root, path), join(cwd, path), {recursive: true, force: false, errorOnExist: true})
  }
  mkdirSync(join(cwd, 'lib'))
  cpSync(compiler, join(cwd, 'lib/dx.wasm'), {force: false, errorOnExist: true})
  const engine = join(cwd, 'trace-engine')
  mkdirSync(engine)
  writeFileSync(join(engine, 'wasmtime'), [
    '#!/bin/bash',
    'if [[ -n ${DX_TEST_TRACE-} ]]; then',
    '  heap=default',
    '  for arg in "$@"; do',
    '    case "$arg" in',
    '      gc-heap-initial-size=*) heap=$arg ;;',
    '      --lines|--stream) echo "$heap $arg" >> "$DX_TEST_TRACE" ;;',
    '    esac',
    '  done',
    'fi',
    'PATH=${PATH#*:} exec wasmtime "$@"',
    '',
  ].join('\n'), {flag: 'wx', mode: 0o755})
  const log = join(cwd, 'setup.calls')
  execFileSync(join(cwd, 'tools/test-host.sh'), [], {cwd, env: {...blocked, DX_TEST_TRACE: log, PATH: engine + ':' + blocked.PATH}})
  checkEvaluationCalls(log, '--lines')
}

try {
  const selected = new Set(positionals.flatMap(name => name === 'core' ? ['focused', 'sessions', 'poolEdits'] : [name]))
  for (const name of selected) assert.ok(Object.hasOwn(checks, name), 'Unknown native test group ' + name)
  const groups = batches.map(batch => Object.keys(batch).filter(name => !selected.size || selected.has(name)))
    .filter(group => group.length)
  mkdirSync(bin)
  writeFileSync(join(bin, 'node'), '#!/bin/sh\nexit 45\n', {flag: 'wx', mode: 0o755})
  if (checkout === cwd) {
    const start = performance.now()
    prepare()
    report(workerData ? 'page-setup' : 'setup', start)
  }
  if (workerData || jobs === 1 || groups.length === 1) {
    for (const name of workerData?.names ?? groups.flat()) {
      const start = performance.now()
      await checks[name]()
      report(name, start)
    }
  } else {
    // Only the page checks write to the installation.
    // Every batch has private test files and caches.
    await runPool(groups, jobs, names => runWorker(import.meta.url, {
      names, checkout: names.includes('pages') ? undefined : checkout,
    }))
  }
  if (!workerData) console.log('Native focused tests matched the general runner')
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
