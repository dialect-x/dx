import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {copyFile, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test} from 'node:test'
import {Worker} from 'node:worker_threads'
import {build} from 'esbuild'
import {CancellationTokenSource, createMessageConnection, PortMessageReader, PortMessageWriter, ProgressType} from 'vscode-jsonrpc/node'
import {URI, Utils} from 'vscode-uri'

async function archive(t, standard = false) {
  if (process.env.DX_VSCODE_ARCHIVE && process.env.DX_VSCODE_METADATA) {
    return {
      bytes: await readFile(process.env.DX_VSCODE_ARCHIVE),
      release: JSON.parse(await readFile(process.env.DX_VSCODE_METADATA, 'utf8'))
    }
  }
  return testArchive(t, 'v1.2.3', standard)
}

async function testArchive(t, version, standard = false) {
  const dir = await mkdtemp(join(tmpdir(), 'dx-release-'))
  t.after(() => rm(dir, {recursive: true, force: true}))
  const kit = join(dir, 'dx-tools')
  for (const name of ['lib', 'std', 'tools']) await mkdir(join(kit, name), {recursive: true})
  await copyFile('../../lib/dx.wasm', join(kit, 'lib/dx.wasm'))
  if (standard) execFileSync('tar', ['-xf', 'dist/std.tar', '-C', kit])
  else await copyFile('../../std/text.dx', join(kit, 'std/text.dx'))
  await writeFile(join(kit, 'tools/version.txt'), version + '\n', {flag: 'wx'})
  // BSD tar pads a compressed archive on standard output and the extension rejects trailing bytes.
  const file = join(dir, 'dx-tools.tar.gz')
  execFileSync('tar', ['--format=ustar', '-czf', file, '-C', dir, 'dx-tools'],
    {env: {...process.env, COPYFILE_DISABLE: '1'}})
  const bytes = await readFile(file)
  const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex')
  return {bytes, release: {draft: false, prerelease: false, tag_name: version,
    assets: [{name: 'dx-tools.tar.gz', digest, id: 91, size: bytes.length}]}}
}

async function bundledAssets() {
  const load = file => readFile('dist/' + file)
  return {editor: await load('editor.wasm'), kit: await load('kit.wasm'),
    protocol: await load('protocol.wasm'), standard: await load('std.tar')}
}

async function client(t, options = {}) {
  const worker = new Worker(new URL('../dist/server.js', import.meta.url))
  const rpc = createMessageConnection(new PortMessageReader(worker), new PortMessageWriter(worker))
  t.after(async () => {
    rpc.dispose()
    await worker.terminate()
  })
  rpc.listen()
  const assets = await bundledAssets()
  rpc.onRequest('dx/read', options.read ?? (({path}) => path === 'number.dx' ?
    {content: '(export/fn count [] i32/T 42)'} : {error: 'not found'}))
  await rpc.sendRequest('initialize', {processId: null, rootUri: 'file:///project', capabilities: options.capabilities ?? {},
    initializationOptions: {assets, trusted: options.trusted ?? true}})
  await rpc.sendNotification('initialized', {})
  return rpc
}

function runTests(bytes, selected) {
  return runProgram({bytes, selected})
}

async function runProgram(program) {
  const worker = new Worker(new URL('../dist/desktop-test.js', import.meta.url))
  try {
    return await new Promise((resolve, reject) => {
      const events = []
      worker.once('error', reject)
      worker.once('exit', code => reject(new Error('Early test worker exit ' + code)))
      worker.on('message', event => {
        events.push(event)
        if (event.type === 'done' || event.type === 'error' || event.type === 'value' || event.type === 'exit') resolve(events)
      })
      worker.postMessage(program)
    })
  } finally {
    await worker.terminate()
  }
}

test('expression preparation refreshes closed inputs and drops a reply overtaken by an unsaved edit',
  {timeout: 8000}, async t => {
    const uri = 'file:///project/offer.dx'
    const source = value => ({content: '(export/fn cents [] i32/T ' + value + ')'})
    const blocked = Promise.withResolvers()
    const resume = Promise.withResolvers()
    let disk = 10
    let hold = false
    const rpc = await client(t, {read({path}) {
      if (path !== 'amount.dx') return {error: 'not found'}
      if (!hold) return source(disk)
      blocked.resolve()
      return resume.promise
    }})
    const open = (uri, text) => rpc.sendNotification('textDocument/didOpen',
      {textDocument: {uri, text, version: 1, languageId: 'dx'}})
    await open(uri, '(import amount)\n(export/fn total [] i32/T (amount/cents))')
    const ask = () => rpc.sendRequest('dx/prepareExpression', {uri, version: 1, expression: '(offer/total)'})
    const displayed = async () => (await runProgram(await ask()))[0].display
    assert.equal(await displayed(), '10 : i32/T')
    disk = 11
    assert.equal(await displayed(), '11 : i32/T')
    hold = true
    const pending = ask()
    await blocked.promise
    const dependency = 'file:///project/amount.dx'
    await open(dependency, source(12).content)
    await rpc.sendRequest('dx/testList', {uri: dependency, version: 1})
    resume.resolve(source(disk))
    await assert.rejects(pending, {code: -32801})
    assert.equal(await displayed(), '12 : i32/T')
  })

test('a disposable worker renders checked expressions from the bundled editor', {timeout: 10000}, async t => {
  const rpc = await client(t)
  const uri = 'file:///project/offer.dx'
  const text = [
    '(import std/iter)', '(import number)',
    '(export/struct Quote [(cents i32/T) (stock i32/T)])',
    '(export/fn today [] Quote (new Quote (+ 83 (number/count)) 9))',
    '(export/fn quantities [] (iter/T i32/T) (iter/range 1 10))',
    '(export/fn fail [] i32/T (trap))',
    '(export/import/fn now "clock" "now" [] i32/T)'
  ].join('\n')
  await rpc.sendNotification('textDocument/didOpen', {textDocument: {uri, languageId: 'dx', version: 1, text}})
  const ask = expression => rpc.sendRequest('dx/prepareExpression', {uri, version: 1, expression})
  const show = async (input, display) => {
    const program = await ask(input)
    assert.deepEqual(await runProgram(program), [{type: 'value', display}])
  }
  await show('(offer/today)', '{:cents 125 :stock 9} : offer/Quote')
  await show(':take 3 (offer/quantities)', '[1 2 3] : (array/T i32/T)')
  await show('"café 🌳"', '"café 🌳" : text/T')
  const prefix = 'a'.repeat(127)
  await show('(array/literal text/T "' + prefix + '🌳x")', '["' + prefix + '"…] : (array/T text/T)')
  await show('(array/literal i32/T 2 4)', '[2 4] : (array/T i32/T)')
  await assert.rejects(ask('(offer/now)'), /clock.now/)
  const [failure] = await runProgram(await ask('(offer/fail)'))
  assert.equal(failure.type, 'error')
  assert.match(failure.message, /unreachable|trap/)
  await show('42', '42 : i32/T')
})

test('commands preserve UTF-8 arguments, bound both streams and refuse other imports', {timeout: 15000}, async t => {
  const rpc = await client(t)
  const fixture = await archive(t, true)
  const compile = async (name, text) => {
    const uri = 'file:///project/caf%C3%A9/' + name + '.dx'
    await rpc.sendNotification('textDocument/didOpen', {textDocument: {uri, version: 1, languageId: 'dx', text}})
    return rpc.sendRequest('dx/build', {uri, version: fixture.release.tag_name, archive: fixture.bytes, asModule: false})
  }
  const bytes = await compile('show', `(import std/cli)
(import std/text)
(fn main [] unit/T
  (match (cli/args)
    ((:array name value) (do (cli/println name) (cli/eprintln value) (cli/exit 7)))
    (_ (let chunk (text/repeat "x" 524288) (do (cli/println chunk) (cli/eprintln chunk))))))`)
  const [printed] = await runProgram({bytes, args: ['show', 'Olá 🐾', '東京']})
  assert.deepEqual(printed, {type: 'exit', result: {status: 7, stdout: 'Olá 🐾\n', stderr: '東京\n'}})
  const [flood] = await runProgram({bytes, args: ['show']})
  assert.equal(flood.type, 'error')
  assert.match(flood.message, /1 MiB/)
  for (const [namespace, name] of [['wasi_snapshot_preview1', 'path_open'], ['other', 'fd_write']]) {
    const source = '(import/fn read "' + namespace + '" "' + name + '" [] unit/T) (fn main [] unit/T (read))'
    const [blocked] = await runProgram({bytes: await compile(namespace, source), args: ['read']})
    assert.equal(blocked.type, 'error')
    assert.ok(blocked.message.includes(namespace + '.' + name), blocked.message)
  }
})

