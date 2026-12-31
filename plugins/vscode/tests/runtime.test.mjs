import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {copyFile, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test} from 'node:test'
import {Worker} from 'node:worker_threads'
import {build} from 'esbuild'
import {createMessageConnection, PortMessageReader, PortMessageWriter} from 'vscode-jsonrpc/node'
import {URI, Utils} from 'vscode-uri'

async function archive(t) {
  if (process.env.DX_VSCODE_ARCHIVE && process.env.DX_VSCODE_METADATA) {
    return {
      bytes: await readFile(process.env.DX_VSCODE_ARCHIVE),
      release: JSON.parse(await readFile(process.env.DX_VSCODE_METADATA, 'utf8'))
    }
  }
  const dir = await mkdtemp(join(tmpdir(), 'dx-release-'))
  t.after(() => rm(dir, {recursive: true, force: true}))
  const kit = join(dir, 'dx-tools')
  for (const name of ['lib', 'std', 'tools']) await mkdir(join(kit, name), {recursive: true})
  await copyFile('../../lib/dx.wasm', join(kit, 'lib/dx.wasm'))
  await copyFile('../../std/text.dx', join(kit, 'std/text.dx'))
  await writeFile(join(kit, 'tools/version.txt'), 'v1.2.3\n', {flag: 'wx'})
  const bytes = execFileSync('tar', ['--format=ustar', '-czf', '-', '-C', dir, 'dx-tools'],
    {maxBuffer: 16 * 1024 * 1024, env: {...process.env, COPYFILE_DISABLE: '1'}})
  const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex')
  return {bytes, release: {draft: false, prerelease: false, tag_name: 'v1.2.3',
    assets: [{name: 'dx-tools.tar.gz', digest, id: 91, size: bytes.length}]}}
}

async function client(t, options = {}) {
  const worker = new Worker(new URL('../dist/server.js', import.meta.url))
  const rpc = createMessageConnection(new PortMessageReader(worker), new PortMessageWriter(worker))
  t.after(async () => {
    rpc.dispose()
    await worker.terminate()
  })
  rpc.listen()
  const load = file => readFile('dist/' + file)
  const assets = {editor: await load('editor.wasm'), kit: await load('kit.wasm'),
    protocol: await load('protocol.wasm'), standard: await load('std.tar')}
  rpc.onRequest('dx/read', options.read ?? (({path}) => path === 'number.dx' ?
    {content: '(export/fn count [] i32/T 42)'} : {error: 'not found'}))
  await rpc.sendRequest('initialize', {processId: null, rootUri: 'file:///project', capabilities: {},
    initializationOptions: {assets, trusted: options.trusted ?? true}})
  await rpc.sendNotification('initialized', {})
  return rpc
}

async function runTests(bytes, selected) {
  const worker = new Worker(new URL('../dist/desktop-test.js', import.meta.url))
  try {
    return await new Promise((resolve, reject) => {
      const events = []
      worker.once('error', reject)
      worker.once('exit', code => reject(new Error('Early test worker exit ' + code)))
      worker.on('message', event => {
        events.push(event)
        if (event.type === 'done' || event.type === 'error') resolve(events)
      })
      worker.postMessage({bytes, selected})
    })
  } finally {
    await worker.terminate()
  }
}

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
})

// Bundle the browser-facing command module against a test host with in-memory workspace storage.
async function host(t, rpc, fixture) {
  const commands = new Map()
  const disk = new Map()
  const errors = []
  const state = new Map()
  const requests = []
  const source = URI.parse('file:///project/main.dx')
  const output = URI.parse('file:///project/result.wasm')
  const api = {choice: undefined, release: fixture.release, bytes: fixture.bytes, failWrite: false,
    offline: false, select: false, save: true}
  const progress = {onCancellationRequested: () => ({dispose() {}})}
  const document = {uri: source, languageId: 'dx', version: 1}
  const storage = URI.parse('file:///storage')
  const vscode = {
    Uri: {joinPath: Utils.joinPath, parse: URI.parse}, CancellationError: class extends Error {},
    ProgressLocation: {Notification: 1}, commands: {registerCommand: (name, fn) => commands.set(name, fn)},
    window: {
      activeTextEditor: {document}, withProgress: (_, task) => task({}, progress),
      showInformationMessage: async (_, options) => options?.modal ? api.choice : undefined,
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
  const context = {globalStorageUri: storage,
    globalState: {get: k => state.get(k), update: (k, value) => state.set(k, value)}}
  const result = await build({entryPoints: ['src/install.ts'], platform: 'browser', target: 'es2022',
    format: 'cjs', bundle: true, write: false, external: ['vscode']})
  const bundle = {}
  const fetch = async url => {
    requests.push(url)
    assert.match(url, /^https:\/\/api\.github\.com\/repos\/dialect-x\/dx\/releases\/(latest|assets\/\d+)$/)
    if (url.endsWith('latest')) return Response.json(api.release)
    if (api.offline) throw new Error('Download blocked')
    return new Response(api.bytes)
  }
  const load = new Function('module', 'require', 'fetch', result.outputFiles[0].text)
  load(bundle, id => { assert.equal(id, 'vscode'); return vscode }, fetch)
  bundle.exports.buildCommands(context, rpc)
  const run = name => commands.get('dx.' + name)()
  const open = text => rpc.sendNotification('textDocument/didOpen',
    {textDocument: {uri: source.toString(), text, languageId: 'dx', version: 1}})
  t.after(() => disk.clear())
  return {api, disk, errors, state, requests, output, vscode, run, open}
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
  const price = 'file:///project/price.dx'
  const main = 'file:///project/main.dx'
  const open = (uri, text) => rpc.sendNotification('textDocument/didOpen',
    {textDocument: {uri, languageId: 'dx', version: 1, text}})
  await open(price, '(export/fn cost [] i32/T 0)')
  await open(main, '(import price)\n(fn f [] i32/T (price/cost))')
  const query = () => rpc.sendRequest('textDocument/definition', {textDocument: {uri: main},
    position: {line: 1, character: 17}})
  assert.equal(await query(), null)
  assert.deepEqual(await rpc.sendRequest('workspace/symbol', {query: 'cost'}), [])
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