test('the released compiler runs only selected pure cases and reports the first failing seed', {timeout: 10000}, async t => {
  const rpc = await client(t)
  const uri = 'file:///project/example.test.dx'
  const text = '(import number)\r\n(test "simple🙂" (= (number/count) 42))\n' +
    '(test "no" false)\n(test "seed" [seed] (!= seed 7))\n(test "trap" (trap))'
  await rpc.sendNotification('textDocument/didOpen', {textDocument: {uri, version: 1, languageId: 'dx', text}})
  const listed = await rpc.sendRequest('dx/testList', {uri, version: 1})
  assert.deepEqual(listed.map(c => text.slice(c.start, c.end)), ['(= (number/count) 42)', 'false', '(!= seed 7)', '(trap)'])
  const fixture = await archive(t)
  const request = {uri, documentVersion: 1, version: fixture.release.tag_name, archive: fixture.bytes}
  const bytes = await rpc.sendRequest('dx/testModule', request)
  const events = await runTests(bytes, [listed[2], listed[0], listed[3], listed[1]])
  assert.equal(events.at(-1).type, 'done', events.at(-1).message)
  assert.deepEqual(events.filter(e => e.type === 'started').map(e => e.index), [0, 1, 2, 3])
  const results = events.filter(e => e.type === 'result')
  assert.match(results[0].error, /seed 7/)
  assert.equal(results[1].error, undefined)
  assert.match(results[2].error, /unreachable|trap/)
  assert.match(results[3].error, /false/)
  assert.deepEqual((await runTests(bytes, [listed[0]])).map(e => e.type), ['started', 'result', 'done'])
  const mismatch = await runTests(bytes, [listed[0], {...listed[1], end: 1}])
  assert.deepEqual(mismatch.map(e => e.type), ['error'])
  assert.match(mismatch[0].message, /differ/)
  await rpc.sendNotification('textDocument/didChange', {textDocument: {uri, version: 2},
    contentChanges: [{text: '(import/fn tick "clock" "now" [] i32/T) (test "system" (= (tick) 42))'}]})
  await assert.rejects(rpc.sendRequest('dx/testModule', request), {code: -32801})
  const system = await rpc.sendRequest('dx/testModule', {...request, documentVersion: 2})
  const blocked = await runTests(system, await rpc.sendRequest('dx/testList', {uri, version: 2}))
  assert.deepEqual(blocked.map(e => e.type), ['error'])
  assert.match(blocked[0].message, /host imports/)
  const [rejected] = await runProgram({wasm: Buffer.from(system).toString('base64'), type: 'bool/T'})
  assert.equal(rejected.type, 'error')
  assert.match(rejected.message, /host access/)
})

test('marked examples keep CRLF and emoji offsets in open and closed test runs', {timeout: 10000}, async t => {
  const text = [
    '; @module', '; A sample 🐾.', '; @example', '; ```dx', '; (import value)',
    '; (test "proof 🐾" (= (value/count) 42))', '; ```', '', '(test "ordinary" false)', ''
  ].join('\r\n')
  const uri = 'file:///project/marked.test.dx'
  const value = 'file:///project/value.dx'
  const rpc = await client(t, {read: ({path}) => path === 'marked.test.dx' ? {content: text} : {error: 'not found'}})
  rpc.onRequest('dx/list', () => ['marked.test.dx', 'value.dx'])
  await rpc.sendNotification('textDocument/didOpen',
    {textDocument: {uri: value, version: 1, languageId: 'dx', text: '(export/fn count [] i32/T 42)'}})
  const {selection, suites} = await rpc.sendRequest('dx/affectedTests', {uri: value, version: 1})
  assert.deepEqual(suites.map(suite => suite.uri), [uri])
  const cases = suites[0].tests
  assert.deepEqual(cases.map(c => text.slice(c.start, c.end)), ['(= (value/count) 42)', 'false'])
  assert.deepEqual(cases.map(c => [c.range.start.line, c.range.start.character, c.range.end.character]),
    [[5, 19, 39], [8, 17, 22]])
  const fixture = await archive(t)
  const input = {uri, version: fixture.release.tag_name, archive: fixture.bytes}
  const check = async request => {
    const bytes = await rpc.sendRequest('dx/testModule', {...input, ...request})
    const events = await runTests(bytes, cases)
    assert.equal(events.at(-1).type, 'done', events.at(-1).message)
    const results = events.filter(event => event.type === 'result')
    assert.equal(results.length, 2)
    assert.equal(results[0].error, undefined)
    assert.match(results[1].error, /false/)
  }
  await check({selection})
  await rpc.sendNotification('textDocument/didOpen', {textDocument: {uri, version: 1, languageId: 'dx', text}})
  const listed = await rpc.sendRequest('dx/testList', {uri, version: 1})
  assert.deepEqual(listed, cases.map(({name, start, end}) => ({name, start, end})))
  await check({documentVersion: 1})
})

test('affected tests run closed callers against the open input and a shared dependency', {timeout: 10000}, async t => {
  const disk = new Map([
    ['z.test.dx', '(import helper)\r\n(test "ok🙂" (= (helper/value) 42))'],
    ['a.test.dx', '(import value) (test "first" (= (value/count) 42))'],
    ['helper.dx', '(import value) (export/fn value [] i32/T (value/count))'],
    ['other.test.dx', '(test "other" false)'],
    ['value.dx', '(export/fn count [] i32/T 0)']
  ])
  const reads = []
  const rpc = await client(t, {read({path}) {
    reads.push(path)
    return disk.has(path) ? {content: disk.get(path)} : {error: 'not found'}
  }})
  rpc.onRequest('dx/list', () => [...disk.keys(), '.hidden/x.test.dx', 'target/a.test.dx'])
  const uri = 'file:///project/value.dx'
  await rpc.sendNotification('textDocument/didOpen',
    {textDocument: {uri, version: 1, languageId: 'dx', text: '(export/fn count [] i32/T 42)'}})
  const preview = () => rpc.sendRequest('dx/affectedTests', {uri, version: 1})
  const {selection, suites} = await preview()
  assert.deepEqual(suites.map(s => s.uri), ['file:///project/a.test.dx', 'file:///project/z.test.dx'])
  assert.equal(reads.includes('value.dx'), false)
  assert.equal(reads.includes('target/a.test.dx'), false)
  assert.equal(reads.includes('.hidden/x.test.dx'), false)
  const [last] = suites[1].tests
  const body = '(= (helper/value) 42)'
  assert.equal(last.name, 'dx.test:ok🙂')
  assert.equal(disk.get('z.test.dx').slice(last.start, last.end), body)
  assert.equal(last.range.start.line, 1)
  assert.equal(last.range.start.character, '(test "ok🙂" '.length)
  assert.equal(last.range.end.character, last.range.start.character + body.length)
  const fixture = await archive(t)
  const build = (uri, ticket = selection) => rpc.sendRequest('dx/testModule', {
    uri, selection: ticket, version: fixture.release.tag_name, archive: fixture.bytes
  })
  await assert.rejects(build('file:///project/other.test.dx'), {code: -32801})
  const reuse = (selection, version = fixture.release.tag_name) => rpc.sendRequest('dx/testModule', {
    uri: suites[1].uri, selection, version
  })
  await assert.rejects(reuse(selection), /Supply the selected dX compiler/)
  for (const [i, {uri, tests}] of suites.entries()) {
    const events = await runTests(i ? await reuse(selection) : await build(uri), tests)
    assert.deepEqual(events.map(e => e.type), ['started', 'result', 'done'])
    assert.equal(events[1].error, undefined)
  }
  await assert.rejects(reuse(selection, 'v9.8.7'), /Supply the selected dX compiler/)
  const next = await preview()
  await assert.rejects(reuse(selection), {code: -32801})
  await assert.rejects(reuse(next.selection), /Supply the selected dX compiler/)
  await build(suites[0].uri, next.selection)
  disk.set('helper.dx', '(export/fn value [] i32/T 42)')
  await assert.rejects(reuse(next.selection), {code: -32801})
  const fresh = await preview()
  assert.deepEqual(fresh.suites.map(s => s.uri), [suites[0].uri])
  await assert.rejects(build(suites[0].uri), {code: -32801})
  await rpc.sendNotification('textDocument/didChange', {textDocument: {uri, version: 2},
    contentChanges: [{text: '(export/fn count [] i32/T 43)'}]})
  await assert.rejects(build(suites[0].uri, fresh.selection), {code: -32801})
  await assert.rejects(preview(), {code: -32801})
})

test('a test scan spans independent graphs and rejects a partial list beyond its own limit',
  {timeout: 15000}, async t => {
    const uri = 'file:///project/flag.dx'
    const source = '(import flag) (test "one" (flag/ok))\n;' + 'x'.repeat(1024 * 1024)
    const rpc = await client(t, {read: ({path}) => path.endsWith('.test.dx') ? {content: source} : {error: 'not found'}})
    let size = 9
    rpc.onRequest('dx/list', () => Array.from({length: size}, (_, i) => i + '.test.dx'))
    await rpc.sendNotification('textDocument/didOpen',
      {textDocument: {uri, version: 1, languageId: 'dx', text: '(export/fn ok [] bool/T true)'}})
    const preview = () => rpc.sendRequest('dx/affectedTests', {uri, version: 1})
    assert.equal((await preview()).suites.length, 9)
    size = 16
    await assert.rejects(preview(), /smaller folder to select affected dX tests/)
    size = 1
    assert.equal((await preview()).suites.length, 1)
  })

test('a newly affected suite invalidates the selection before its first run without a notification',
  {timeout: 10000}, async t => {
    const files = new Map([
      ['first.test.dx', '(import value) (test "first" (value/ok))'],
      ['other.test.dx', '(test "unrelated" true)']
    ])
    const rpc = await client(t, {read: ({path}) => files.has(path) ?
      {content: files.get(path)} : {error: 'not found'}})
    rpc.onRequest('dx/list', () => [...files.keys()])
    const uri = 'file:///project/value.dx'
    await rpc.sendNotification('textDocument/didOpen',
      {textDocument: {uri, version: 1, languageId: 'dx', text: '(export/fn ok [] bool/T true)'}})
    const fixture = await archive(t)
    const preview = () => rpc.sendRequest('dx/affectedTests', {uri, version: 1})
    const later = '(import value) (test "also" (! (value/ok)))'
    const inline = () => rpc.sendRequest('dx/affectedTests', {uri, version: 1, inline: true})
    for (const update of ['change', 'add']) {
      if (update === 'change') files.set('more.dx', '(fn ok [] bool/T true)')
      const {selection, suites} = await inline()
      assert.equal(suites.length, 1)
      files.set('more.dx', later)
      await assert.rejects(rpc.sendRequest('dx/testModule', {selection, uri: suites[0].uri,
        version: fixture.release.tag_name, archive: fixture.bytes}), {code: -32801}, update)
      assert.equal((await inline()).suites.length, 2)
      assert.equal((await preview()).suites.length, 1)
      files.delete('more.dx')
    }
    for (const update of ['edit', 'add', 'remove', 'manifest']) {
      files.delete('lib.dx')
      files.delete('added.test.dx')
      files.set('other.test.dx', '(test "unrelated" true)')
      const {selection, suites} = await preview()
      assert.equal(suites.length, 1)
      if (update === 'edit') files.set('other.test.dx', later)
      if (update === 'add') files.set('added.test.dx', later)
      if (update === 'remove') files.delete('other.test.dx')
      if (update === 'manifest') files.set('lib.dx', '(library "demo")')
      await assert.rejects(rpc.sendRequest('dx/testModule', {selection, uri: suites[0].uri,
        version: fixture.release.tag_name, archive: fixture.bytes}), {code: -32801}, update)
      if (update === 'edit' || update === 'add') assert.equal((await preview()).suites.length, 2)
    }
  })

for (const cancel of [true, false]) {
  test('affected test discovery discards a partial list on ' + (cancel ? 'cancellation' : 'a workspace edit'),
    {timeout: 8000}, async t => {
      const blocked = Promise.withResolvers()
      const resume = Promise.withResolvers()
      const rpc = await client(t, {read({path}) {
        if (path === 'z.test.dx') {
          blocked.resolve()
          return resume.promise
        }
        return path === 'a.test.dx' ? {content: '(import price) (test "first" (price/ok))'} : {error: 'not found'}
      }})
      rpc.onRequest('dx/list', () => ['a.test.dx', 'z.test.dx'])
      const uri = 'file:///project/price.dx'
      await rpc.sendNotification('textDocument/didOpen',
        {textDocument: {uri, version: 1, languageId: 'dx', text: '(export/fn ok [] bool/T true)'}})
      const source = new CancellationTokenSource()
      t.after(() => source.dispose())
      const pending = rpc.sendRequest('dx/affectedTests', {uri, version: 1}, source.token)
      await blocked.promise
      if (cancel) source.cancel()
      else await rpc.sendNotification('textDocument/didChange', {textDocument: {uri, version: 2},
        contentChanges: [{text: '(export/fn ok [] bool/T false)'}]})
      await assert.rejects(rpc.sendRequest('workspace/executeCommand', {command: 'missing'}), {code: -32602})
      resume.resolve({content: '(test "other" true)'})
      await assert.rejects(pending, {code: cancel ? -32800 : -32801})
      const next = await rpc.sendRequest('dx/affectedTests', {uri, version: cancel ? 1 : 2})
      assert.deepEqual(next.suites.map(s => s.uri), ['file:///project/a.test.dx'])
    })
}

for (const event of ['late save', 'buffer edit', 'closed import change']) {
  test('compiling tests during a ' + event, {timeout: 10000}, async t => {
    const fixture = await archive(t)
    const waiting = Promise.withResolvers()
    const resume = Promise.withResolvers()
    let value = 42
    const rpc = await client(t, {async read({path}) {
      if (path === 'number.dx') return {content: '(export/fn count [] i32/T 7)'}
      if (path !== 'value.dx') return {error: 'not found'}
      const content = '(export/fn get-count [] i32/T ' + value + ')'
      waiting.resolve()
      await resume.promise
      return {content}
    }})
    const uri = 'file:///project/example.test.dx'
    const dependency = 'file:///project/number.dx'
    const open = (uri, text) => rpc.sendNotification('textDocument/didOpen', {
      textDocument: {uri, languageId: 'dx', version: 1, text}
    })
    await open(dependency, '(import value) (export/fn count [] i32/T (value/get-count))')
    await open(uri, '(import number) (test "answer" (= (number/count) 42))')
    const request = {uri, documentVersion: 1, version: fixture.release.tag_name, archive: fixture.bytes}
    const listed = await rpc.sendRequest('dx/testList', {uri, version: 1})
    const pending = rpc.sendRequest('dx/testModule', request)
    await waiting.promise
    const paths = [dependency, uri]
    if (event === 'buffer edit') {
      await rpc.sendNotification('textDocument/didChange', {textDocument: {uri: dependency, version: 2},
        contentChanges: [{text: '(export/fn count [] i32/T 8)'}]})
    }
    if (event === 'closed import change') {
      value = 9
      paths.push('file:///project/value.dx')
    }
    await rpc.sendNotification('workspace/didChangeWatchedFiles', {changes: paths.map(uri => ({uri, type: 2}))})
    await rpc.sendRequest('textDocument/documentSymbol', {textDocument: {uri}})
    resume.resolve()
    const result = async bytes => (await runTests(bytes, listed)).find(e => e.type === 'result').error
    if (event === 'late save') {
      assert.equal(await result(await pending), undefined)
      // Closing the dependency makes its different disk contents visible again.
      await rpc.sendNotification('textDocument/didClose', {textDocument: {uri: dependency}})
    } else {
      await assert.rejects(pending, {code: -32801})
    }
    assert.match(await result(await rpc.sendRequest('dx/testModule', request)), /false/)
  })
}

// Bundle the browser-facing command module against a test host with in-memory workspace storage.
async function host(t, rpc, fixture, folder = true) {
  const commands = new Map()
  const disk = new Map()
  const errors = []
  const state = new Map()
  const pinned = new Map()
  const requests = []
  const builds = []
  const source = URI.parse('file:///project/main.dx')
  const output = URI.parse('file:///project/result.wasm')
  const api = {choice: undefined, release: fixture.release, bytes: fixture.bytes, failWrite: false,
    offline: false, select: false, save: true}
  const progress = new CancellationTokenSource()
  t.after(() => progress.dispose())
  const document = {uri: source, languageId: 'dx', version: 1}
  const storage = URI.parse('file:///storage')
  const vscode = {
    Uri: {joinPath: Utils.joinPath, parse: URI.parse}, CancellationError: class extends Error {},
    ProgressLocation: {Notification: 1}, commands: {registerCommand: (name, fn) => commands.set(name, fn)},
    window: {
      activeTextEditor: {document}, withProgress: (_, task) => task({}, progress.token),
      showInputBox: async options => {
        api.input = options
        return api.tag
      },
      showInformationMessage: async (_, options, ...choices) => {
        if (options?.modal) {
          api.choices = choices
          api.detail = options.detail
          return api.choice
        }
      },
      showWarningMessage: async () => api.select ? 'Choose Archive' : undefined,
      showOpenDialog: async () => [URI.parse('file:///manual.tar.gz')],
      showSaveDialog: async () => api.save ? output : undefined,
      showErrorMessage: message => errors.push(message)
    },
    workspace: {isTrusted: true, asRelativePath: uri => uri.path,
      fs: {
        createDirectory() {}, stat: async uri => ({size: disk.get(uri.path)?.length}),
        readFile: async uri => disk.get(uri.path),
        writeFile: async (uri, data) => {
          if (api.failWrite) throw new Error('interrupted storage')
          disk.set(uri.path, Uint8Array.from(data))
        },
        delete: uri => disk.delete(uri.path)
      }}
  }
  const memento = data => ({get: k => data.get(k), update: (k, value) => {
    if (value === undefined) data.delete(k)
    else data.set(k, value)
  }})
  const context = {globalStorageUri: storage, globalState: memento(state),
    storageUri: folder ? URI.parse('file:///workspace-storage') : undefined, workspaceState: memento(pinned)}
  const result = await build({entryPoints: ['src/install.ts'], platform: 'browser', target: 'es2022',
    format: 'cjs', bundle: true, write: false, external: ['vscode']})
  const bundle = {}
  const fetch = async url => {
    requests.push(url)
    if (api.blockNetwork) throw new Error('Unexpected network access')
    assert.match(url, /^https:\/\/api\.github\.com\/repos\/dialect-x\/dx\/releases\/(latest|tags\/v\d+\.\d+\.\d+|assets\/\d+)$/)
    if (url.endsWith('latest') || url.includes('/tags/')) return Response.json(api.release)
    if (api.offline) throw new Error('Download blocked')
    return new Response(api.bytes)
  }
  const load = new Function('module', 'require', 'fetch', result.outputFiles[0].text)
  load(bundle, id => { assert.equal(id, 'vscode'); return vscode }, fetch)
  const runtime = bundle.exports.buildCommands(context, {
    sendRequest(method, input, ...args) {
      if (method === 'dx/build') builds.push(input.version)
      return rpc.sendRequest(method, input, ...args)
    }
  })
  const run = name => commands.get('dx.' + name)()
  const open = text => rpc.sendNotification('textDocument/didOpen',
    {textDocument: {uri: source.toString(), text, languageId: 'dx', version: 1}})
  t.after(() => disk.clear())
  return {api, disk, errors, state, pinned, requests, builds, output, vscode, run, open, runtime}
}

test('the private runtime is opt-in, verified, reusable offline and retains the prior release on failure',
  {timeout: 20000}, async t => {
    const fixture = await archive(t)
    const rpc = await client(t)
    const {api, disk, errors, state, requests, output, vscode, run, open} = await host(t, rpc, fixture)
    await open('(import number) (export/fn answer [] i32/T (number/count))')
    await run('buildModule')
    assert.deepEqual(requests, [])
    assert.equal(disk.size, 0)
    api.choice = 'Download'
    vscode.workspace.isTrusted = false
    await run('installCompiler')
    assert.match(errors.pop(), /Trust this workspace/)
    assert.deepEqual(requests, [])
    vscode.workspace.isTrusted = true
    api.bytes = Uint8Array.from(fixture.bytes)
    api.bytes[10] ^= 1
    await run('installCompiler')
    assert.match(errors.pop(), /SHA-256/)
    assert.equal(state.size + disk.size, 0)
    api.offline = true
    api.select = true
    disk.set('/manual.tar.gz', fixture.bytes)
    await run('installCompiler')
    assert.deepEqual(errors, [])
    const accepted = state.get('dx.compiler')
    assert.equal(accepted.version, fixture.release.tag_name)
    assert.ok(disk.has('/storage/' + accepted.digest + '.tar.gz'))
    const count = requests.length
    await run('buildModule')
    assert.deepEqual(errors, [])
    const wasm = disk.get(output.path)
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports.answer(), 42)
    assert.equal(requests.length, count)
    await run('build')
    assert.match(errors.pop(), /main/)
    assert.equal(disk.get(output.path), wasm)
    api.release = {...fixture.release, prerelease: true}
    await run('installCompiler')
    assert.match(errors.pop(), /stable/)
    api.release = structuredClone(fixture.release)
    api.release.assets.find(a => a.name === 'dx-tools.tar.gz').id = 'offline'
    const before = requests.length
    await run('installCompiler')
    assert.match(errors.pop(), /Invalid dX release metadata/)
    assert.equal(requests.length, before + 1)
    assert.equal(state.get('dx.compiler'), accepted)
    api.release = {...fixture.release, tag_name: 'v9.9.9'}
    api.offline = false
    api.bytes = fixture.bytes
    const revised = structuredClone(fixture.release)
    const bytes = Buffer.from(fixture.bytes)
    bytes[4] ^= 1
    revised.assets.find(a => a.name === 'dx-tools.tar.gz').digest =
      'sha256:' + createHash('sha256').update(bytes).digest('hex')
    api.bytes = bytes
    api.release.assets = revised.assets
    await run('installCompiler')
    assert.match(errors.pop(), /version/)
    api.release = revised
    api.failWrite = true
    await run('installCompiler')
    assert.match(errors.pop(), /interrupted storage/)
    assert.equal(state.get('dx.compiler'), accepted)
    api.failWrite = false
    api.save = false
    await run('buildModule')
    assert.equal(disk.get(output.path), wasm)
    assert.deepEqual(errors, [])
    await run('installCompiler')
    assert.notEqual(state.get('dx.compiler').digest, accepted.digest)
    assert.equal(disk.has('/storage/' + accepted.digest + '.tar.gz'), false)
    assert.deepEqual(errors, [])
  })

test('a workspace keeps its own compiler through a default update, offline repairs and a return to the default',
  {timeout: 20000}, async t => {
    const first = await testArchive(t, 'v1.2.2')
    const next = await archive(t)
    const {api, disk, errors, state, pinned, requests, builds, run, open, runtime} = await host(t, await client(t), first)
    await open('(export/fn answer [] i32/T 42)')
    api.choice = 'Download'
    await run('installCompiler')
    const installed = state.get('dx.compiler')
    assert.equal(installed.version, first.release.tag_name)
    const count = requests.length
    api.tag = installed.version
    await run('selectWorkspaceCompiler')
    assert.equal(requests.length, count)
    assert.deepEqual(pinned.get('dx.compiler'), installed)
    const file = '/workspace-storage/' + installed.digest + '.tar.gz'
    assert.deepEqual(disk.get(file), disk.get('/storage/' + installed.digest + '.tar.gz'))

    api.release = next.release
    api.bytes = next.bytes
    await run('installCompiler')
    assert.equal(state.get('dx.compiler').version, next.release.tag_name)
    assert.ok(!disk.has('/storage/' + installed.digest + '.tar.gz'))
    const updated = requests.length
    await run('buildModule')
    assert.deepEqual(builds, [installed.version])
    disk.get(file)[4] ^= 1
    await run('buildModule')
    assert.match(errors.pop(), /damaged.*Select Workspace Compiler/)
    assert.deepEqual(builds, [installed.version])
    api.choice = 'Choose Archive'
    disk.set('/manual.tar.gz', disk.get(file))
    await run('selectWorkspaceCompiler')
    assert.match(errors.pop(), /digest/)
    assert.deepEqual(pinned.get('dx.compiler'), installed)
    disk.set('/manual.tar.gz', first.bytes)
    await run('selectWorkspaceCompiler')
    assert.equal((await runtime.acquire()).version, installed.version)
    assert.equal(requests.length, updated)

    api.tag = ''
    await run('selectWorkspaceCompiler')
    assert.equal(pinned.size, 0)
    assert.ok(!disk.has(file))
    await run('buildModule')
    assert.deepEqual(builds, [installed.version, next.release.tag_name])
    assert.equal(requests.length, updated)
    assert.deepEqual(errors, [])
  })

test('workspace selection validates an exact tag, waits for verification and retains the prior pin on failure',
  {timeout: 20000}, async t => {
    const fixture = await archive(t)
    const {api, errors, requests, pinned, state, run, runtime, vscode} = await host(t, await client(t), fixture)
    api.choice = 'Download'
    api.tag = fixture.release.tag_name
    vscode.workspace.isTrusted = false
    await run('selectWorkspaceCompiler')
    assert.match(errors.pop(), /Trust this workspace/)
    vscode.workspace.isTrusted = true
    api.tag = undefined
    await run('selectWorkspaceCompiler')
    assert.equal(api.input.validateInput(''), undefined)
    assert.equal(api.input.validateInput(fixture.release.tag_name), undefined)
    for (const tag of ['latest', 'v1.2', 'v1.2.3-rc.1', 'v1.2.3/../latest']) {
      assert.ok(api.input.validateInput(tag))
    }
    api.tag = '../latest'
    await run('selectWorkspaceCompiler')
    assert.match(errors.pop(), /stable release tag/)
    assert.deepEqual(requests, [])

    api.tag = 'v9.8.7'
    await run('selectWorkspaceCompiler')
    assert.match(errors.pop(), /different dX release/)
    assert.equal(requests.length, 1)
    assert.ok(requests[0].endsWith('/tags/v9.8.7'))
    assert.equal(pinned.size, 0)

    const wait = Promise.withResolvers()
    api.tag = wait.promise
    const pin = run('selectWorkspaceCompiler')
    const input = runtime.acquire()
    wait.resolve(fixture.release.tag_name)
    await pin
    assert.equal((await input).version, fixture.release.tag_name)
    assert.ok(requests[1].endsWith('/tags/' + fixture.release.tag_name))
    assert.match(requests[2], /\/assets\/\d+$/)
    assert.equal(state.size, 0)
    const saved = pinned.get('dx.compiler')
    const replacement = await testArchive(t, 'v1.2.1')
    api.tag = replacement.release.tag_name
    api.release = replacement.release
    api.bytes = replacement.bytes
    api.failWrite = true
    await run('selectWorkspaceCompiler')
    assert.match(errors.pop(), /interrupted storage/)
    assert.equal(pinned.get('dx.compiler'), saved)
    assert.equal((await runtime.acquire()).version, saved.version)
    pinned.set('dx.compiler', {version: 'invalid'})
    await assert.rejects(runtime.acquire(), /damaged/)
    assert.deepEqual(errors, [])
  })

test('a saved archive pins and repairs a fresh workspace offline without downloading release metadata',
  {timeout: 20000}, async t => {
    const fixture = await archive(t)
    const {api, disk, errors, requests, pinned, state, builds, output, vscode, run, open, runtime} =
      await host(t, await client(t), fixture)
    const tag = fixture.release.tag_name
    const asset = fixture.release.assets.find(a => a.name === 'dx-tools.tar.gz')
    const digest = asset.digest.slice(7)
    const selection = '--release ' + tag + ' --sha256 ' + digest
    const command = () => run('selectWorkspaceCompiler')
    api.blockNetwork = true
    api.tag = selection
    await command()
    assert.deepEqual(api.choices, ['Choose Archive'])
    assert.ok(api.detail.includes(digest))
    assert.equal(api.input.validateInput(selection), undefined)
    for (const bad of [selection.slice(0, -1), selection + 'e', selection + ' --archive foo',
      selection.replace(tag, 'latest'), selection.replace(tag, tag + '-rc.1'), selection.replace(digest, 'G'.repeat(64)),
      selection.replace(tag, 'v00.54.0'), 'v0.054.0', 'v0.54.01']) {
      assert.ok(api.input.validateInput(bad))
    }
    api.choice = 'Choose Archive'
    const choose = vscode.window.showOpenDialog
    vscode.window.showOpenDialog = async () => undefined
    await command()
    vscode.window.showOpenDialog = choose
    assert.equal(pinned.size + errors.length, 0)

    const stat = vscode.workspace.fs.stat
    vscode.workspace.fs.stat = async () => ({size: 16 * 1024 * 1024 + 1})
    await command()
    assert.match(errors.pop(), /Expected dx-tools/)
    disk.set('/manual.tar.gz', fixture.bytes)
    vscode.workspace.fs.stat = async () => ({size: fixture.bytes.length - 1})
    await command()
    assert.match(errors.pop(), /changed while reading/)
    vscode.workspace.fs.stat = stat
    const damaged = Uint8Array.from(fixture.bytes)
    damaged[10] ^= 1
    disk.set('/manual.tar.gz', damaged)
    await command()
    assert.match(errors.pop(), /SHA-256/)
    disk.set('/manual.tar.gz', fixture.bytes)
    api.tag = selection.replace(tag, 'v9.9.9')
    await command()
    assert.match(errors.pop(), /archive version/)
    assert.equal(pinned.size + state.size, 0)

    api.tag = selection
    await command()
    assert.deepEqual(errors, [])
    const saved = pinned.get('dx.compiler')
    assert.deepEqual(saved, {version: tag, asset: 'offline', digest, size: fixture.bytes.length})
    const file = '/workspace-storage/' + digest + '.tar.gz'
    disk.delete('/manual.tar.gz')
    await open('(export/fn answer [] i32/T 42)')
    await run('buildModule')
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(disk.get(output.path))).exports.answer(), 42)
    assert.deepEqual(builds, [tag])

    api.tag = selection.replace(digest, '0'.repeat(64))
    await command()
    assert.match(errors.pop(), /saved digest/)
    assert.equal(pinned.get('dx.compiler'), saved)
    disk.set(file, damaged)
    await assert.rejects(runtime.acquire(), /missing or damaged/)
    disk.set('/manual.tar.gz', fixture.bytes)
    api.tag = tag
    await command()
    assert.deepEqual(api.choices, ['Choose Archive'])
    assert.equal((await runtime.acquire()).version, tag)
    api.tag = ''
    await command()
    assert.ok(!disk.has(file))
    assert.equal(pinned.size + state.size, 0)
    assert.deepEqual(requests, [])
    assert.deepEqual(errors, [])
  })

test('selecting a compiler without an open workspace never starts a download', async t => {
  const {errors, requests, run} = await host(t, undefined, {}, false)
  await run('selectWorkspaceCompiler')
  assert.match(errors.pop(), /Open a folder/)
  assert.deepEqual(requests, [])
})

async function pendingDiscard(t, all) {
  const blocked = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const valid = {content: '(export/fn cost [] i32/T 42)'}
  let price = valid
  const rpc = await client(t, {capabilities: {workspace: {workspaceEdit: {documentChanges: true}}}, read({path}) {
    if (path !== 'price.dx') return {error: 'not found'}
    if (price) return price
    blocked.resolve()
    return resume.promise
  }})
  const uri = 'file:///project/main.dx'
  const text = '(import price)\n(fn f [] i32/T (let (spare i32/T) (price/cost) (let τ 1 0)))'
  const published = Promise.withResolvers()
  rpc.onNotification('textDocument/publishDiagnostics', event => {
    if (event.uri === uri && event.version === 1) published.resolve(event.diagnostics)
  })
  await rpc.sendNotification('workspace/didChangeConfiguration', {settings: {dx: {lint: {unusedLocals: true}}}})
  await rpc.sendNotification('textDocument/didOpen', {textDocument: {uri, version: 1, languageId: 'dx', text}})
  const [warning] = await published.promise
  assert.equal(warning.code, 'unused-local')
  const context = all ? {only: ['source.fixAll.dx'], diagnostics: []} : {diagnostics: [warning]}
  const source = new CancellationTokenSource()
  t.after(() => source.dispose())
  const actions = () => rpc.sendRequest('textDocument/codeAction', {
    textDocument: {uri}, range: warning.range, context
  }, source.token)
  price = {content: '(export/fn cost [] bool/T true)'}
  assert.deepEqual(await actions(), [])
  price = valid
  const [action] = await actions()
  assert.equal(action.edit.documentChanges[0].edits.length, all ? 2 : 1)
  price = undefined
  const pending = actions()
  await blocked.promise
  if (all) source.cancel()
  else await rpc.sendNotification('textDocument/didChange', {
    textDocument: {uri, version: 2}, contentChanges: [{text: text.replace('spare', 'newer')}]
  })
  await rpc.sendRequest('textDocument/documentSymbol', {textDocument: {uri}})
  price = valid
  resume.resolve(valid)
  await assert.rejects(pending, {code: all ? -32800 : -32801})
}

test('a discard rechecks current dependencies and rejects edits during the check', {timeout: 8000},
  t => pendingDiscard(t, false))

test('fix all rechecks dependencies and rejects cancellation during the proposal', {timeout: 8000},
  t => pendingDiscard(t, true))

async function pendingCall(t, method) {
  const blocked = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const rpc = await client(t, {read: ({path}) => {
    if (path !== 'wait.dx') return {error: 'not found'}
    blocked.resolve()
    return resume.promise
  }})
  const price = 'file:///project/price.dx'
  const main = 'file:///project/main.dx'
  const open = (uri, text) => rpc.sendNotification('textDocument/didOpen',
    {textDocument: {uri, languageId: 'dx', version: 1, text}})
  const prefix = '(fn f [] i32/T (price/total '
  const call = prefix + (method === 'inlayHint' ? '42))' : method === 'completion' ? ':' : '')
  await open(price, '(export/fn total [(units i32/T)] i32/T units)')
  await open(main, '(import price)\n(import wait)\n' + call)
  const position = {line: 2, character: call.length}
  const params = method === 'inlayHint' ? {range: {start: {line: 2, character: prefix.length}, end: position}} : {position}
  const hint = () => rpc.sendRequest('textDocument/' + method, {textDocument: {uri: main}, ...params})
  const pending = hint()
  await blocked.promise
  await rpc.sendNotification('textDocument/didChange', {
    textDocument: {uri: price, version: 2}, contentChanges: [{text: '(export/fn total [(qty i32/T)] i32/T qty)'}]
  })
  await rpc.sendRequest('textDocument/documentSymbol', {textDocument: {uri: price}})
  resume.resolve({content: '(export/fn delay [] i32/T 1)'})
  await assert.rejects(pending, {code: -32801})
  return hint()
}

test('signature help rejects a stale dependency while an unfinished call waits for imports', {timeout: 8000}, async t => {
  const hint = await pendingCall(t, 'signatureHelp')
  assert.equal(hint.signatures[0].label, '(fn total [(qty i32/T)] i32/T)')
})

test('argument label completion rejects stale imports and shows the new name', {timeout: 8000}, async t => {
  const items = await pendingCall(t, 'completion')
  assert.deepEqual(items.map(item => item.label), [':qty'])
})

test('an inlay edit cannot insert an obsolete parameter name after an imported file changes', {timeout: 8000}, async t => {
  const hints = await pendingCall(t, 'inlayHint')
  assert.deepEqual(hints.map(h => [h.label, h.textEdits[0].newText]), [[':qty', ':qty ']])
})

test('a completion on repaired input cannot return an obsolete imported export', {timeout: 8000}, async t => {
  const blocked = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const rpc = await client(t, {read: ({path}) => {
    if (path === 'wait.dx') {
      blocked.resolve()
      return resume.promise
    }
    return {error: 'not found'}
  }})
  const price = 'file:///project/price.dx'
  const main = 'file:///project/main.dx'
  const open = (uri, text) => rpc.sendNotification('textDocument/didOpen',
    {textDocument: {uri, languageId: 'dx', version: 1, text}})
  await open(price, '(export/fn old [] i32/T 0)')
  await open(main, '(import price)\n(import wait)\n(fn f [] i32/T (price/')
  const complete = () => rpc.sendRequest('textDocument/completion', {textDocument: {uri: main},
    position: {line: 2, character: '(fn f [] i32/T (price/'.length}})
  const pending = complete()
  await blocked.promise
  await rpc.sendNotification('textDocument/didChange', {
    textDocument: {uri: price, version: 2}, contentChanges: [{text: '(export/fn fresh [] i32/T 1)'}]
  })
  const symbols = await rpc.sendRequest('textDocument/documentSymbol', {textDocument: {uri: price}})
  assert.equal(symbols[0].name, 'fresh')
  resume.resolve({content: '(export/fn delay [] i32/T 1)'})
  await assert.rejects(pending, {code: -32801})
  assert.deepEqual((await complete()).map(item => item.label), ['fresh'])
})

test('repeated calls and references reuse checked results until an indirect input changes', {timeout: 8000}, async t => {
  let helper = '(export/fn value [] i32/T 2)'
  let manifest = false
  let reads = 0
  const unrelated = []
  const rpc = await client(t, {read: ({path}) => {
    if (path === 'cart.dx') return {content: '(import price :as p)\n(import extra)\n' +
      '(fn total [] i32/T (let f p/cost (+ (f) (extra/count))))'}
    if (path === 'fake.dx') return {content: '(import absent)\n(fn cost [] i32/T 1) ; p/cost'}
    if (path === 'lib.dx' && manifest) return {content: '(library "shop")'}
    if (path === 'rate.dx') return {content: helper}
    if (path === 'extra.dx') {
      reads++
      return {content: '(import rate)\n(export/fn count [] i32/T (rate/value))'}
    }
    if (path === 'absent.dx') unrelated.push(path)
    return {error: 'not found'}
  }})
  rpc.onRequest('dx/list', () => ['cart.dx', 'price.dx', 'fake.dx'])
  const textDocument = {uri: 'file:///project/price.dx'}
  await rpc.sendNotification('textDocument/didOpen', {textDocument: {...textDocument, version: 1,
    languageId: 'dx', text: '(export/fn cost [] i32/T 1)'}})
  const [item] = await rpc.sendRequest('textDocument/prepareCallHierarchy', {textDocument,
    position: {line: 0, character: 13}})
  const incoming = async () => (await rpc.sendRequest('callHierarchy/incomingCalls', {item}))
    .map(call => call.from.name)
  assert.deepEqual(await incoming(), ['total'])
  assert.deepEqual(await incoming(), ['total'])
  assert.deepEqual(unrelated, [])
  assert.equal(reads, 1)
  const refs = async () => (await rpc.sendRequest('textDocument/references', {
    textDocument, position: {line: 0, character: 13}, context: {includeDeclaration: false}
  })).map(hit => hit.uri)
  const cart = ['file:///project/cart.dx']
  assert.deepEqual(await refs(), cart)
  assert.deepEqual(await refs(), cart)
  assert.deepEqual(await incoming(), ['total'])
  assert.equal(reads, 2)
  const other = {uri: 'file:///project/other.dx'}
  const unchanged = async () => {
    assert.deepEqual(await incoming(), ['total'])
    assert.deepEqual(await refs(), cart)
    assert.equal(reads, 2)
  }
  await rpc.sendNotification('textDocument/didOpen', {textDocument: {...other, version: 1,
    languageId: 'dx', text: '(fn other [] i32/T 7)'}})
  await unchanged()
  await rpc.sendNotification('textDocument/didChange', {textDocument: {...other, version: 2},
    contentChanges: [{text: '(fn other [] i32/T 8)'}]})
  await unchanged()
  await rpc.sendNotification('textDocument/didClose', {textDocument: other})
  await unchanged()
  await rpc.sendNotification('workspace/didChangeWatchedFiles', {changes: [{uri: other.uri, type: 2}]})
  await unchanged()
  const changed = async content => {
    helper = content
    await rpc.sendNotification('workspace/didChangeWatchedFiles', {
      changes: [{uri: 'file:///project/rate.dx', type: 2}]
    })
    return incoming()
  }
  assert.deepEqual(await changed('(export/fn value [] bool/T false)'), [])
  assert.deepEqual(await refs(), [])
  assert.deepEqual(await changed('(export/fn value [] i32/T 42)'), ['total'])
  assert.deepEqual(await refs(), cart)
  assert.equal(reads, 6)
  // A previously missing manifest also affects the compiler's choice of import root.
  manifest = true
  await rpc.sendNotification('workspace/didChangeWatchedFiles', {
    changes: [{uri: 'file:///project/lib.dx', type: 1}]
  })
  assert.deepEqual(await incoming(), ['total'])
  assert.deepEqual(await refs(), cart)
  assert.equal(reads, 8)
})

async function projectHost() {
  const result = await build({
    stdin: {contents: "export {Project} from './src/project'; export {language} from './src/engine'", resolveDir: process.cwd()},
    platform: 'node', format: 'cjs', bundle: true, write: false, target: 'es2022'
  })
  const bundle = {}
  new Function('module', 'require', result.outputFiles[0].text)(bundle, createRequire(import.meta.url))
  const {Project, language} = bundle.exports
  return {Project, engine: language(await bundledAssets())}
}

test('a long workspace check processes cancellation before starting another file in the batch', async t => {
  const {Project, engine} = await projectHost()
  const folder = URI.parse('file:///project')
  const project = new Project(engine, {
    list: async () => ['a.dx', 'b.dx', 'c.dx'],
    read: async (_, path) => path === 'lib.dx' ? {error: 'not found'} : {content: '(fn answer [] i32/T 1)'}
  }, true)
  project.roots.set(folder.toString(), folder)
  const source = new CancellationTokenSource()
  const visited = []
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  await assert.rejects(async () => {
    for await (const {uri} of project.checks(project.checkpoint(source.token))) {
      visited.push(uri)
      if (visited.length === 1) {
        now += 1000
        setTimeout(() => source.cancel(), 0)
      }
    }
  }, {code: -32800})
  assert.deepEqual(visited, ['file:///project/a.dx'])
  assert.equal((await Array.fromAsync(project.checks(() => {}))).length, 3)
})

test('every bundled module checks under its installed URI without reading the workspace', async () => {
  const {Project, engine} = await projectHost()
  const project = new Project(engine, {
    list: async () => assert.fail('Unexpected workspace listing'),
    read: async () => assert.fail('Unexpected workspace read')
  }, true)
  assert.ok(engine.standard.has('std/iter.dx'))
  for (const path of engine.standard.keys()) {
    const file = await project.file(Utils.joinPath(URI.parse('dx-std:/'), path).toString())
    const snapshot = await project.prepare(file)
    assert.equal(snapshot.input.entry, path)
    assert.equal(snapshot.problem(), undefined, path)
  }
})

test('repeat checks reuse a loose module until a caller appears or disappears', async () => {
  const {Project, engine} = await projectHost()
  const folder = URI.parse('file:///project')
  const source = 'sub/m.dx'
  const files = new Map([
    [source, '(import sub/n) (export/fn read [] i32/T (n/one))'],
    ['sub/n.dx', '(export/fn one [] i32/T 1)']
  ])
  const prepared = []
  const prepare = engine.prepare
  engine.prepare = async (input, ...options) => {
    prepared.push(input.entry)
    return prepare(input, ...options)
  }
  let lists = 0
  const project = new Project(engine, {
    list: async () => { lists++; return [...files.keys()] },
    read: async (_, path) => files.has(path) ? {content: files.get(path)} : {error: 'not found'}
  }, true)
  project.roots.set(folder.toString(), folder)
  async function check(expected, errors) {
    const entries = await Array.fromAsync(project.checks(() => {}))
    assert.equal(lists, 1)
    lists = 0
    assert.equal(entries.filter(e => e.error).length, errors)
    assert.deepEqual(prepared.splice(0).sort(), [...expected].sort())
  }
  await check(files.keys(), 1)
  await check([], 1)
  files.set('run.dx', '(import sub/m)')
  await check(['run.dx', source], 0)
  await check([], 0)
  files.delete('run.dx')
  await check([source], 1)
})

test('the workspace index charges trace locations as well as source and warning text', async () => {
  const {Project, engine} = await projectHost()
  const folder = URI.parse('file:///project')
  const source = [
    '; @returns-unit ms', '(fn now [] i32/T 1000)',
    '; @param-unit delay s', '(fn wait [(delay i32/T)] i32/T delay)',
    '(fn slow [] i32/T (let duration (now) (wait duration)))'
  ].join('\n')
  const project = new Project(engine, {
    list: async () => ['timer.dx'],
    read: async (_, path) => path === 'timer.dx' ? {content: source} : {error: 'not found'}
  }, true)
  project.roots.set(folder.toString(), folder)
  const size = async (flow, related) => {
    project.invalidate()
    project.flow = flow
    project.relatedInformation = related
    const [entry] = await Array.fromAsync(project.checks(() => {}))
    assert.equal(entry.warnings.length, flow ? 1 : 0)
    return {units: project.indexUnits, warnings: entry.warnings}
  }
  const plain = await size(false, false)
  const short = await size(true, false)
  const full = await size(true, true)
  assert.ok(short.units >= plain.units + short.warnings[0].message.length)
  assert.deepEqual(full.warnings[0].relatedInformation.map(step => step.message), [
    'Result unit declared here.', 'Read here.', 'Received as parameter 1.', 'Parameter unit declared here.'
  ])
  const links = full.warnings[0].relatedInformation.reduce((count, {location, message}) =>
    count + location.uri.length + message.length, 0)
  assert.ok(full.units >= short.units + links)
})

test('a repeat workspace check prepares only callers of changed inputs', {timeout: 8000}, async () => {
  // Count compiler requests independently of reads that revalidate closed files on disk.
  const {Project, engine} = await projectHost()
  const prepared = []
  const scans = []
  const lintScans = []
  const prepare = engine.prepare
  engine.prepare = async (input, read) => {
    prepared.push(input.entry)
    const document = await prepare(input, read)
    return {...document, problem(scan) {
      assert.ok(scan)
      scans.push(scan)
      return document.problem(scan)
    }, lint(file, scan, ...settings) {
      assert.ok(scan)
      lintScans.push(scan)
      return document.lint(file, scan, ...settings)
    }}
  }
  const files = new Map([
    ['order.dx', '(import price)\n(export/fn total [] i32/T (price/cost))'],
    ['order.test.dx', '(import order)\n(test "one" (= (order/total) 1))'],
    ['price.dx', '(export/fn cost [] i32/T 1)'],
    ['other.dx', '(fn other [] i32/T 2)']
  ])
  const folder = URI.parse('file:///project')
  const uri = name => Utils.joinPath(folder, name).toString()
  const project = new Project(engine, {
    list: async () => [...files.keys()],
    read: async (_, path) => files.has(path) ? {content: files.get(path)} : {error: 'not found'}
  }, true)
  project.roots.set(folder.toString(), folder)
  const previous = new Set()
  async function check(expected, errors = 0) {
    const entries = await Array.fromAsync(project.checks(() => {}))
    assert.equal(entries.length, 4)
    assert.equal(entries.filter(e => e.error).length, errors)
    assert.equal(scans.length, prepared.length)
    if (scans.length) {
      assert.equal(new Set(scans).size, 1)
      assert.ok(!previous.has(scans[0]))
      previous.add(scans[0])
      scans.length = 0
    }
    assert.deepEqual(prepared.splice(0).sort(), [...expected].sort())
  }
  const callers = ['order.dx', 'order.test.dx', 'price.dx']
  await check(files.keys())
  await check([])
  files.set('price.dx', '(export/fn cost [] bool/T true)')
  await check(callers, 2)
  await check([], 2)
  const price = uri('price.dx')
  project.open.set(price, project.buffer({uri: price, languageId: 'dx', version: 1, text: '(export/fn cost [] i32/T 1)'}))
  project.invalidate(price)
  await check(callers)
  project.invalidate(uri('other.dx'))
  await check(['other.dx'])
  project.close(price)
  await check(callers, 2)

  // Relative paths are identical across these folders.
  const sibling = URI.parse('file:///sibling')
  project.roots.set(sibling.toString(), sibling)
  project.invalidate(price)
  const entries = await Array.fromAsync(project.checks(() => {}))
  assert.equal(entries.length, 8)
  assert.equal(entries.filter(e => e.error).length, 4)
  assert.equal(new Set(scans).size, 2)
  assert.ok(scans.every(scan => !previous.has(scan)))

  // A file already checked as an import still reports its own unread name in each folder.
  project.unusedLocals = true
  project.invalidate()
  files.set('price.dx', '(export/fn cost [] i32/T (let spare 1 1))')
  const linted = await Array.fromAsync(project.checks(() => {}))
  assert.equal(lintScans.length, 8)
  assert.equal(new Set(lintScans).size, 2)
  assert.ok(lintScans.every(scan => !scans.includes(scan) && !previous.has(scan)))
  assert.deepEqual(linted.filter(e => e.warnings?.length).map(e => e.uri).sort(),
    [uri('price.dx'), Utils.joinPath(sibling, 'price.dx').toString()])
  assert.ok(linted.every(e => !e.error && !e.skipped))
})

test('a workspace check reports shared errors once and identifies unreadable sources', {timeout: 8000}, async t => {
  const files = new Map([
    ['price.dx', '(export/fn cost [] i32/T false)'],
    ['cart.dx', '(import price)\n(fn total [] i32/T (price/cost))'],
    ['order.dx', '(import price)\n(fn show [] i32/T (price/cost))'],
    ['blocked.dx', undefined]
  ])
  const reads = []
  const rpc = await client(t, {read({path}) {
    reads.push(path)
    return files.get(path) ? {content: files.get(path)} : {error: files.has(path) ? 'cannot read source' : 'not found'}
  }})
  rpc.onRequest('dx/list', () => [...files.keys()])
  const events = new Map()
  rpc.onNotification('textDocument/publishDiagnostics', ({uri, diagnostics}) => events.set(uri, diagnostics))
  const check = () => rpc.sendRequest('workspace/executeCommand', {command: 'dx.checkWorkspace'})
  const price = 'file:///project/price.dx'
  const blocked = 'file:///project/blocked.dx'
  const expected = {checked: 3, errors: 2, skipped: 1}
  assert.deepEqual(await check(), expected)
  assert.equal(reads.filter(path => path === 'lib.dx').length, 1)
  assert.equal(reads.filter(path => path === 'price.dx').length, 1)
  assert.deepEqual([...events.keys()].sort(), [blocked, price])
  assert.equal(events.get(price).length, 1)
  assert.match(events.get(price)[0].message, /bool\/T/)
  assert.match(events.get(blocked)[0].message, /Could not read/)
  reads.length = 0
  assert.deepEqual(await check(), expected)
  assert.equal(reads.filter(path => path === 'lib.dx').length, 1)
  const changed = (uri, type) => rpc.sendNotification('workspace/didChangeWatchedFiles', {changes: [{uri, type}]})
  await changed('file:///project/cart.dx', 2)
  await rpc.sendRequest('workspace/symbol', {query: 'total'})
  assert.match(events.get(blocked)[0]?.message ?? '', /Could not read/)
  assert.equal(events.get(price).length, 1)
  files.set('blocked.dx', '(fn answer [] i32/T 42)')
  await changed(blocked, 2)
  await rpc.sendRequest('workspace/symbol', {query: 'answer'})
  assert.deepEqual(events.get(blocked), [])
  assert.deepEqual(await check(), {checked: 4, errors: 1, skipped: 0})
  assert.deepEqual(events.get(blocked), [])
  files.set('price.dx', '(export/fn cost [] i32/T 3)')
  await changed(price, 2)
  assert.deepEqual(await check(), {checked: 4, errors: 0, skipped: 0})
  assert.deepEqual(events.get(price), [])
  assert.ok(reads.includes('lib.dx'))
})

test('large renames accept progress cancellation and reuse a supplied token on the next request', {timeout: 8000}, async t => {
  const paused = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const price = '(export/fn cost [] i32/T 3)'
  const order = '(import price)\n(fn total [] i32/T (price/cost))'
  const names = Array.from({length: 25}, (_, i) => 'a' + String(i).padStart(2, '0') + '.dx')
  const rpc = await client(t, {
    capabilities: {workspace: {workspaceEdit: {documentChanges: true}}, window: {workDoneProgress: true}},
    read({path}) {
      if (path === 'a12.dx') {
        paused.resolve()
        return resume.promise
      }
      return names.includes(path) ? {content: order} : {error: 'not found'}
    }
  })
  const uri = 'file:///project/price.dx'
  rpc.onRequest('dx/list', () => [...names, 'price.dx'])
  await rpc.sendNotification('textDocument/didOpen', {textDocument: {uri, version: 1, languageId: 'dx', text: price}})
  const params = {textDocument: {uri}, position: {line: 0, character: 12}, newName: 'amount'}
  const updates = []
  const created = []
  rpc.onRequest('window/workDoneProgress/create', ({token}) => {
    created.push(token)
    if (created.length > 1) throw new Error('Progress is unavailable')
    rpc.onProgress(new ProgressType(), token, event => updates.push(event))
    return null
  })
  const pending = rpc.sendRequest('textDocument/rename', params)
  await paused.promise
  assert.equal(created.length, 1)
  assert.equal(updates[0].kind, 'begin')
  assert.equal(updates[0].cancellable, true)
  assert.equal(updates.at(-1).message, '12 of 26 files')
  await rpc.sendNotification('window/workDoneProgress/cancel', {token: created[0]})
  await assert.rejects(rpc.sendRequest('workspace/executeCommand', {command: 'missing'}), {code: -32602})
  resume.resolve({content: order})
  await assert.rejects(pending, {code: -32800})
  assert.equal(updates.at(-1).kind, 'end')
  assert.equal(updates.filter(event => event.kind === 'end').length, 1)
  const supplied = []
  rpc.onProgress(new ProgressType(), 0, event => supplied.push(event))
  const retry = await rpc.sendRequest('textDocument/rename', {...params, workDoneToken: 0})
  assert.equal(retry.documentChanges.length, 26)
  assert.equal(created.length, 1)
  assert.equal(supplied[0].kind, 'begin')
  assert.equal(supplied.at(-3).message, '26 of 26 files')
  assert.equal(supplied.at(-2).message, 'Verifying workspace inputs')
  assert.equal(supplied.at(-1).kind, 'end')
  assert.equal(supplied.filter(event => event.kind === 'end').length, 1)
  const declined = await rpc.sendRequest('textDocument/rename', params)
  assert.equal(created.length, 2)
  assert.deepEqual(declined, retry)
})

for (const event of ['cancel', 'edit', 'disk', 'new caller']) {
  test('a project rename discards all edits after ' + event, {timeout: 8000}, async t => {
    const waiting = Promise.withResolvers()
    const resume = Promise.withResolvers()
    const files = new Map([
      ['price.dx', '(export/fn cost [] i32/T 3)'],
      ['order.dx', '(import price)\n(fn total [] i32/T (price/cost))']
    ])
    let suspend = true
    const rpc = await client(t, {
      capabilities: {workspace: {workspaceEdit: {documentChanges: true}}},
      read({path}) {
        if (!files.has(path)) return {error: 'not found'}
        if (suspend && path === 'order.dx') {
          suspend = false
          waiting.resolve()
          return resume.promise
        }
        return {content: files.get(path)}
      }
    })
    rpc.onRequest('dx/list', () => [...files.keys()])
    const uri = 'file:///project/price.dx'
    await rpc.sendNotification('textDocument/didOpen', {textDocument: {
      uri, version: 1, languageId: 'dx', text: files.get('price.dx')
    }})
    const source = new CancellationTokenSource()
    t.after(() => source.dispose())
    const params = {textDocument: {uri}, position: {line: 0, character: 12}, newName: 'amount'}
    const pending = rpc.sendRequest('textDocument/rename', params, source.token)
    const original = files.get('order.dx')
    await waiting.promise
    if (event === 'cancel') source.cancel()
    if (event === 'edit') await rpc.sendNotification('textDocument/didChange', {
      textDocument: {uri, version: 2}, contentChanges: [{text: files.get('price.dx') + ' '}]
    })
    if (event === 'disk') files.set('order.dx', '; moved\n' + original)
    if (event === 'new caller') files.set('other.dx', original)
    await assert.rejects(rpc.sendRequest('workspace/executeCommand', {command: 'missing'}), {code: -32602})
    resume.resolve({content: original})
    await assert.rejects(pending, {code: event === 'cancel' ? -32800 : -32801})
    const retry = await rpc.sendRequest('textDocument/rename', params)
    assert.equal(retry.documentChanges.length, files.size)
    assert.equal(retry.documentChanges[0].edits[0].range.start.line, event === 'disk' ? 2 : 1)
    assert.equal(retry.documentChanges.at(-1).textDocument.version, event === 'edit' ? 2 : 1)
    assert.equal(retry.changeAnnotations, undefined)
  })
}

for (const event of ['cancellation', 'an edit', 'a lint setting change']) {
  test('workspace checks publish no partial results after ' + event,
    {timeout: 8000}, async t => {
      const blocked = Promise.withResolvers()
      const resume = Promise.withResolvers()
      const rpc = await client(t, {read({path}) {
        if (path === 'broken.dx') return {content: '(fn broken [] i32/T false)'}
        if (path === 'main.dx') return {content: '(import wait)\n(fn total [(fee i32/T)] i32/T (wait/value))'}
        if (path === 'wait.dx') {
          blocked.resolve()
          return resume.promise
        }
        return {error: 'not found'}
      }})
      rpc.onRequest('dx/list', () => ['broken.dx', 'main.dx'])
      const events = []
      rpc.onNotification('textDocument/publishDiagnostics', event => events.push(event))
      const source = new CancellationTokenSource()
      t.after(() => source.dispose())
      const pending = rpc.sendRequest('workspace/executeCommand', {command: 'dx.checkWorkspace'}, source.token)
      await blocked.promise
      if (event === 'cancellation') source.cancel()
      else if (event === 'a lint setting change') await rpc.sendNotification('workspace/didChangeConfiguration',
        {settings: {dx: {lint: {unusedLocals: true}}}})
      else await rpc.sendNotification('workspace/didChangeWatchedFiles', {
        changes: [{uri: 'file:///project/broken.dx', type: 2}]
      })
      // A later request confirms the server has processed the notification before the read completes.
      await assert.rejects(rpc.sendRequest('workspace/executeCommand', {command: 'missing'}), {code: -32602})
      resume.resolve({content: '(export/fn value [] i32/T 1)'})
      await assert.rejects(pending, {code: event === 'cancellation' ? -32800 : -32801})
      assert.deepEqual(events, [])
      const summary = {checked: 2, errors: 1, skipped: 0}
      const lint = event === 'a lint setting change'
      assert.deepEqual(await rpc.sendRequest('workspace/executeCommand', {command: 'dx.checkWorkspace'}),
        lint ? {...summary, warnings: 1} : summary)
      assert.equal(events.length, lint ? 2 : 1)
      if (lint) assert.equal(events.find(e => e.uri.endsWith('/main.dx')).diagnostics[0].code, 'unused-local')
    })
}

test('a workspace symbol index refreshes just the changed declaration source', {timeout: 8000}, async t => {
  const files = {'a.dx': '(fn left [] i32/T 0)', 'b.dx': '(fn right [] i32/T 0)'}
  const reads = []
  const rpc = await client(t, {read: ({path}) => {
    reads.push(path)
    return {content: files[path]}
  }})
  rpc.onRequest('dx/list', () => Object.keys(files))
  const find = async query => (await rpc.sendRequest('workspace/symbol', {query})).map(s => s.name).sort()
  assert.deepEqual(await find(''), ['left', 'right'])
  assert.deepEqual(await find('igh'), ['right'])
  assert.deepEqual(reads.sort(), ['a.dx', 'b.dx'])
  files['a.dx'] = '(fn next [] i32/T 3)'
  await rpc.sendNotification('workspace/didChangeWatchedFiles', {
    changes: [{uri: 'file:///project/a.dx', type: 2}]
  })
  assert.deepEqual(await find(''), ['next', 'right'])
  assert.deepEqual(reads, ['a.dx', 'b.dx', 'a.dx'])
})

test('package definitions avoid discovery and an edit supersedes a pending reference search', {timeout: 8000}, async t => {
  const reads = []
  const blocked = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const rpc = await client(t, {read: ({path}) => {
    reads.push(path)
    return path === 'rates/lib.dx' ? {content: '(library "prices")'} : {error: 'not found'}
  }})
  let lists = 0
  rpc.onRequest('dx/list', ({manifests}) => {
    if (!manifests) return []
    lists++
    blocked.resolve()
    return resume.promise
  })
  const uri = 'file:///project/app/lib.dx'
  const text = '(library "client" (depend fees (path "../rates")))'
  const pos = {textDocument: {uri}, position: {line: 0, character: text.indexOf('fees')}}
  await rpc.sendNotification('textDocument/didOpen', {textDocument: {uri, text, version: 1, languageId: 'dx'}})
  const target = await rpc.sendRequest('textDocument/definition', pos)
  assert.equal(target.uri, 'file:///project/rates/lib.dx')
  assert.equal(lists, 0)
  assert.deepEqual(reads, ['rates/lib.dx'])
  const pending = rpc.sendRequest('textDocument/references', {...pos, context: {includeDeclaration: false}})
  await blocked.promise
  await rpc.sendNotification('textDocument/didChange', {
    textDocument: {uri, version: 2}, contentChanges: [{text: text.replace('rates', 'other')}]
  })
  resume.resolve(['app/lib.dx', 'rates/lib.dx', 'other/lib.dx'])
  await assert.rejects(pending, {code: -32801})
  assert.equal(await rpc.sendRequest('textDocument/definition', pos), null)
  assert.equal(lists, 1)
})

test('package discovery reads only reachable manifests and cancels between batches', {timeout: 8000}, async t => {
  const paths = Array.from({length: 90}, (_, i) => 'package' + i + '/lib.dx')
  const reads = []
  const blocked = Promise.withResolvers()
  const resume = Promise.withResolvers()
  let hold = false
  const rpc = await client(t, {read: async ({path}) => {
    reads.push(path)
    if (hold) {
      blocked.resolve()
      await resume.promise
    }
    return {content: '(library "api" (expose one))'}
  }})
  rpc.onRequest('dx/list', ({manifests, directory}) => {
    assert.equal(manifests, true)
    assert.equal(directory, undefined)
    return [...paths, 'package0/data/lib.dx', '.other/lib.dx', '_build/lib.dx', 'source.dx']
  })
  const query = {command: 'dx.listPackages'}
  const rows = await rpc.sendRequest('workspace/executeCommand', query)
  assert.equal(rows.length, paths.length)
  assert.deepEqual(reads.sort(), paths.sort())
  reads.length = 0
  hold = true
  const cancel = new CancellationTokenSource()
  const pending = rpc.sendRequest('workspace/executeCommand', query, cancel.token)
  await blocked.promise
  cancel.cancel()
  resume.resolve()
  await assert.rejects(pending, {code: -32800})
  assert.ok(reads.length > 0 && reads.length < paths.length)
  cancel.dispose()
})

test('package discovery stops when the workspace changes and rejects oversized lists before reading', {timeout: 8000}, async t => {
  let reads = 0
  const blocked = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const rpc = await client(t, {read: () => {
    reads++
    return {content: '(library "api")'}
  }})
  let overflow = false
  rpc.onRequest('dx/list', () => {
    if (overflow) return Array.from({length: 8193}, (_, i) => i + '/lib.dx')
    blocked.resolve()
    return resume.promise
  })
  const list = () => rpc.sendRequest('workspace/executeCommand', {command: 'dx.listPackages'})
  const pending = list()
  await blocked.promise
  await rpc.sendNotification('workspace/didChangeWatchedFiles', {
    changes: [{uri: 'file:///project/api/lib.dx', type: 2}]
  })
  resume.resolve(['api/lib.dx'])
  await assert.rejects(pending, {code: -32801})
  overflow = true
  await assert.rejects(list(), /smaller folder/)
  assert.equal(reads, 0)
})

test('editing a closed caller during discovery reports a modified workspace', {timeout: 8000}, async t => {
  const blocked = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const rpc = await client(t)
  rpc.onRequest('dx/list', () => {
    blocked.resolve()
    return resume.promise
  })
  const textDocument = {uri: 'file:///project/price.dx'}
  await rpc.sendNotification('textDocument/didOpen', {textDocument: {...textDocument, version: 1,
    languageId: 'dx', text: '(export/fn cost [] i32/T 1)'}})
  const pending = rpc.sendRequest('textDocument/references', {textDocument,
    position: {line: 0, character: 13}, context: {includeDeclaration: false}})
  await blocked.promise
  await rpc.sendNotification('workspace/didChangeWatchedFiles', {
    changes: [{uri: 'file:///project/cart.dx', type: 2}]
  })
  await rpc.sendRequest('textDocument/documentSymbol', {textDocument})
  resume.resolve(['price.dx', 'cart.dx'])
  await assert.rejects(pending, {code: -32801})
})

test('a restricted workspace uses only the active buffer and bundled sources', {timeout: 8000}, async t => {
  let reads = 0
  const rpc = await client(t, {trusted: false, read() { reads++; return {error: 'not found'} }})
  rpc.onRequest('dx/list', () => { reads++; return [] })
  await assert.rejects(rpc.sendRequest('workspace/executeCommand', {command: 'dx.checkWorkspace'}), /Trust this workspace/)
  const price = 'file:///project/price.dx'
  const main = 'file:///project/main.dx'
  const open = (uri, text) => rpc.sendNotification('textDocument/didOpen',
    {textDocument: {uri, languageId: 'dx', version: 1, text}})
  await open(price, '(export/fn cost [] i32/T 0)')
  await open(main, '(import price)\n(fn f [] i32/T (price/cost))')
  await assert.rejects(rpc.sendRequest('dx/affectedTests', {uri: price, version: 1}), /trusted workspace/)
  await assert.rejects(rpc.sendRequest('dx/prepareExpression',
    {uri: price, version: 1, expression: '(price/cost)'}), /trusted dX workspace/)
  const query = () => rpc.sendRequest('textDocument/definition', {textDocument: {uri: main},
    position: {line: 1, character: 17}})
  assert.equal(await query(), null)
  assert.deepEqual(await rpc.sendRequest('workspace/symbol', {query: 'cost'}), [])
  await assert.rejects(rpc.sendRequest('workspace/executeCommand', {command: 'dx.listPackages'}), /trusted folder/)
  const user = 'file:///project/shop/lib.dx'
  const declaration = '(library "shop" (depend fees (path "../rates")))'
  await open(user, declaration)
  const at = {textDocument: {uri: user}, position: {line: 0, character: declaration.indexOf('fees')}}
  assert.equal(await rpc.sendRequest('textDocument/definition', at), null)
  assert.deepEqual(await rpc.sendRequest('textDocument/references', {...at, context: {includeDeclaration: true}}), [])
  for (const method of ['dx/testModule', 'dx/verify', 'dx/build']) {
    await assert.rejects(rpc.sendRequest(method, {
      uri: main, documentVersion: 1, version: 'v1.2.3', archive: new Uint8Array()
    }), /Trust this workspace/)
  }
  assert.equal(reads, 0)
  await rpc.sendNotification('dx/trust')
  assert.equal((await query()).uri, price)
  assert.ok(reads > 0)
})
