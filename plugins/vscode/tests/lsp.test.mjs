import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {chmod, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'
import {after, test} from 'node:test'
import {pathToFileURL} from 'node:url'
import {
  CancellationTokenSource, createMessageConnection, ProgressType, StreamMessageReader, StreamMessageWriter
} from 'vscode-jsonrpc/node'

// Start the actual distribution unless a caller supplies an already extracted copy.
async function extract() {
  // Node resolves the server's path, so a linked temporary directory would give different URIs.
  const job = await mkdtemp(join(await realpath(tmpdir()), 'dx server-'))
  after(() => rm(job, {recursive: true, force: true}))
  execFileSync('tar', ['-xzf', 'dx-lsp.tar.gz', '-C', job])
  return join(job, 'dx-lsp', 'dist', 'server.js')
}

const binary = process.env.DX_LSP ?? await extract()
const standard = name => pathToFileURL(join(dirname(binary), '..', 'std', name)).href

async function server(t, inputs, capabilities = {}, initializationOptions = {}) {
  // Node and Neovim leave these characters unescaped in file URIs, unlike the server's URI library.
  const root = await mkdtemp(join(tmpdir(), 'dx lsp@(1)-'))
  const uri = file => pathToFileURL(join(root, file)).href
  for (const [name, source] of Object.entries(inputs)) {
    await mkdir(dirname(join(root, name)), {recursive: true})
    await writeFile(join(root, name), source, {flag: 'wx'})
  }
  const proc = spawn(process.execPath, [binary, '--stdio'], {stdio: ['pipe', 'pipe', 'inherit']})
  const exit = once(proc, 'exit')
  const rpc = createMessageConnection(new StreamMessageReader(proc.stdout), new StreamMessageWriter(proc.stdin))
  const request = (method, params, token) => token ? rpc.sendRequest(method, params, token) : rpc.sendRequest(method, params)
  const progress = (token, accept) => rpc.onProgress(new ProgressType(), token, accept)
  const notify = (method, params) => rpc.sendNotification(method, params)
  const events = []
  const messages = []
  // Reject pending requests if the server exits before sending a reply.
  rpc.onClose(() => rpc.dispose())
  rpc.onNotification('textDocument/publishDiagnostics', event => events.push(event))
  rpc.onNotification('window/showMessage', event => messages.push(event))
  rpc.listen()
  t.after(async () => {
    try {
      if (proc.exitCode === null) {
        await request('shutdown', null)
        await notify('exit')
      }
      const [code] = await exit
      assert.equal(code, 0)
    } finally {
      rpc.dispose()
      if (proc.exitCode === null) proc.kill()
      await rm(root, {recursive: true, force: true})
    }
  })
  const response = await request('initialize', {processId: null, capabilities, initializationOptions, rootUri: uri('')})
  assert.equal(response.capabilities.positionEncoding, 'utf-16')
  assert.equal(response.capabilities.textDocumentSync.change, 2)
  assert.equal(response.capabilities.callHierarchyProvider, true)
  assert.equal(response.capabilities.renameProvider.workDoneProgress, true)
  await notify('initialized', {})
  const id = name => ({uri: uri(name)})
  const open = (name, text = inputs[name]) => notify('textDocument/didOpen', {
    textDocument: {...id(name), languageId: 'dx', version: 1, text}
  })
  const change = (name, version, ...contentChanges) => notify('textDocument/didChange', {
    textDocument: {...id(name), version}, contentChanges
  })
  const at = (name, line, character) => ({textDocument: id(name), position: {line, character}})
  const diagnostics = async (name, predicate) => {
    for (let i = 0; i < 160; i++) {
      const index = events.findIndex(e => e.uri === uri(name) && predicate(e))
      if (index !== -1) return events.splice(index, 1)[0]
      await new Promise(resolve => setTimeout(resolve, 25))
    }
    assert.fail('Missing diagnostic event for ' + name + ' in ' + JSON.stringify(events))
  }
  return {at, change, diagnostics, events, id, messages, notify, open, progress, request, uri,
    onRequest: rpc.onRequest.bind(rpc), capabilities: response.capabilities}
}

test('stdio prepares a caller from unsaved modules without running it in the language server', async t => {
  const file = 'shop/src/menu/offer.dx'
  const dep = 'tax/src/rate.dx'
  const {open, change, request, uri} = await server(t, {
    'shop/lib.dx': '(library "store" (source "src") (depend prices (path "../tax")))',
    [file]: '(import prices/rate)\n; Returns the current price.\n(export/fn today [] i32/T (rate/price))\n' +
      '(fn private [] i32/T 0)\n(export/fn wait [] i32/T (do (while true ()) 0))',
    'tax/lib.dx': '(library "tax" (source "src") (expose rate))',
    [dep]: '(export/fn price [] i32/T 1)'
  })
  const ask = (expression, version = 1) => request('dx/prepareExpression', {uri: uri(file), version, expression})
  await open(file)
  await open(dep, '(export/fn price [] i32/T 40)')
  const value = async () => {
    const reply = await ask('(+ (offer/today) 2)')
    assert.equal(reply.type, 'i32/T')
    const module = new WebAssembly.Module(Buffer.from(reply.wasm, 'base64'))
    assert.deepEqual(WebAssembly.Module.imports(module), [])
    return new WebAssembly.Instance(module).exports.value()
  }
  assert.equal(await value(), 42)
  await change(dep, 2, {text: '(export/fn price [] i32/T 41)'})
  assert.equal(await value(), 43)
  assert.deepEqual(await ask(':type (offer/today)'), {type: 'i32/T'})
  assert.match((await ask(':help')).help, /offer\/today  Returns the current price/)
  assert.match((await ask(':help offer/today')).help, /shop\/src\/menu\/offer.dx:3:12/)
  assert.match((await ask('(offer/wait)')).wasm, /^AGFzbQ/)
  await assert.rejects(ask('(offer/private)'), /private/)
  await assert.rejects(ask('1', 0), {code: -32801})
  await assert.rejects(ask('a'.repeat(8193)), {code: -32602})
  await change(dep, 3, {text: '(export/fn price [] i32/T missing)'})
  await assert.rejects(ask('(offer/today)'), /missing/)
  await change(dep, 4, {text: '(export/fn price [] i32/T 39)'})
  assert.equal(await value(), 41)
})

test('stdio lists named test ranges in the current buffer without compiling or running it', async t => {
  const path = 'example.test.dx'
  const text = '; @module\r\n; @example\r\n; ~~~dx\r\n; (test "marked" false)\r\n; ~~~\r\n\r\n' +
    '(import missing)\r\n(test "unicode🙂" (trap))\n(test "next" true)'
  const {open, change, request, uri} = await server(t, {[path]: text})
  const list = version => request('dx/testList', {uri: uri(path), version})
  await open(path)
  const listed = await list(1)
  assert.deepEqual(listed.map(({name, start, end}) => [name, text.slice(start, end)]),
    [['dx.test:marked', 'false'], ['dx.test:unicode🙂', '(trap)'], ['dx.test:next', 'true']])
  await change(path, 2, {text: '(test "unfinished"'})
  await assert.rejects(list(1), {code: -32801})
  assert.deepEqual(await list(2), [])
  await assert.rejects(request('dx/testModule', {uri: uri(path), documentVersion: 2}), {code: -32601})
})

test('stdio opts into ordinary modules, marked examples and unsaved tests without following unrelated imports', async t => {
  const source = {
    'cost.dx': '(export/fn value [] i32/T 7)',
    'always.test.dx': '(import cost) (test "suite" (= (cost/value) 7))',
    'closed.dx': '(import cost) (test "inline" (= (cost/value) 7))',
    'docs.dx': '; @module\r\n; @example\r\n; ~~~dx\r\n; (import cost)\r\n; (test "example 🦊" (= (cost/value) 7))\r\n; ~~~',
    'ignore.dx': '(import missing)\n; (test "comment" true)\n(fn title [] text/T "(test")',
    'edited.dx': '(import cost)',
    '_build/generated.dx': '(import cost) (test "hidden" false)'
  }
  const {open, change, request, uri} = await server(t, source)
  await open('cost.dx')
  await open('edited.dx', '(import cost) (test "draft" (= 7 (cost/value)))')
  const preview = inline => request('dx/affectedTests', {uri: uri('cost.dx'), version: 1, inline})
  const normal = ['always.test.dx'].map(uri)
  assert.deepEqual((await preview(false)).suites.map(s => s.uri), normal)
  const {suites} = await preview(true)
  assert.deepEqual(suites.map(s => s.uri), ['always.test.dx', 'closed.dx', 'docs.dx', 'edited.dx'].map(uri))
  assert.deepEqual(suites.map(s => s.tests[0].name), ['dx.test:suite', 'dx.test:inline', 'dx.test:example 🦊', 'dx.test:draft'])
  const [sample] = suites[2].tests
  assert.equal(source['docs.dx'].slice(sample.start, sample.end), '(= (cost/value) 7)')
  assert.equal(sample.range.start.line, 4)
  await change('edited.dx', 2, {text: '(import missing) (test "broken" true)'})
  await assert.rejects(preview(true), /missing/)
  assert.deepEqual((await preview(false)).suites.map(s => s.uri), normal)
})

test('stdio selects closed tests by resolved input and returns directory order and UTF-16 ranges', async t => {
  const source = {
    'lib.dx': '(library "shop")',
    'price.dx': '(export/fn value [] i32/T 1)',
    'a.test.dx': '(import price) (test "top" (= (price/value) 2))',
    'a/sub.test.dx': '(import price)\r\n(test "nested🙂" (= (price/value) 2))',
    'é.test.dx': '; @module\r\n; @example\r\n; ~~~dx\r\n; (import price)\r\n; (test "last" (= (price/value) 2))\r\n; ~~~',
    'other.test.dx': '(test "other" false)'
  }
  const {open, change, request, uri} = await server(t, source)
  await open('price.dx', '(export/fn value [] i32/T 2)')
  const preview = version => request('dx/affectedTests', {uri: uri('price.dx'), version})
  const {selection, suites} = await preview(1)
  assert.deepEqual(suites.map(s => s.uri), ['a/sub.test.dx', 'a.test.dx', 'é.test.dx'].map(uri))
  const [example] = suites[2].tests
  assert.equal(source['é.test.dx'].slice(example.start, example.end), '(= (price/value) 2)')
  assert.deepEqual(example.range.start, {line: 4, character: '; (test "last" '.length})
  const [nested] = suites[0].tests
  assert.equal(nested.name, 'dx.test:nested🙂')
  assert.deepEqual(nested.range.start, {line: 1, character: '(test "nested🙂" '.length})
  assert.equal(source['a/sub.test.dx'].slice(nested.start, nested.end), '(= (price/value) 2)')
  await assert.rejects(request('dx/testModule', {uri: suites[0].uri, selection}), {code: -32601})
  await open('a.test.dx', '(test "different" true)')
  await change('price.dx', 2, {text: source['price.dx']})
  await assert.rejects(preview(1), {code: -32801})
  assert.deepEqual((await preview(2)).suites.map(s => s.uri), ['a/sub.test.dx', 'é.test.dx'].map(uri))
})

test('stdio references and both call directions follow the declaration through aliases', {timeout: 15000}, async t => {
  const source = {
    'lib.dx': '(library "shop" (source "src"))',
    'src/price.dx': '; Counts cents.\r\n(export/fn cost [] i32/T 42)\r\n(fn hidden [] i32/T 0)',
    'src/tax.dx': '(export/fn cost [] i32/T 1)',
    'src/main.dx': '(import price :as p)\n(fn amount [] i32/T (+ (p/cost) (p/cost)))',
    'src/order.dx': '(import price)\n(fn show [] i32/T (let g price/cost (g)))',
    'src/other.dx': '(import tax)\n(fn other [] i32/T (tax/cost))',
    'src/unrelated.dx': '; p/cost\n(fn cost [] i32/T 77)\n(fn local [] i32/T (cost))',
    'src/broken.dx': '(import price) (price/cost'
  }
  const {open, request, at, uri} = await server(t, source)
  const main = 'src/main.dx'
  await open(main)
  const cursor = at(main, 1, 26)
  const definition = await request('textDocument/definition', cursor)
  assert.equal(definition.uri, uri('src/price.dx'))
  assert.deepEqual(definition.range.start, {line: 1, character: 11})
  assert.match((await request('textDocument/hover', cursor)).contents.value, /Counts cents/)
  const search = includeDeclaration => request('textDocument/references', {...cursor, context: {includeDeclaration}})
  const refs = await search(false)
  assert.deepEqual(refs.map(ref => ref.uri).sort(), [uri(main), uri(main), uri('src/order.dx')].sort())
  assert.equal((await search(true)).length, 4)
  const [callee] = await request('textDocument/prepareCallHierarchy', cursor)
  const callers = await request('callHierarchy/incomingCalls', {item: callee})
  assert.deepEqual(callers.map(call => [call.from.name, call.fromRanges.length]).sort(), [['amount', 2], ['show', 1]])
  const alias = callers.find(call => call.from.name === 'show')
  assert.equal(alias.fromRanges[0].start.character, source['src/order.dx'].split('\n')[1].lastIndexOf('g'))
  const [caller] = await request('textDocument/prepareCallHierarchy', at(main, 1, 5))
  const outgoing = await request('callHierarchy/outgoingCalls', {item: caller})
  assert.deepEqual(outgoing.map(call => [call.to.name, call.fromRanges.length]), [['cost', 2]])
})

test('a standalone export navigates to its declaration and keeps its own reference range', async t => {
  const price = 'price.dx'
  const {open, request, at, uri, change} = await server(t, {
    [price]: '; Price in cents.\r\n(fn cost [] i32/T 1)\r\n(export cost)\r\n(export "cost" cost)\r\n(module/exports explicit)',
    'order.dx': '(import price :as p)\n(fn total [] i32/T (p/cost))'
  })
  await open(price)
  const cursor = at(price, 2, 10)
  const target = await request('textDocument/definition', cursor)
  assert.ok(target, 'the name in (export cost) must resolve')
  assert.equal(target.uri, uri(price))
  assert.deepEqual(target.range, {start: {line: 1, character: 4}, end: {line: 1, character: 8}})
  assert.match((await request('textDocument/hover', cursor)).contents.value, /Price in cents/)
  const refs = await request('textDocument/references', {...cursor, context: {includeDeclaration: false}})
  const spans = refs.map(({uri, range: {start, end}}) => [uri, start.line, start.character, end.character])
  assert.deepEqual(spans.sort(), [
    [uri(price), 2, 8, 12], [uri(price), 3, 15, 19], [uri('order.dx'), 1, 20, 26]
  ].sort())
  assert.equal(await request('textDocument/definition', at(price, 3, 10)), null)
  await change(price, 2, {text: '(export cost)\n(fn cost [] i32/T 2)'})
  assert.deepEqual((await request('textDocument/definition', at(price, 0, 9))).range.start, {line: 1, character: 4})
})

test('stdio follows editable package nicknames and paths and finds direct consumers by folder', async t => {
  const owner = 'price books/lib.dx'
  const client = 'clients/shop/lib.dx'
  const other = 'other/lib.dx'
  const user = 'web/lib.dx'
  const via = 'clients/ship/lib.dx'
  const library = '(library "rates")'
  const inputs = {
    [owner]: '; rates 🌐\r\n' + library,
    [other]: library,
    [client]: '(library "shop🌐" (depend fees (path "../../price books/./")))',
    [user]: '(library "web" (depend table (path "../price books")))',
    [via]: '(library "ship" (depend fees (path "../shop")))',
    'broken/lib.dx': '(library',
    'broken/fixture/lib.dx': '(library "hidden" (depend fees (path "../../price books")))',
    'web/nested/lib.dx': '(library "fixture" (depend table (path "../../price books")))',
    'different/lib.dx': '(library "different" (depend fees (path "../other")))',
    'pinned/lib.dx': '(library "pinned" (depend gitFees (git "../price books" "' + 'f'.repeat(40) + '")))',
  }
  const {request, open, change, uri, at} = await server(t, inputs)
  const hit = (path, line, text, part) => {
    const character = text.indexOf(part)
    assert.ok(character >= 0)
    return {uri: uri(path), range: {start: {line, character}, end: {line, character: character + part.length}}}
  }
  const name = hit(owner, 1, library, '"rates"')
  const alias = hit(client, 0, inputs[client], 'fees')
  const use = hit(user, 0, inputs[user], 'table')
  const definition = pos => request('textDocument/definition', pos)
  const refs = (pos, includeDeclaration) => request('textDocument/references', {...pos, context: {includeDeclaration}})
  await open(client)
  const nickname = at(client, 0, inputs[client].indexOf('fees') + 1)
  const literal = at(client, 0, inputs[client].indexOf('books') + 2)
  assert.deepEqual(await definition(nickname), name)
  assert.deepEqual(await definition(literal), name)
  assert.deepEqual(await refs(nickname, false), [alias, use])
  await open(owner)
  const provider = at(owner, 1, library.indexOf('rates'))
  assert.deepEqual(await refs(provider, true), [name, alias, use])
  const moved = inputs[client].replace('price books/./', 'other')
  await change(client, 2, {text: moved})
  assert.deepEqual(await refs(provider, false), [use])
  assert.deepEqual(await definition(nickname), hit(other, 0, library, '"rates"'))
  await open(other, '(library "new rates")')
  assert.deepEqual(await definition(nickname), hit(other, 0, '(library "new rates")', '"new rates"'))
  await change(client, 3, {text: moved.replace('../../other', '../../../outside')})
  assert.equal(await definition(nickname), null)
  assert.deepEqual(await refs(nickname, true), [])
  await open('pinned/lib.dx')
  assert.equal(await definition(at('pinned/lib.dx', 0, inputs['pinned/lib.dx'].indexOf('gitFees'))), null)
})

test('stdio lists packages by reachable manifests and uses unsaved library headers', async t => {
  const inputs = {
    'lib.dx': '(fn ordinary [] unit/T ())',
    'stable/ui/lib.dx': '; @module\n; @subject web\n\n(library "paint" (source "src") (expose color))',
    'stable/ui/data/lib.dx': '(library',
    'stable/ui/src/color.dx': 'unrelated bad source (',
    'other colors/lib.dx': '(library "paint" (expose other))',
    'target/lib.dx': '(library "app" (target demo (command "main.dx")))',
    '.hidden/lib.dx': '(',
    'node_modules/lib.dx': '(',
    '_build/lib.dx': '('
  }
  const {request, open, change, notify, uri, id, capabilities} = await server(t, inputs)
  assert.ok(capabilities.executeCommandProvider.commands.includes('dx.listPackages'))
  const list = () => request('workspace/executeCommand', {command: 'dx.listPackages'})
  const saved = await list()
  assert.deepEqual(saved, [
    {name: 'paint', directory: 'other colors', source: '.', expose: ['other'], targets: [], uri: uri('other colors/lib.dx')},
    {name: 'paint', directory: 'stable/ui', source: 'src', expose: ['color'], targets: [], subjects: ['web'],
      uri: uri('stable/ui/lib.dx')},
    {name: 'app', directory: 'target', source: '.', expose: [], targets: ['demo'], uri: uri('target/lib.dx')}
  ])
  await open('lib.dx', '(library "outer")')
  assert.deepEqual(await list(), [{name: 'outer', directory: '.', source: '.', expose: [], targets: [], uri: uri('lib.dx')}])
  await change('lib.dx', 2, {text: '(library'})
  await assert.rejects(list(), /lib\.dx/)
  await notify('textDocument/didClose', {textDocument: id('lib.dx')})
  assert.deepEqual(await list(), saved)
  await open('new/lib.dx', '(library "added")')
  assert.deepEqual((await list()).map(p => p.name), ['added', 'paint', 'paint', 'app'])
})

test('workspace symbols use declaration ranges and follow unsaved edits and closes', {timeout: 15000}, async t => {
  const a = 'a.dx'
  const b = 'nested/b.dx'
  const {open, change, notify, request, id, uri} = await server(t, {
    [a]: '(import nested/b)\n(fn price-total [] i32/T (b/price))',
    [b]: '; Count cents.\r\n(export/fn price [] i32/T 3)\n(fn broken',
    '_build/extra.dx': '(fn price-copy [] i32/T 0)'
  })
  const search = query => request('workspace/symbol', {query})
  const symbols = await search('PRICE')
  assert.deepEqual(symbols.map(s => s.name).sort(), ['price', 'price-total'])
  assert.deepEqual(symbols.find(s => s.name === 'price').location, {
    uri: uri(b), range: {start: {line: 1, character: 11}, end: {line: 1, character: 16}}
  })
  await open(b)
  await change(b, 2, {text: '(fn revised [] i32/T 7)'})
  assert.deepEqual((await search('')).map(s => s.name).sort(), ['price-total', 'revised'])
  await notify('textDocument/didClose', {textDocument: id(b)})
  assert.deepEqual((await search('price')).map(s => s.name).sort(), ['price', 'price-total'])
})

test('two local libraries with the same exported name keep separate reference ranges', {timeout: 15000}, async t => {
  const main = 'receipt.dx'
  const line = '(fn sum [] i32/T (+ (p/cost) (t/cost)))'
  const {open, request, at, uri} = await server(t, {
    'lib.dx': '(library "shop" (depend fees (path "fees")) (depend parts (path "parts")))',
    'fees/lib.dx': '(library "tax" (expose price))',
    'fees/price.dx': '(export/fn cost [] i32/T 2)',
    'parts/lib.dx': '(library "stock" (expose price))',
    'parts/price.dx': '(export/fn cost [] i32/T 42)',
    [main]: '(import parts/price :as p)\n(import fees/price :as t)\n' + line
  })
  await open(main)
  for (const [name, owner] of [['p/cost', 'parts'], ['t/cost', 'fees'], ['p/cost', 'parts']]) {
    const start = line.indexOf(name)
    const cursor = at(main, 2, start + 3)
    const definition = await request('textDocument/definition', cursor)
    assert.equal(definition?.uri, uri(owner + '/price.dx'))
    const hits = await request('textDocument/references', {...cursor, context: {includeDeclaration: false}})
    assert.deepEqual(hits, [{uri: uri(main), range: {
      start: {line: 2, character: start}, end: {line: 2, character: start + name.length}
    }}])
    const [item] = await request('textDocument/prepareCallHierarchy', cursor)
    const calls = await request('callHierarchy/incomingCalls', {item})
    assert.deepEqual(calls.map(call => [call.from.name, call.fromRanges]), [['sum', [hits[0].range]]])
  }
})

test('references include the defining module without searching other generated files', {timeout: 15000}, async t => {
  const main = 'receipt.dx'
  const owner = '_build/fees/price.dx'
  const {open, request, at, uri} = await server(t, {
    'lib.dx': '(library "shop" (depend fees (path "_build/fees")))',
    '_build/fees/lib.dx': '(library "tax" (expose price))',
    [owner]: '(export/fn cost [] i32/T 2)\n(fn internal [] i32/T (cost))',
    '_build/extra.dx': '(import fees/price)\n(fn extra [] i32/T (price/cost))',
    [main]: '(import fees/price)\n(fn sum [] i32/T (price/cost))'
  })
  await open(main)
  const refs = cursor => request('textDocument/references', {...cursor, context: {includeDeclaration: false}})
  const caller = at(main, 1, 21)
  const before = await refs(caller)
  assert.deepEqual(before.map(hit => hit.uri).sort(), [uri(main), uri(owner)].sort())
  await open(owner)
  const after = await refs(at(owner, 0, 13))
  assert.deepEqual(new Set(before), new Set(after))
})

test('a bundled iterator keeps its identity through the array import cycle', {timeout: 15000}, async t => {
  const file = 'offer.dx'
  const local = 'std/iter.dx'
  const {open, request, at, notify, uri} = await server(t, {
    [file]: '(import std/iter)\n(fn quantities [] (iter/T i32/T) (iter/range 1 4))',
    [local]: '(fn range [] i32/T 42)\n(fn value [] i32/T (range))'
  })
  await open(file)
  await open(local)
  const cursor = at(file, 1, 39)
  const target = await request('textDocument/definition', cursor)
  assert.equal(target.uri, standard('iter.dx'))
  const textDocument = {uri: target.uri}
  const text = await readFile(new URL(target.uri), 'utf8')
  assert.match(text.split('\n')[target.range.start.line], /^\(export\/fn range /)
  await notify('textDocument/didOpen', {textDocument: {...textDocument, version: 1, languageId: 'dx', text}})
  const definition = {textDocument, position: target.range.start}
  const references = point => request('textDocument/references', {...point, context: {includeDeclaration: true}})
  const refs = await references(definition)
  assert.deepEqual(new Set(refs), new Set(await references(cursor)))
  assert.ok(refs.some(hit => hit.uri === uri(file) && hit.range.start.line === 1))
  assert.ok(!refs.some(hit => hit.uri === uri(local)))
  const localRefs = await references(at(local, 0, 5))
  assert.deepEqual(localRefs.map(hit => hit.uri), [uri(local), uri(local)])
  const [range] = await request('textDocument/prepareCallHierarchy', definition)
  assert.ok((await request('callHierarchy/incomingCalls', {item: range})).some(call => call.from.name === 'quantities'))
})

test('standard references agree at the imported call and the installed definition', {timeout: 15000}, async t => {
  const file = 'first.dx'
  const {open, request, at, notify} = await server(t, {
    [file]: '(import std/text)\n(fn first [(s text/T)] text/T (text/slice-code-units s 0 1))'
  })
  await open(file)
  const cursor = at(file, 1, 38)
  const target = await request('textDocument/definition', cursor)
  assert.equal(target.uri, standard('text.dx'))
  const refs = point => request('textDocument/references', {...point, context: {includeDeclaration: false}})
  const before = await refs(cursor)
  assert.ok(before.some(hit => hit.uri === target.uri))
  const text = await readFile(new URL(target.uri), 'utf8')
  if (process.platform !== 'win32') assert.equal((await stat(new URL(target.uri))).mode & 0o222, 0)
  assert.equal(text, await request('dx/standard', {path: 'std/text.dx'}))
  const textDocument = {uri: target.uri}
  await notify('textDocument/didOpen', {textDocument: {...textDocument, version: 1, languageId: 'dx', text}})
  const after = await refs({textDocument, position: target.range.start})
  assert.deepEqual(new Set(before), new Set(after))
})

test('a watcher cannot change the URI of an unsaved definition', async t => {
  const folder = 'data@staff (current)/'
  const price = folder + 'price.dx'
  const main = folder + 'main.dx'
  const source = '(export/fn price [] i32/T 3)'
  const use = '(fn total [] i32/T (price/price))'
  const {open, at, request, uri, notify} = await server(t, {
    [main]: '(import price)\n' + use, [price]: source
  })
  await open(price, '; unsaved\n' + source)
  await open(main)
  const escaped = uri(price).replaceAll('@', '%40').replaceAll('(', '%28').replaceAll(')', '%29')
  assert.notEqual(escaped, uri(price))
  await notify('workspace/didChangeWatchedFiles', {changes: [{uri: escaped, type: 2}]})
  const definition = () => request('textDocument/definition', at(main, 1, use.lastIndexOf('price')))
  const first = await definition()
  assert.equal(first.range.start.line, 1)
  assert.equal(first.uri, uri(price))

  await notify('textDocument/didClose', {textDocument: {uri: uri(price)}})
  await notify('textDocument/didOpen', {textDocument: {
    uri: escaped, languageId: 'dx', version: 1, text: source
  }})
  const reopened = await definition()
  assert.equal(reopened.range.start.line, 0)
  assert.equal(reopened.uri, escaped)
})

test('overlays, closes and watched file changes recheck dependent buffers', {timeout: 15000}, async t => {
  const main = 'main.dx'
  const price = 'price.dx'
  const project = await server(t, {
    [main]: '(import price)\n(fn total [] i32/T (price/cost))',
    [price]: '(export/fn cost [] i32/T 1)'
  })
  const {open, change, notify, diagnostics, id, uri} = project
  await open(main)
  const clean = event => event.diagnostics.length === 0
  const broken = event => event.diagnostics.some(d => d.message.includes('bool/T'))
  await diagnostics(main, clean)
  await open(price, '(export/fn cost [] bool/T false)')
  await diagnostics(main, broken)
  await change(price, 4, {text: '(export/fn cost [] i32/T 5)'})
  await change(price, 3, {text: '(export/fn cost [] bool/T true)'})
  await diagnostics(main, clean)
  await change(price, 5, {text: '(export/fn cost [] bool/T true)'})
  await diagnostics(main, broken)
  await notify('textDocument/didClose', {textDocument: id(price)})
  await diagnostics(main, clean)
  await writeFile(new URL(uri(price)), '(export/fn cost [] bool/T false)')
  await notify('workspace/didChangeWatchedFiles', {changes: [{uri: uri(price), type: 2}]})
  await diagnostics(main, broken)
})

test('unread names are opt-in and update with the document and configuration', async t => {
  const file = 'main.dx'
  const source = '; 📦\r\n(fn f [(x i32/T)] i32/T (let x 1 x))'
  const {open, change, diagnostics, notify} = await server(t, {[file]: source})
  await open(file)
  const next = async version => (await diagnostics(file, e => e.version === version)).diagnostics
  const configure = unusedLocals => notify('workspace/didChangeConfiguration',
    {settings: {dx: {lint: {unusedLocals}}}})
  assert.deepEqual(await next(1), [])
  await configure(true)
  const warning = (await next(1))[0]
  assert.equal(warning.source, 'dX')
  assert.equal(warning.code, 'unused-local')
  assert.equal(warning.severity, 2)
  assert.deepEqual(warning.tags, [1])
  assert.deepEqual(warning.range, {start: {line: 1, character: 8}, end: {line: 1, character: 9}})
  assert.equal(warning.message, "No read of 'x' in this snapshot.")
  await change(file, 2, {text: source.replace('1 x', 'x x')})
  assert.deepEqual(await next(2), [])
  await change(file, 3, {text: source.replace('1 x', '1 missing')})
  const error = await next(3)
  assert.equal(error.length, 1)
  assert.equal(error[0].severity, 1)
  assert.match(error[0].message, /missing/)
  await change(file, 4, {text: source})
  assert.deepEqual(await next(4), [warning])
  await configure(false)
  assert.deepEqual(await next(4), [])
})

test('an unread let quick fix changes just its name in a checked, versioned document', async t => {
  const file = 'main.dx'
  const source = '; 📦\r\n(import std/cli)\r\n(fn main [] unit/T (let (spare unit/T) (cli/println "kept") ()))'
  const caps = {workspace: {workspaceEdit: {documentChanges: true}}}
  const {open, request, id, change, notify, diagnostics} = await server(t, {[file]: source}, caps, {lint: {unusedLocals: true}})
  const actions = (warning, range = warning.range, only = ['quickfix']) => request('textDocument/codeAction',
    {textDocument: id(file), range, context: {diagnostics: [warning], only}})
  const next = async version => (await diagnostics(file, e => e.version === version)).diagnostics
  await open(file)
  const [before] = await next(1)
  assert.equal(before.code, 'unused-local')
  const changed = source.replace('spare', 'extra')
  await change(file, 2, {text: changed})
  const [current] = await next(2)
  assert.deepEqual(before.range, current.range)
  assert.deepEqual(await actions(before), [])
  assert.deepEqual(await actions(current, current.range, ['refactor']), [])
  assert.deepEqual(await actions(current, {start: {line: 0, character: 0}, end: {line: 1, character: 0}}), [])
  const {range} = current
  const [action] = await actions({...current, data: {newText: 'anything'}}, {start: range.start, end: range.start})
  assert.deepEqual(action, {title: "Replace unread 'extra' with '_'", kind: 'quickfix', diagnostics: [current],
    edit: {documentChanges: [{textDocument: {...id(file), version: 2}, edits: [{range, newText: '_'}]}]}})
  const [edit] = action.edit.documentChanges[0].edits
  const lines = changed.split('\r\n')
  const body = lines[2]
  assert.equal(range.start.line, 2)
  lines[2] = body.slice(0, range.start.character) + edit.newText + body.slice(range.end.character)
  const fixed = lines.join('\r\n')
  assert.equal(fixed, source.replace('spare', '_'))
  await change(file, 3, {text: fixed})
  assert.deepEqual(await next(3), [])
  assert.deepEqual(await actions(current), [])
  await change(file, 4, {text: changed.replace('(cli/println', '(cli/missing')})
  assert.equal((await next(4))[0].severity, 1)
  assert.deepEqual(await actions(current), [])
  await change(file, 5, {text: changed})
  assert.deepEqual(await next(5), [current])
  await notify('workspace/didChangeConfiguration', {settings: {dx: {lint: {unusedLocals: false}}}})
  assert.deepEqual(await actions(current), [])
})

test('a requested source fix checks all direct discards together in the current buffer', async t => {
  const file = 'main.dx'
  const source = [
    '; 📦',
    '(import price)',
    '(enum Shape (let i32/T i32/T i32/T))',
    '(fn f [(p i32/T) (s Shape) (x i32/T)] i32/T',
    '  (let/* [(hold (lambda [] i32/T x)) ((x i32/T) (price/cost)) (τ 1)]',
    '    (match s ((let left right last) (hold)))))'
  ].join('\r\n')
  const cost = '(export/fn cost [] i32/T 2)'
  const caps = {workspace: {workspaceEdit: {documentChanges: true}}}
  const {open, id, request, notify, diagnostics, capabilities, change} = await server(t,
    {[file]: source, 'price.dx': cost}, caps)
  const kind = 'source.fixAll.dx'
  const position = {line: 0, character: 0}
  const actions = (only, diagnostics = []) => request('textDocument/codeAction',
    {textDocument: id(file), range: {start: position, end: position}, context: {only, diagnostics}})
  const configure = unusedLocals => notify('workspace/didChangeConfiguration', {settings: {dx: {lint: {unusedLocals}}}})
  await open(file)
  assert.deepEqual(await actions([kind]), [])
  await configure(true)
  const all = (await diagnostics(file, e => e.version === 1 && e.diagnostics.length === 6)).diagnostics
  const fixes = all.filter(d => d.range.start.line === 4)
  assert.deepEqual(fixes.map(d => source.split('\r\n')[4].slice(d.range.start.character, d.range.end.character)), ['x', 'τ'])
  const edits = fixes.map(({range}) => ({range, newText: '_'}))
  const expected = {title: "Replace all unread local bindings with '_'", kind,
    edit: {documentChanges: [{textDocument: {...id(file), version: 1}, edits}]}}
  assert.deepEqual(await actions([kind]), [expected])
  assert.ok(capabilities.codeActionProvider.codeActionKinds.includes(kind))
  assert.deepEqual(await actions(['source']), [expected])
  assert.deepEqual(await actions(['source.fixAll'], [all[0]]), [expected])
  for (const only of [undefined, [], ['quickfix'], ['source.organizeImports'], [kind + '.other']]) {
    assert.deepEqual(await actions(only), [])
  }
  await open('price.dx', '(export/fn cost [] bool/T true)')
  assert.deepEqual(await actions([kind]), [])
  await change('price.dx', 2, {text: cost})
  await change(file, 2, {text: source.replace('(τ 1)', '(_ 1)')})
  const [one] = await actions([kind], fixes)
  assert.deepEqual(one.edit.documentChanges, [{textDocument: {...id(file), version: 2}, edits: edits.slice(0, 1)}])
  await change(file, 3, {text: source.replace('((x i32/T)', '((_ i32/T)').replace('(τ 1)', '(_ 1)')})
  assert.deepEqual(await actions([kind], fixes), [])
  const shadow = '(fn price [] i32/T (let cost 1 (do cost (let cost 2 (if (return 3) cost 4)))))'
  await change(file, 4, {text: shadow})
  assert.deepEqual(await actions([kind], fixes), [])
  await change(file, 5, {text: shadow.replace('cost 4', '3 4')})
  const [inner] = await actions([kind])
  const start = shadow.indexOf('cost 2')
  const range = {start: {line: 0, character: start}, end: {line: 0, character: start + 4}}
  assert.deepEqual(inner.edit.documentChanges, [
    {textDocument: {...id(file), version: 5}, edits: [{range, newText: '_'}]}
  ])
})

test('unread parameters and patterns never offer a discard even for a case called let', async t => {
  const file = 'sample.dx'
  const source = '(enum Shape (let i32/T i32/T i32/T))\n' +
    '(fn f [(p i32/T) (s Shape)] i32/T (match s ((let left right last) 0)))'
  const {open, id, request, diagnostics} = await server(t, {[file]: source},
    {workspace: {workspaceEdit: {documentChanges: true}}}, {lint: {unusedLocals: true}})
  await open(file)
  const warnings = (await diagnostics(file, e => e.version === 1)).diagnostics
  assert.equal(warnings.length, 4)
  for (const warning of warnings) {
    assert.equal(warning.code, 'unused-local')
    assert.deepEqual(await request('textDocument/codeAction', {
      textDocument: id(file), range: warning.range, context: {diagnostics: [warning]}
    }), [])
  }
})

test('a client without versioned edits only gets the warning', async t => {
  const file = 'sample.dx'
  const {open, id, request, diagnostics} = await server(t, {[file]: '(fn f [] i32/T (let spare 1 2))'},
    {}, {lint: {unusedLocals: true}})
  await open(file)
  const [warning] = (await diagnostics(file, e => e.version === 1)).diagnostics
  assert.equal(warning.code, 'unused-local')
  assert.deepEqual(await request('textDocument/codeAction', {
    textDocument: id(file), range: warning.range, context: {diagnostics: [warning]}
  }), [])
  assert.deepEqual(await request('textDocument/codeAction', {
    textDocument: id(file), range: warning.range, context: {only: ['source.fixAll'], diagnostics: []}
  }), [])
})

const timer = [
  '; @returns-unit ms', '; @encode value url', '(export/fn stamp [(value i32/T)] i32/T value)',
  '; @param-unit delay s', '; @encode delay url',
  '(export/fn wait [(id i32/T) (delay i32/T)] i32/T (+ id delay))'
].join('\r\n')
const timed = [
  '(import timer)', '(fn run [] i32/T', '  (let/* [(spare "🐾") (n (timer/stamp 4))]', '    (timer/wait :delay n :id 0)))'
].join('\r\n')
const point = (line, start, end) => ({start: {line, character: start}, end: {line, character: end}})

test('a checked parameter links its tag, alias reads and receiving slot in a dirty buffer', async t => {
  const file = 'main.dx'
  const lines = [
    '(import timer)',
    '; @param-unit elapsed ms',
    '(fn run [(elapsed i32/T)] i32/T',
    '  (let/* [(label "🐾") (saved elapsed)]',
    '    (timer/wait :id 0 :delay saved)))'
  ]
  const draft = lines.join('\r\n')
  const {open, change, diagnostics, uri} = await server(t, {[file]: '(fn stored [] i32/T 0)', 'timer.dx': timer},
    {textDocument: {publishDiagnostics: {relatedInformation: true}}}, {lint: {flow: true}})
  const next = async version => (await diagnostics(file, e => e.version === version)).diagnostics
  await open(file, draft)
  const warnings = await next(1)
  assert.deepEqual(warnings.map(item => item.code), ['unit-mismatch'])
  const [warning] = warnings
  assert.equal(warning.message, 'Parameter elapsed in ms reaches parameter 2 expecting s.')
  assert.deepEqual(warning.range, point(2, 9, 24))
  assert.deepEqual(warning.relatedInformation.map(item => item.location), [
    {uri: uri(file), range: point(1, 2, 24)},
    {uri: uri(file), range: point(3, 30, 37)},
    {uri: uri(file), range: point(4, 29, 34)},
    {uri: uri(file), range: point(4, 4, 35)},
    {uri: uri('timer.dx'), range: point(3, 2, 21)}
  ])
  await change(file, 2, {text: draft.replace('elapsed ms', 'elapsed s')})
  assert.deepEqual(await next(2), [])
  await change(file, 3, {text: draft.replace('elapsed ms', 'previous ms')})
  const [invalid] = await next(3)
  assert.equal(invalid.code, 'flow-annotation')
  assert.match(invalid.message, /unknown parameter previous/)
  assert.deepEqual(invalid.range, point(1, 2, 25))
  await change(file, 4, {text: draft})
  assert.deepEqual(await next(4), warnings)
})

test('flow links follow an unsaved named argument and survive independent unread-name fixes', async t => {
  const file = 'main.dx'
  const caps = {workspace: {workspaceEdit: {documentChanges: true}}, textDocument: {publishDiagnostics: {relatedInformation: true}}}
  const {open, change, id, request, notify, diagnostics, uri} = await server(t, {
    [file]: '(fn saved [] i32/T 0)', 'timer.dx': timer
  }, caps)
  const next = async version => (await diagnostics(file, e => e.version === version)).diagnostics
  const configure = lint => notify('workspace/didChangeConfiguration', {settings: {dx: {lint}}})
  await open(file, timed)
  assert.deepEqual(await next(1), [])
  await configure({flow: true})
  const warnings = await next(1)
  assert.deepEqual(warnings.map(d => d.code), ['unit-mismatch', 'double-encoding'])
  for (const d of warnings) {
    assert.equal(d.severity, 2)
    assert.equal(d.source, 'dX')
    assert.deepEqual(d.range, point(2, 26, 41))
    assert.deepEqual(d.relatedInformation.map(step => step.location), [
      {uri: uri('timer.dx'), range: d.code === 'unit-mismatch' ? point(0, 2, 18) : point(1, 2, 19)},
      {uri: uri(file), range: point(3, 23, 24)}, {uri: uri(file), range: point(3, 4, 31)},
      {uri: uri('timer.dx'), range: d.code === 'unit-mismatch' ? point(3, 2, 21) : point(4, 2, 19)}
    ])
  }
  assert.match(warnings[0].message, /ms.*parameter 2.* s\./)
  assert.match(warnings[1].message, /encoded with url/)
  const actions = (range, items) => request('textDocument/codeAction', {
    textDocument: id(file), range, context: {diagnostics: items, only: ['quickfix']}
  })
  assert.deepEqual(await actions(warnings[0].range, warnings), [])
  await configure({unusedLocals: true})
  const [unused, ...same] = await next(1)
  assert.deepEqual(same, warnings)
  assert.equal(unused.code, 'unused-local')
  const [action] = await actions(unused.range, [unused])
  assert.deepEqual(action.edit.documentChanges, [
    {textDocument: {...id(file), version: 1}, edits: [{range: point(2, 11, 16), newText: '_'}]}
  ])
  await change(file, 2, {range: unused.range, text: '_'})
  const shifted = await next(2)
  assert.deepEqual(shifted.map(d => d.range), [point(2, 22, 37), point(2, 22, 37)])
  await configure({flow: false})
  assert.deepEqual(await next(2), [])
  await change(file, 3, {text: timed})
  assert.deepEqual(await next(3), [unused])
})

test('flow links cross aliases, a lambda, a returned parameter and a branch only on proven paths', async t => {
  const file = 'std/consumer.dx'
  const source = [
    '(import timer :as clock)',
    '(fn same [(n i32/T)] i32/T n)',
    '(fn compare [(enabled bool/T) (adjust (-> i32/T i32/T))] i32/T',
    '  (let/* [',
    '    (forward (lambda [(τ i32/T)] i32/T τ))',
    '    (alias forward)',
    '    (value (clock/stamp 4))]',
    '    (do',
    '      (clock/wait 0 (adjust value))',
    '      (clock/wait 0 (if enabled (same (apply alias value)) 0)))))'
  ].join('\r\n')
  const {open, change, diagnostics, uri, request} = await server(t, {
    'lib.dx': '(library "stopwatch")', [file]: source, 'timer.dx': timer
  }, {textDocument: {publishDiagnostics: {relatedInformation: true}}}, {lint: {flow: true}})
  await open(file)
  const lines = source.split('\r\n')
  const selected = ({start, end}) => {
    assert.equal(start.line, end.line)
    return lines[start.line].slice(start.character, end.character)
  }
  const {diagnostics: warnings} = await diagnostics(file, e => e.version === 1)
  assert.deepEqual(warnings.map(d => d.code), ['unit-mismatch', 'double-encoding'])
  for (const warning of warnings) {
    assert.equal(selected(warning.range), '(clock/stamp 4)')
    const steps = warning.relatedInformation
    const unit = warning.code === 'unit-mismatch'
    assert.deepEqual(steps[0].location, {uri: uri('timer.dx'), range: unit ? point(0, 2, 18) : point(1, 2, 19)})
    assert.deepEqual(steps.at(-1).location, {uri: uri('timer.dx'), range: unit ? point(3, 2, 21) : point(4, 2, 19)})
    assert.deepEqual(steps.slice(1, -1).map(({location, message}) => {
      assert.equal(location.uri, uri(file))
      return [selected(location.range), message]
    }), [
      ['value', 'Read here.'],
      ['(lambda [(τ i32/T)] i32/T τ)', 'Passed through lambda parameter 1.'],
      ['(apply alias value)', 'Lambda called here.'],
      ['(same (apply alias value))', 'Returns parameter 1 unchanged.'],
      ['(if enabled (same (apply alias value)) 0)', 'Selected by the then branch.'],
      ['(clock/wait 0 (if enabled (same (apply alias value)) 0))', 'Received as parameter 2.']
    ])
  }
  const scan = () => request('workspace/executeCommand', {command: 'dx.checkWorkspace'})
  assert.deepEqual(await scan(), {checked: 2, errors: 0, warnings: 2, skipped: 0})
  const grouped = await diagnostics(file, e => e.version === 1)
  assert.deepEqual(grouped.diagnostics, warnings)
  await change(file, 2, {text: source.replace('i32/T τ))', 'i32/T (+ τ 1)))')})
  assert.deepEqual((await diagnostics(file, e => e.version === 2)).diagnostics, [])
  assert.deepEqual(await scan(), {checked: 2, errors: 0, warnings: 0, skipped: 0})
})

test('flow links use the bundled standard library and keep a same-named project source distinct', async t => {
  const file = 'clock.dx'
  const source = '(import std/duration)\n(fn run [(d duration/T)] duration/T (duration/of-nanoseconds (duration/milliseconds d)))'
  const {open, change, diagnostics, request, uri} = await server(t, {
    [file]: source, 'std/duration.dx': '(fn fake [] i32/T 0)', 'std/json.dx': '(fn fake [] i32/T 1)'
  }, {textDocument: {publishDiagnostics: {relatedInformation: true}}}, {lint: {flow: true}})
  await open(file)
  const [warning] = (await diagnostics(file, e => e.version === 1)).diagnostics
  const library = await request('dx/standard', {path: 'std/duration.dx'})
  const lines = library.split(/\r?\n/)
  const site = tag => {
    const row = lines.indexOf('; ' + tag)
    assert.ok(row >= 0)
    return {uri: standard('duration.dx'), range: point(row, 2, lines[row].length)}
  }
  assert.equal(warning.code, 'unit-mismatch')
  const [producer, call, consumer] = warning.relatedInformation
  assert.deepEqual(producer.location, site('@returns-unit ms'))
  assert.equal(call.location.uri, uri(file))
  assert.deepEqual(consumer.location, site('@param-unit n ns'))

  const prefix = '(import std/json)\n(fn print [(s text/T)] text/T '
  await change(file, 2, {text: prefix + '(json/quote (json/quote s)))'})
  const {diagnostics: issues} = await diagnostics(file, e => e.version === 2)
  assert.deepEqual(issues.map(issue => issue.code), ['double-encoding'])
  const tag = '; @encode value json'
  const quote = await request('dx/standard', {path: 'std/json.dx'})
  const row = quote.split(/\r?\n/).indexOf(tag)
  assert.ok(row >= 0)
  const links = issues[0].relatedInformation.map(link => link.location)
  assert.deepEqual(links.filter(link => link.uri === standard('json.dx')), [
    {uri: standard('json.dx'), range: point(row, 2, tag.length)}
  ])
  await change(file, 3, {text: prefix + '(json/quote s))'})
  assert.deepEqual((await diagnostics(file, e => e.version === 3)).diagnostics, [])
})

test('a successful URL encoding points to its pipeline prefix and vanishes after decoding', async t => {
  const file = 'segment.dx'
  const source = '(import std/url)\r\n(import std/result)\r\n(fn segment [] (result/T text/T url/Error)\r\n'
  const encoded = '"🐾/y" url/encode-component'
  const payload = encoded + ' try/result'
  const call = '(|> ' + payload + ' url/encode-component)'
  const text = source + '  ' + call + ')'
  const {open, change, diagnostics, request, uri} = await server(t, {[file]: text},
    {textDocument: {publishDiagnostics: {relatedInformation: true}}}, {lint: {flow: true}})
  await open(file)
  const issues = (await diagnostics(file, e => e.version === 1)).diagnostics
  assert.deepEqual(issues.map(issue => issue.code), ['double-encoding'])
  const tag = '; @encode-ok s url'
  const lines = (await request('dx/standard', {path: 'std/url.dx'})).split(/\r?\n/)
  const row = lines.indexOf(tag)
  assert.ok(row >= 0)
  assert.deepEqual(issues[0].range, point(3, 6, 6 + encoded.length))
  assert.deepEqual(issues[0].relatedInformation, [
    {location: {uri: standard('url.dx'), range: point(row, 2, tag.length)}, message: 'Both calls use this encoder.'},
    {location: {uri: uri(file), range: point(3, 6, 6 + payload.length)}, message: 'Extracted the Ok payload here.'},
    {location: {uri: uri(file), range: point(3, 2, 2 + call.length)}, message: 'Received as parameter 1.'}
  ])
  await change(file, 2, {text: text.replace('url/encode-component', 'url/decode-component')})
  assert.deepEqual((await diagnostics(file, e => e.version === 2)).diagnostics, [])
})

test('successful URL patterns follow checked reads and drop stale paths on a draft edit', async t => {
  const file = 'match.dx'
  const producer = '(url/encode-component "🐾/y")'
  const pattern = '(Ok value)'
  const receiver = '(url/encode-component value)'
  const arm = '    (' + pattern + ' ' + receiver + ')'
  const header = '  (match ' + producer
  const text = ['(import std/url)', '(import std/result)', '(fn path [] (result/T text/T url/Error)',
    header, arm, '    ((Err why) (variant _ Err why))))'].join('\r\n')
  const {open, change, diagnostics, uri} = await server(t, {[file]: text},
    {textDocument: {publishDiagnostics: {relatedInformation: true}}}, {lint: {flow: true}})
  await open(file)
  const issues = (await diagnostics(file, e => e.version === 1)).diagnostics
  assert.deepEqual(issues.map(issue => issue.code), ['double-encoding'])
  assert.deepEqual(issues[0].range, point(3, header.indexOf(producer), header.length))
  const location = (name, start) => ({uri: uri(file), range: point(4, start, start + name.length)})
  assert.deepEqual(issues[0].relatedInformation.slice(1), [
    {location: location(pattern, arm.indexOf(pattern)), message: 'Matched the Ok payload here.'},
    {location: location('value', arm.lastIndexOf('value')), message: 'Read here.'},
    {location: location(receiver, arm.indexOf(receiver)), message: 'Received as parameter 1.'}
  ])
  await change(file, 2, {text: text.replace(producer, producer.replace('encode-component', 'decode-component'))})
  assert.deepEqual((await diagnostics(file, e => e.version === 2)).diagnostics, [])
})

test('a shared encoder tag appears once and unsaved parser errors select only the failing line', async t => {
  const file = 'draft.dx'
  const source = ['; 🐾 Description.', '; ~~~', '; @encode broken', '; ~~~', '  ;@encode n url',
    '(fn escape [(n i32/T)] i32/T n)', '(fn run [] i32/T (escape (escape 7)))'].join('\r\n')
  const {open, change, diagnostics, uri} = await server(t, {[file]: source},
    {textDocument: {publishDiagnostics: {relatedInformation: true}}}, {lint: {flow: true}})
  const next = async version => (await diagnostics(file, e => e.version === version)).diagnostics
  await open(file)
  const [warning] = await next(1)
  assert.equal(warning.code, 'double-encoding')
  assert.equal(warning.relatedInformation.length, 2)
  assert.deepEqual(warning.relatedInformation[0], {
    location: {uri: uri(file), range: point(4, 3, 16)}, message: 'Both calls use this encoder.'
  })
  for (const [version, tag, message] of [
    [2, '@decode url', 'duplicate encoding result'],
    [3, '@param-unit old s', 'unknown parameter old'],
    [4, '@encode 💡', 'expected @encode NAME CODEC'],
    [5, '@encode n url', 'duplicate encoding result']
  ]) {
    await change(file, version, {text: source.replace('(fn escape', '  ; ' + tag + '\r\n(fn escape')})
    const [problem] = await next(version)
    assert.equal(problem.code, 'flow-annotation')
    assert.equal(problem.message, message)
    assert.deepEqual(problem.range, point(5, 4, 4 + tag.length))
  }
  await change(file, 6, {text: source})
  assert.deepEqual(await next(6), [warning])
})

test('flow warnings use the current imported annotations and locate invalid tags in an open module', async t => {
  const file = 'main.dx'
  const {open, change, diagnostics, uri, id, notify} = await server(t, {[file]: timed, 'timer.dx': timer},
    {textDocument: {publishDiagnostics: {relatedInformation: true}}}, {lint: {flow: true}})
  const next = async () => (await diagnostics(file, e => e.version === 1)).diagnostics
  await open(file)
  const before = await next()
  assert.equal(before.length, 2)
  await open('timer.dx', timer.replace('returns-unit ms', 'returns-unit s').replace('encode value url', 'decode url'))
  assert.deepEqual(await next(), [])
  await change('timer.dx', 2, {text: timer.replace('param-unit delay', 'param-unit missing')})
  const [invalid] = await next()
  assert.equal(invalid.code, 'flow-annotation')
  assert.equal(invalid.severity, 2)
  assert.match(invalid.message, /timer\.dx.*unknown parameter missing/)
  assert.deepEqual(invalid.relatedInformation, [{
    location: {uri: uri('timer.dx'), range: point(3, 2, 23)},
    message: 'unknown parameter missing'
  }])
  await notify('textDocument/didClose', {textDocument: id('timer.dx')})
  assert.deepEqual(await next(), before)
})

test('workspace flow checks group shared annotation problems and clear closed callers when disabled', async t => {
  const inputs = {'lib.dx': '(library "clock")', 'first.dx': timed, 'second.dx': timed,
    'timer.dx': timer.replace('param-unit delay', 'param-unit missing')}
  const {request, diagnostics, notify, uri} = await server(t, inputs, {}, {lint: {flow: true}})
  const scan = () => request('workspace/executeCommand', {command: 'dx.checkWorkspace'})
  const counts = {checked: 3, errors: 0, warnings: 1, skipped: 0}
  assert.deepEqual(await scan(), counts)
  const [problem] = (await diagnostics('timer.dx', e => e.diagnostics.length === 1)).diagnostics
  assert.equal(problem.code, 'flow-annotation')
  assert.match(problem.message, /^unknown parameter missing$/)
  assert.deepEqual(problem.range, point(3, 2, 23))
  await writeFile(new URL(uri('timer.dx')), timer)
  await notify('workspace/didChangeWatchedFiles', {changes: [{uri: uri('timer.dx'), type: 2}]})
  await diagnostics('timer.dx', e => !e.diagnostics.length)
  assert.deepEqual(await scan(), {...counts, warnings: 4})
  for (const file of ['first.dx', 'second.dx']) {
    const {diagnostics: warnings} = await diagnostics(file, e => e.diagnostics.length === 2)
    assert.deepEqual(warnings.map(d => d.code), ['unit-mismatch', 'double-encoding'])
    for (const warning of warnings) assert.equal(warning.relatedInformation, undefined)
  }
  await notify('workspace/didChangeConfiguration', {settings: {dx: {lint: {flow: false}}}})
  for (const file of ['first.dx', 'second.dx']) await diagnostics(file, e => !e.diagnostics.length)
  assert.deepEqual(await scan(), {checked: 3, errors: 0, skipped: 0})
})

test('workspace flow annotations on an open import retire with the last caller and retain local warnings', async t => {
  const caller = '(fn detached [] i32/T 1)'
  const source = timer.replace('param-unit delay', 'param-unit missing') + '\r\n(fn spare [(x i32/T)] i32/T 0)'
  const {request, open, change, diagnostics, events, uri} = await server(t,
    {'a.dx': timed, 'b.dx': timed, 'timer.dx': source}, {}, {lint: {flow: true, unusedLocals: true}})
  for (const path of ['timer.dx', 'a.dx', 'b.dx']) await open(path)
  const scan = () => request('workspace/executeCommand', {command: 'dx.checkWorkspace'})
  assert.deepEqual(await scan(), {checked: 3, errors: 0, warnings: 4, skipped: 0})
  const both = await diagnostics('timer.dx', e => e.version === 1 && e.diagnostics.length === 2)
  assert.deepEqual(both.diagnostics.map(d => d.code).sort(), ['flow-annotation', 'unused-local'])
  events.length = 0
  await change('a.dx', 2, {text: caller})
  await diagnostics('a.dx', e => e.version === 2 && !e.diagnostics.length)
  assert.ok(!events.some(e => e.uri === uri('timer.dx')))
  await change('b.dx', 2, {text: caller})
  const remaining = await diagnostics('timer.dx', e => e.version === 1 && e.diagnostics.length === 1)
  assert.deepEqual(remaining.diagnostics, both.diagnostics.filter(d => d.code === 'unused-local'))
})

test('workspace lint counts warnings separately and clears closed reports when disabled', async t => {
  const {open, request, notify, diagnostics, change} = await server(t, {
    'lib.dx': '(library "shop")',
    'price.dx': '(export/fn cost [(qty i32/T)] i32/T 10)',
    'use.dx': '(import price)\n(fn total [] i32/T (price/cost 2))'
  }, {}, {lint: {unusedLocals: true}})
  const scan = () => request('workspace/executeCommand', {command: 'dx.checkWorkspace'})
  await open('use.dx')
  const expected = {checked: 2, errors: 0, warnings: 1, skipped: 0}
  assert.deepEqual(await scan(), expected)
  const [warning] = (await diagnostics('price.dx', e => e.diagnostics.length)).diagnostics
  assert.equal(warning.code, 'unused-local')
  assert.match(warning.message, /qty/)
  assert.deepEqual(await scan(), expected)
  await diagnostics('price.dx', e => e.diagnostics.length)
  await change('use.dx', 2, {text: '(import price)\n(fn total [] i32/T (price/missing 2))'})
  assert.deepEqual(await scan(), {...expected, errors: 1})
  await diagnostics('price.dx', e => e.diagnostics.length)
  await notify('workspace/didChangeConfiguration', {settings: {dx: {lint: {unusedLocals: false}}}})
  await diagnostics('price.dx', e => !e.diagnostics.length)
  assert.deepEqual(await scan(), {checked: 2, errors: 1, skipped: 0})
})

test('a workspace check catches closed callers of an unsaved API and clears repaired errors', {timeout: 15000}, async t => {
  const inputs = {
    'lib.dx': '(library "shop")',
    'price.dx': '(export/fn cost [] i32/T 1)',
    'main.dx': '(import price)\n(fn total [] i32/T (price/cost))',
    'main.test.dx': '(import price)\n(test "one" (= (price/cost) 1))',
    'slow.test.dx': '(test "never execute" false)',
    '_build/omit.dx': '('
  }
  const {open, change, request, diagnostics, capabilities} = await server(t, inputs)
  assert.ok(capabilities.executeCommandProvider?.commands.includes('dx.checkWorkspace'))
  const check = () => request('workspace/executeCommand', {command: 'dx.checkWorkspace'})
  await open('price.dx')
  assert.deepEqual(await check(), {checked: 4, errors: 0, skipped: 0})
  await change('price.dx', 2, {text: '(export/fn cost [] bool/T false)'})
  assert.deepEqual(await check(), {checked: 4, errors: 2, skipped: 0})
  for (const [file, column] of [['main.dx', 19], ['main.test.dx', 15]]) {
    const event = await diagnostics(file, e => e.diagnostics.length)
    assert.equal(event.version, undefined)
    assert.equal(event.diagnostics.length, 1)
    const [error] = event.diagnostics
    assert.deepEqual(error.range, {start: {line: 1, character: column}, end: {line: 1, character: column + 12}})
    assert.match(error.message, /expects i32\/T, got bool\/T/)
  }
  await change('price.dx', 3, {text: inputs['price.dx']})
  for (const file of ['main.dx', 'main.test.dx']) await diagnostics(file, e => !e.diagnostics.length)
  assert.deepEqual(await check(), {checked: 4, errors: 0, skipped: 0})
})

test('stdio workspace checks end progress without publishing interrupted results', {timeout: 15000}, async t => {
  const inputs = {'a.dx': '(fn broken [] i32/T true)'}
  for (let i = 0; i < 72; i++) inputs['extra' + i + '.dx'] = '(fn extra [] i32/T 42)'
  const {progress, request, events, notify, uri} = await server(t, inputs)
  const command = 'dx.checkWorkspace'
  for (const workDoneToken of ['cancel', 'edit']) {
    const source = new CancellationTokenSource()
    const updates = []
    const watch = progress(workDoneToken, event => {
      updates.push(event.kind)
      if (event.kind === 'report' && updates.length === 2) {
        if (workDoneToken === 'cancel') source.cancel()
        else void notify('workspace/didChangeWatchedFiles', {changes: [{uri: uri('a.dx'), type: 2}]})
      }
    })
    try {
      await assert.rejects(request('workspace/executeCommand', {command, workDoneToken}, source.token),
        {code: workDoneToken === 'cancel' ? -32800 : -32801})
      assert.deepEqual(updates.slice(0, 2), ['begin', 'report'])
      assert.equal(updates.at(-1), 'end')
      assert.deepEqual(events, [])
    } finally {
      watch.dispose()
      source.dispose()
    }
  }
  assert.deepEqual(await request('workspace/executeCommand', {command}), {checked: 73, errors: 1, skipped: 0})
  assert.deepEqual(events.map(event => event.uri), [uri('a.dx')])
})

test('one workspace diagnostic replaces a live link to the same broken dependency', {timeout: 15000}, async t => {
  const inputs = {
    'price.dx': '(export/fn cost [] i32/T false)',
    'main.dx': '(import price)\n(fn total [] i32/T (price/cost))',
    'order.dx': '(import price)\n(fn show [] i32/T (price/cost))'
  }
  const {open, change, notify, id, request, diagnostics, uri} = await server(t, inputs)
  const check = () => request('workspace/executeCommand', {command: 'dx.checkWorkspace'})
  const broken = e => e.diagnostics.length === 1
  const clean = e => !e.diagnostics.length
  await open('main.dx')
  const link = await diagnostics('main.dx', broken)
  const range = {start: {line: 0, character: 25}, end: {line: 0, character: 30}}
  assert.deepEqual(link.diagnostics[0].relatedInformation[0].location, {uri: uri('price.dx'), range})
  assert.deepEqual(await check(), {checked: 3, errors: 1, skipped: 0})
  assert.equal((await diagnostics('main.dx', clean)).version, 1)
  assert.deepEqual((await diagnostics('price.dx', broken)).diagnostics[0].range, range)
  await open('price.dx', '(export/fn cost [] i32/T 1)')
  assert.deepEqual(await check(), {checked: 3, errors: 0, skipped: 0})
  assert.equal((await diagnostics('price.dx', clean)).version, 1)
  await change('price.dx', 2, {text: '(export/fn cost [] bool/T true)'})
  await diagnostics('main.dx', e => broken(e) && e.diagnostics[0].message.startsWith('function result'))
  await notify('textDocument/didClose', {textDocument: id('price.dx')})
  assert.deepEqual(await check(), {checked: 3, errors: 1, skipped: 0})
  assert.deepEqual((await diagnostics('price.dx', broken)).diagnostics[0].range, range)
})

test('an entry over the input limit leaves the other workspace diagnostics available', {timeout: 15000}, async t => {
  const {request, diagnostics} = await server(t, {
    'big.dx': Array.from({length: 520}, (_, i) => '(import missing' + i + ')').join('\n'),
    'invalid.dx': '(fn total [] i32/T true)',
    'oversize.dx': ';' + ' '.repeat(2 * 1024 * 1024),
    'ok.dx': '(fn ok [] i32/T 42)'
  })
  assert.deepEqual(await request('workspace/executeCommand', {command: 'dx.checkWorkspace'}),
    {checked: 2, errors: 3, skipped: 2})
  const issue = async file => (await diagnostics(file, e => e.diagnostics.length)).diagnostics[0].message
  assert.match(await issue('big.dx'), /512 input limit/)
  assert.match(await issue('oversize.dx'), /size limit/)
  assert.match(await issue('invalid.dx'), /got bool\/T/)
})

test('a file name that dX cannot import leaves the rest of the folder usable', {timeout: 15000}, async t => {
  const odd = 'a:b.dx'
  const {at, events, id, notify, open, request, uri} = await server(t, {
    'lib.dx': '(library "shop")',
    'price.dx': '(export/fn value [] i32/T 1)',
    'use.dx': '(import price)\n(fn total [] i32/T (price/value))',
    'use.test.dx': '(import price)\n(test "value" (= (price/value) 1))',
    'x:y/lib.dx': '(library "other")',
    [odd]: '(import price)\n(fn other [] i32/T (price/value))'
  }, {workspace: {workspaceEdit: {documentChanges: true}}})
  // The server escapes the colon that a file URI can leave as it is.
  const escaped = uri(odd).replace('a:b', 'a%3Ab')
  const summary = () => request('workspace/executeCommand', {command: 'dx.checkWorkspace'})
  const names = async query => (await request('workspace/symbol', {query})).map(s => s.name)
  const callers = async () => (await request('textDocument/references',
    {...at('price.dx', 0, 12), context: {includeDeclaration: false}})).map(r => r.uri)
  await open('price.dx')
  assert.deepEqual(await summary(), {checked: 3, errors: 2, skipped: 2})
  assert.match(events.find(e => e.uri === escaped).diagnostics[0].message, /^Rename this file to check it/)
  assert.deepEqual(await names('total'), ['total'])
  assert.deepEqual(await callers(), [uri('use.dx'), uri('use.test.dx')])
  const {suites} = await request('dx/affectedTests', {uri: uri('price.dx'), version: 1})
  assert.deepEqual(suites.map(s => s.uri), [uri('use.test.dx')])
  const packages = await request('workspace/executeCommand', {command: 'dx.listPackages'})
  assert.deepEqual(packages.map(p => p.name), ['shop'])
  // A rename must account for every source and names the one it cannot check.
  const rename = () => request('textDocument/rename', {...at('price.dx', 0, 12), newName: 'cost'})
  await assert.rejects(rename(), /Cannot check a:b\.dx because its name/)
  // An open buffer under such a name cannot stop the folder check either.
  await open(odd)
  assert.deepEqual(await names('total'), ['total'])
  assert.deepEqual(await names('other'), [])
  assert.deepEqual(await summary(), {checked: 3, errors: 2, skipped: 2})
  assert.deepEqual(await callers(), [uri('use.dx'), uri('use.test.dx')])
  await notify('textDocument/didClose', {textDocument: id(odd)})
})

test('a directory the server cannot read leaves the rest of the folder usable', {
  // Windows ignores these modes and the superuser can read the directory anyway.
  timeout: 15000, skip: process.platform === 'win32' || process.getuid() === 0
}, async t => {
  const {at, events, open, request, uri} = await server(t, {
    'lib.dx': '(library "shop")',
    'price.dx': '(export/fn value [] i32/T 1)',
    'use.dx': '(import price)\n(fn total [] i32/T (price/value))',
    'use.test.dx': '(import price)\n(test "value" (= (price/value) 1))',
    'data/store/hidden.dx': '(import price)\n(fn other [] i32/T (price/value))'
  }, {workspace: {workspaceEdit: {documentChanges: true}}})
  const store = new URL(uri('data/store'))
  const rename = () => request('textDocument/rename', {...at('price.dx', 0, 12), newName: 'cost'})
  await chmod(store, 0)
  try {
    await open('price.dx')
    assert.deepEqual((await request('workspace/symbol', {query: 'total'})).map(s => s.name), ['total'])
    assert.deepEqual((await request('textDocument/references',
      {...at('price.dx', 0, 12), context: {includeDeclaration: false}})).map(r => r.uri), [uri('use.dx'), uri('use.test.dx')])
    const {suites} = await request('dx/affectedTests', {uri: uri('price.dx'), version: 1})
    assert.deepEqual(suites.map(s => s.uri), [uri('use.test.dx')])
    const packages = await request('workspace/executeCommand', {command: 'dx.listPackages'})
    assert.deepEqual(packages.map(p => p.name), ['shop'])
    assert.deepEqual(await request('workspace/executeCommand', {command: 'dx.checkWorkspace'}), {checked: 3, errors: 1, skipped: 1})
    assert.match(events.find(e => e.uri === uri('data/store')).diagnostics[0].message, /^Could not read this directory/)
    await assert.rejects(rename(), /Cannot check data\/store\/ because the directory cannot be read/)
  } finally {
    await chmod(store, 0o755)
  }
  assert.deepEqual(await request('workspace/executeCommand', {command: 'dx.checkWorkspace'}), {checked: 4, errors: 0, skipped: 0})
  assert.deepEqual(events.filter(e => e.uri === uri('data/store')).at(-1).diagnostics, [])
  const {documentChanges} = await rename()
  assert.deepEqual(documentChanges.map(e => e.textDocument.uri).sort(),
    [uri('data/store/hidden.dx'), uri('price.dx'), uri('use.dx'), uri('use.test.dx')])
})

test('explicit checks compare disk contents when a client sends no file notifications', {timeout: 15000}, async t => {
  const files = {
    'price.dx': '(export/fn cost [] i32/T 1)',
    'main.dx': '(import price)\n(fn total [] i32/T (price/cost))',
    'main.test.dx': '(import price)\n(test "one" (= (price/cost) 1))'
  }
  const {request, open, diagnostics, uri} = await server(t, files)
  const check = async errors => assert.deepEqual(await request('workspace/executeCommand',
    {command: 'dx.checkWorkspace'}), {checked: 3, errors, skipped: 0})
  const write = (name, value) => writeFile(new URL(uri(name)), value, {flag: name in files ? 'w' : 'wx'})
  await open('main.dx')
  await check(0)
  await write('price.dx', '(export/fn cost [] bool/T true)')
  await check(2)
  for (const file of ['main.dx', 'main.test.dx']) {
    const event = await diagnostics(file, e => e.diagnostics.length)
    assert.match(event.diagnostics[0].message, /expects i32\/T, got bool\/T/)
  }
  await write('price.dx', files['price.dx'])
  await check(0)
  await diagnostics('main.test.dx', e => !e.diagnostics.length)
  await write('lib.dx', '(library "shop")')
  await check(0)
  await write('dx.lock', 'stale')
  await check(1)
  await diagnostics('dx.lock', e => e.diagnostics.length)
  await rm(new URL(uri('dx.lock')))
  await check(0)
  await diagnostics('dx.lock', e => !e.diagnostics.length)
})

test('workspace checks follow the creation, editing and removal of inputs', {timeout: 15000}, async t => {
  const files = {
    'lib.dx': '(library "shop")',
    'price.dx': '(export/fn cost [] i32/T 1)',
    'main.dx': '(import price)\n(fn total [] i32/T (price/cost))'
  }
  const {request, notify, uri, diagnostics} = await server(t, files)
  const check = async (checked, errors) => assert.deepEqual(
    await request('workspace/executeCommand', {command: 'dx.checkWorkspace'}), {checked, errors, skipped: 0})
  const edit = async (file, type, text) => {
    if (type === 3) await rm(new URL(uri(file)))
    else await writeFile(new URL(uri(file)), text, {flag: type === 1 ? 'wx' : 'w'})
    await notify('workspace/didChangeWatchedFiles', {changes: [{uri: uri(file), type}]})
  }
  const issue = async (name, pattern) => {
    const event = await diagnostics(name, e => e.diagnostics.length)
    assert.equal(event.diagnostics.length, 1)
    assert.match(event.diagnostics[0].message, pattern)
    return event.diagnostics[0].range
  }
  const cleared = name => diagnostics(name, e => !e.diagnostics.length)
  await check(2, 0)
  await edit('dx.lock', 1, 'stale')
  await check(2, 1)
  await issue('dx.lock', /stale dx.lock/)
  await edit('dx.lock', 3)
  await cleared('dx.lock')
  await check(2, 0)
  await edit('lib.dx', 2, '; title\r\n(library "shop"')
  await check(2, 1)
  assert.deepEqual(await issue('lib.dx', /unclosed delimiter/),
    {start: {line: 1, character: 0}, end: {line: 1, character: 1}})
  await edit('lib.dx', 3)
  await cleared('lib.dx')
  await check(2, 0)
  await edit('price.dx', 3)
  await check(1, 1)
  await issue('main.dx', /price.dx: not found/)
  await edit('price.dx', 1, files['price.dx'])
  await cleared('main.dx')
  await check(2, 0)
  await edit('lib.dx', 1, files['lib.dx'])
  await check(2, 0)
})

test('a loose caller enables navigation and checked discards until another root also imports the module',
    {timeout: 15000}, async t => {
  const module = 'shop/sub/m.dx'
  const source = '(import sub/n) (export/fn cost [] i32/T (let spare (n/one) 7))'
  const files = {
    [module]: source,
    'shop/main.dx': '(import sub/m)',
    'shop/sub/n.dx': '(export/fn one [] i32/T 1)',
    'sub/n.dx': '(export/fn one [] i32/T 2)'
  }
  const caps = {workspace: {workspaceEdit: {documentChanges: true}}}
  const {request, diagnostics, uri, id, open, at, notify, events} = await server(t, files, caps, {lint: {unusedLocals: true}})
  const check = async (checked, errors, warnings) => assert.deepEqual(await request('workspace/executeCommand',
    {command: 'dx.checkWorkspace'}), {checked, errors, warnings, skipped: 0})
  const warning = async () => (await diagnostics(module, e => e.diagnostics[0]?.code === 'unused-local')).diagnostics[0]
  const conflict = () => diagnostics(module, e => e.diagnostics[0]?.message.includes('different import roots'))
  await check(4, 0, 1)
  await warning()
  await open(module)
  const {range} = await warning()
  const target = await request('textDocument/definition', at(module, 0, source.indexOf('n/one') + 3))
  assert.equal(target.uri, uri('shop/sub/n.dx'))
  const actions = () => request('textDocument/codeAction',
    {textDocument: id(module), range, context: {only: ['source.fixAll.dx'], diagnostics: []}})
  const [fix] = await actions()
  assert.deepEqual(fix.edit.documentChanges, [{textDocument: {...id(module), version: 1}, edits: [{range, newText: '_'}]}])
  const other = '(import shop/sub/m)'
  await open('other.dx', other)
  await conflict()
  assert.deepEqual(await actions(), [])
  await notify('textDocument/didClose', {textDocument: id('other.dx')})
  await warning()
  await check(4, 0, 1)

  // Revalidate the caller list for a new file on disk without a watched-file notification.
  events.length = 0
  await writeFile(new URL(uri('other.dx')), other, {flag: 'wx'})
  assert.deepEqual(await actions(), [])
  await check(5, 1, 0)
  await conflict()
  await rm(new URL(uri('other.dx')))
  await check(4, 0, 1)
  await warning()
})

test('a loose module tracks both its caller and a separate local import root', {timeout: 15000}, async t => {
  const files = {
    'z.dx': '(import sub/m) (fn value [] i32/T (m/cost))',
    'sub/m.dx': '(import sub/n) (export/fn cost [] i32/T (n/one))',
    'sub/n.dx': '(export/fn one [] i32/T 1)'
  }
  const {request, diagnostics, uri, open, change, notify, id} = await server(t, files)
  const check = async (checked, errors) => assert.deepEqual(await request('workspace/executeCommand',
    {command: 'dx.checkWorkspace'}), {checked, errors, skipped: 0})
  const issue = () => diagnostics('sub/m.dx', e => e.diagnostics.length === 1)
  const cleared = () => diagnostics('sub/m.dx', e => !e.diagnostics.length)
  await check(3, 0)
  await open('z.dx', '(fn other [] i32/T 2)')
  await check(3, 1)
  assert.match((await issue()).diagnostics[0].message, /sub\/sub\/n.dx: not found/)
  await change('z.dx', 2, {text: files['z.dx']})
  await check(3, 0)
  await cleared()
  const nested = 'sub/sub/n.dx'
  await mkdir(new URL(uri('sub/sub')))
  await writeFile(new URL(uri(nested)), files['sub/n.dx'], {flag: 'wx'})
  await check(4, 0)
  await open(nested, '(export/fn one [] bool/T true)')
  await check(4, 1)
  const mismatch = (await issue()).diagnostics[0]
  assert.match(mismatch.message, /function result expects i32\/T, got bool\/T/)
  assert.deepEqual(mismatch.range, {start: {line: 0, character: 40}, end: {line: 0, character: 47}})
  await notify('textDocument/didClose', {textDocument: id(nested)})
  await check(4, 0)
  await cleared()
  await rm(new URL(uri(nested)))
  await check(3, 0)
  await rm(new URL(uri('sub/n.dx')))
  await check(2, 2)
  await writeFile(new URL(uri('sub/n.dx')), files['sub/n.dx'], {flag: 'wx'})
  await check(3, 0)
  await cleared()
})

test('an ordinary lib.dx uses its parent library and counts as a source', {timeout: 15000}, async t => {
  const files = {
    'common/lib.dx': '(library "common" (expose price))',
    'common/price.dx': '(export/fn cost [] i32/T 1)',
    'shop/lib.dx': '(library "shop" (source "src") (depend c (path "../common")))',
    'shop/src/lib.dx': '(import c/price)\n(export/fn total [] i32/T (price/cost))',
    'shop/src/order.test.dx': '(import lib)\n(test "one" (= (lib/total) 1))'
  }
  const {request, diagnostics, open, change} = await server(t, files)
  const check = async errors => assert.deepEqual(await request('workspace/executeCommand',
    {command: 'dx.checkWorkspace'}), {checked: 3, errors, skipped: 0})
  await check(0)
  await open('common/price.dx', '(export/fn cost [] bool/T false)')
  await check(1)
  const {diagnostics: [error]} = await diagnostics('shop/src/lib.dx', e => e.diagnostics.length === 1)
  assert.match(error.message, /function result expects i32\/T, got bool\/T/)
  assert.deepEqual(error.range, {start: {line: 1, character: 26}, end: {line: 1, character: 38}})
  await change('common/price.dx', 2, {text: files['common/price.dx']})
  await check(0)
  await diagnostics('shop/src/lib.dx', e => !e.diagnostics.length)
})

test('a folder containing only a manifest still reports a broken declaration', {timeout: 15000}, async t => {
  const {request, diagnostics, open, change} = await server(t, {'lib.dx': '(library "shop"'})
  const check = async errors => assert.deepEqual(await request('workspace/executeCommand',
    {command: 'dx.checkWorkspace'}), {checked: 0, errors, skipped: 0})
  await check(1)
  const issue = await diagnostics('lib.dx', e => e.diagnostics.length === 1)
  assert.match(issue.diagnostics[0].message, /unclosed delimiter/)
  await open('lib.dx')
  await check(1)
  await change('lib.dx', 2, {text: '(library "shop")'})
  await check(0)
  await diagnostics('lib.dx', e => e.version === 2 && !e.diagnostics.length)
})

test('navigation keeps the imports read by an earlier diagnostic check', {timeout: 15000}, async t => {
  const main = 'main.dx'
  const source = {
    'price.dx': '(export/fn cost [] i32/T 1)',
    'rate.dx': '(export/fn tax [] i32/T 2)',
    'main.dx': '(import price)\n(import rate)\n(fn total [] i32/T (+ (price/cost) (rate/tax)))'
  }
  const {open, request, at, uri, notify, diagnostics} = await server(t, source)
  await open('price.dx')
  await open(main)
  const clean = event => !event.diagnostics.length
  await diagnostics(main, clean)
  const cursor = at('price.dx', 0, 12)
  const [item] = await request('textDocument/prepareCallHierarchy', cursor)
  const expected = [{uri: uri(main), range: {start: {line: 2, character: 23}, end: {line: 2, character: 33}}}]
  const check = async expected => {
    const calls = await request('callHierarchy/incomingCalls', {item})
    assert.deepEqual(calls.flatMap(call => call.fromRanges.map(range => ({uri: call.from.uri, range}))), expected)
    const refs = await request('textDocument/references', {...cursor, context: {includeDeclaration: false}})
    assert.deepEqual(refs, expected)
  }
  const update = async text => {
    const path = uri('rate.dx')
    await writeFile(new URL(path), text)
    await notify('workspace/didChangeWatchedFiles', {changes: [{uri: path, type: 2}]})
  }
  await check(expected)
  await update('(export/fn tax [] bool/T false)')
  await diagnostics(main, event => event.diagnostics.length)
  await check([])
  await update(source['rate.dx'])
  await diagnostics(main, clean)
  await check(expected)
})

const renameClient = {
  workspace: {workspaceEdit: {documentChanges: true, changeAnnotationSupport: {groupsOnLabel: true}}},
  textDocument: {rename: {prepareSupport: true, honorsChangeAnnotations: true}}
}

test('parameter navigation and rename follow labels across open and closed callers', async t => {
  const signature = '(export/fn quote [(base i32/T) (tax i32/T :default 0)] i32/T (+ base tax))'
  const use = '(fn cost [(tax i32/T)] i32/T (p/quote 3 :tax tax))'
  const sale = '(test "📦" (= (price/quote :tax 1 :base 4) 5))'
  const disk = {
    'price.dx': signature,
    'order.dx': '(import price :as p)\n' + use,
    'sale.test.dx': '(import price)\n' + sale,
    'other.dx': signature + '\n(fn other [] i32/T (quote 5 :tax 3))'
  }
  const {open, request, at, change, uri} = await server(t, disk, renameClient)
  await open('order.dx')
  const label = at('order.dx', 1, use.indexOf(':tax') + 2)
  const column = signature.indexOf('tax')
  const declaration = line => ({uri: uri('price.dx'), range: {
    start: {line, character: column}, end: {line, character: column + 3}
  }})
  assert.deepEqual(await request('textDocument/definition', label), declaration(0))
  await open('price.dx')
  const docs = '; 📦 Order total.\r\n; @param tax Added tax.\r\n; @param base Initial price.\r\n'
  await change('price.dx', 3, {text: docs + signature})
  const name = at('price.dx', 3, column + 1)
  const read = at('price.dx', 3, signature.lastIndexOf('tax'))
  assert.deepEqual(await request('textDocument/definition', label), declaration(3))
  const hover = await request('textDocument/hover', label)
  assert.match(hover.contents.value, /tax i32\/T :default 0/)
  assert.match(hover.contents.value, /Added tax\./)
  assert.doesNotMatch(hover.contents.value, /Initial price|Order total/)
  const local = await request('textDocument/definition', at('order.dx', 1, use.lastIndexOf('tax')))
  assert.equal(local.uri, uri('order.dx'))
  const refs = async point => {
    const found = await request('textDocument/references', {...point, context: {includeDeclaration: false}})
    return found.map(({uri, range}) => [uri, range.start.line, range.start.character]).sort()
  }
  const expected = [[uri('order.dx'), 1, use.indexOf(':tax')], [uri('price.dx'), 3, signature.lastIndexOf('tax')],
    [uri('sale.test.dx'), 1, sale.indexOf(':tax')]]
  for (const point of [name, read, label]) assert.deepEqual(await refs(point), expected)
  const range = await request('textDocument/prepareRename', label)
  assert.deepEqual(range, {start: {line: 1, character: use.indexOf(':tax') + 1},
    end: {line: 1, character: use.indexOf(':tax') + 4}})
  const rename = point => request('textDocument/rename', {...point, newName: 'rate'})
  const preview = await rename(label)
  assert.deepEqual(await rename(name), preview)
  assert.deepEqual(await rename(read), preview)
  assert.equal(preview.changeAnnotations.rename.label, 'Rename parameter tax of quote to rate')
  assert.deepEqual(preview.documentChanges.map(({textDocument, edits}) => {
    const positions = edits.map(({range: {start, end}, newText, annotationId}) => {
      assert.equal(newText, 'rate')
      assert.equal(annotationId, 'rename')
      assert.deepEqual(end, {...start, character: start.character + 3})
      return [start.line, start.character]
    })
    return [textDocument.uri, textDocument.version, positions]
  }), [
    [uri('order.dx'), 1, [[1, use.indexOf(':tax') + 1]]],
    [uri('price.dx'), 3, [[1, 9], [3, column], [3, signature.lastIndexOf('tax')]]],
    [uri('sale.test.dx'), null, [[1, sale.indexOf(':tax') + 1]]]
  ])
  await assert.rejects(request('textDocument/rename', {...label, newName: 'base'}), /duplicate/)
  await change('price.dx', 4, {text: signature})
  assert.deepEqual(await request('textDocument/definition', label), declaration(0))
  assert.doesNotMatch((await request('textDocument/hover', label)).contents.value, /Added tax/)
})

test('an unversioned parameter edit cannot leave an unopened caller behind', async t => {
  const {open, request, at} = await server(t, {
    'echo.dx': '(export/fn echo [(x i32/T)] i32/T x)',
    'use.dx': '(import echo)\n(fn call [] i32/T (echo/echo :x 1))'
  })
  await open('echo.dx')
  await assert.rejects(request('textDocument/rename', {...at('echo.dx', 0, 18), newName: 'y'}), /versioned/)
})

test('a client without change annotations sees the automatic Wasm name and the module that defines it', async t => {
  const source = '(export/fn cost [] i32/T 5)'
  const {open, request, at, messages, change, uri} = await server(t, {
    'price.dx': source,
    'order.dx': '(import price :as p)\n(fn total [] i32/T (p/cost))'
  }, {workspace: {workspaceEdit: {documentChanges: true}}})
  await open('order.dx')
  const rename = () => request('textDocument/rename', {...at('order.dx', 1, 22), newName: 'charge'})
  const result = await rename()
  assert.equal(result.changeAnnotations, undefined)
  assert.deepEqual(result.documentChanges.map(({textDocument, edits}) =>
    [textDocument.uri, textDocument.version, edits[0].annotationId]), [
    [uri('order.dx'), 1, undefined], [uri('price.dx'), null, undefined]
  ])
  assert.deepEqual(messages, [{
    type: 2, message: 'Building price.dx as a Wasm module also changes its automatic export from cost to charge.'
  }])
  await open('price.dx')
  await change('price.dx', 2, {text: '(module/exports explicit)\n' + source + '\n(export "cost" cost)'})
  const explicit = await rename()
  assert.equal(explicit.documentChanges[1].edits.length, 2)
  assert.equal(messages.length, 1)
})

test('a marked example is a checked caller for navigation and a starting point for rename', async t => {
  const price = '(export/fn cost [] i32/T 4)'
  const usage = '; (test "📦" (= (p/cost) 4))'
  const source = '; @example\r\n; ```dx\r\n; (import price :as p)\r\n' + usage +
    '\r\n; ```\r\n; ```dx\r\n' + usage + '\r\n; ```\r\n(fn idle [] unit/T ())'
  const caller = '(import price)\n(fn amount [] i32/T (price/cost))'
  const {open, request, at, uri, change} = await server(t,
    {'price.dx': price, 'cart.dx': source, 'order.dx': caller}, renameClient)
  await open('price.dx')
  const definition = at('price.dx', 0, 12)
  const search = point => request('textDocument/references', {...point, context: {includeDeclaration: false}})
  const closed = await search(definition)
  assert.deepEqual(closed.map(ref => [ref.uri, ref.range.start.line]).sort(), [[uri('cart.dx'), 3], [uri('order.dx'), 1]])
  await open('cart.dx')
  const offset = usage.indexOf('cost')
  const call = at('cart.dx', 3, offset + 1)
  const jump = await request('textDocument/definition', call)
  assert.equal(jump.uri, uri('price.dx'))
  assert.deepEqual(jump.range.start, {line: 0, character: 11})
  assert.equal(await request('textDocument/definition', at('cart.dx', 6, offset + 1)), null)
  assert.match((await request('textDocument/hover', call)).contents.value, /i32\/T/)
  const completion = await request('textDocument/completion', at('cart.dx', 3, offset))
  assert.ok(completion.some(item => item.label === 'cost'))
  assert.deepEqual((await search(call)).map(ref => ref.uri).sort(), [uri('cart.dx'), uri('order.dx')])
  const [callee] = await request('textDocument/prepareCallHierarchy', call)
  const callers = await request('callHierarchy/incomingCalls', {item: callee})
  assert.deepEqual(callers.map(item => [item.from.uri, item.fromRanges[0].start.line]).sort(),
    [[uri('cart.dx'), 3], [uri('order.dx'), 1]])
  const marked = callers.find(item => item.from.uri === uri('cart.dx'))
  const outgoing = await request('callHierarchy/outgoingCalls', {item: marked.from})
  assert.deepEqual(outgoing.map(item => item.to.name), ['cost'])
  const rename = point => request('textDocument/rename', {...point, newName: 'charge'})
  const range = await request('textDocument/prepareRename', call)
  assert.deepEqual(range, {start: {line: 3, character: offset}, end: {line: 3, character: offset + 4}})
  assert.deepEqual(await rename(call), await rename(definition))
  await change('cart.dx', 2, {text: source.replace('import price', 'import missing')})
  assert.deepEqual((await search(definition)).map(hit => hit.uri), [uri('order.dx')])
  await change('cart.dx', 3, {text: source})
  assert.equal((await search(definition)).length, 2)
  await change('price.dx', 2, {text: '\n' + price})
  assert.deepEqual((await request('textDocument/definition', call)).range.start, {line: 1, character: 11})
  const [moved] = await request('textDocument/prepareCallHierarchy', call)
  assert.equal((await request('callHierarchy/incomingCalls', {item: moved})).length, 2)
})

test('a broken example leaves ordinary source available for references', async t => {
  const prefix = '; @example\n; ```dx\n; (test "ordinary" (= (cost) 4))\n; ```\n'
  const source = prefix + '(export/fn cost [] i32/T 4)\n(fn other [] i32/T (cost))'
  const {open, request, at, change} = await server(t, {'price.dx': source})
  await open('price.dx')
  const definition = at('price.dx', 4, 12)
  const search = async () => (await request('textDocument/references',
    {...definition, context: {includeDeclaration: false}})).map(hit => hit.range.start.line)
  assert.deepEqual(await search(), [2, 5])
  await change('price.dx', 2, {text: source.replace('(cost) 4', '(unknown) 4')})
  assert.deepEqual(await search(), [5])
  await change('price.dx', 3, {text: source.replace('(cost) 4', '((cost) 4')})
  assert.deepEqual(await search(), [5])
  const [callee] = await request('textDocument/prepareCallHierarchy', definition)
  const callers = await request('callHierarchy/incomingCalls', {item: callee})
  assert.deepEqual(callers.map(item => item.from.name), ['other'])
  await change('price.dx', 4, {text: source})
  assert.deepEqual(await search(), [2, 5])
})

test('rename includes marked example imports from a closed file and preserves the current draft', async t => {
  const source = '(export/fn cost [] i32/T 4)'
  const usage = '; (test "📦" (= (p/cost) 4))'
  const example = '; @example\r\n; ```dx\r\n; (import price :as p)\r\n' + usage + '\r\n; ```\r\n(fn idle [] unit/T ())'
  const {open, request, at, change, uri} = await server(t, {'price.dx': source, 'cart.dx': example}, renameClient)
  await open('price.dx')
  const marked = '; (test "cost" (= (cost) 4))'
  const draft = '; @example\n; ```dx\n' + marked + '\n; ```\n' + source
  await change('price.dx', 2, {text: draft})
  const rename = () => request('textDocument/rename', {...at('price.dx', 4, 12), newName: 'invoice'})
  const edit = await rename()
  assert.deepEqual(edit.documentChanges.map(({textDocument, edits}) => [
    textDocument.uri, textDocument.version, edits.map(({range: {start, end}, newText}) => {
      assert.equal(newText, 'invoice')
      assert.equal(end.character - start.character, 4)
      return [start.line, start.character]
    })
  ]), [
    [uri('cart.dx'), null, [[3, usage.indexOf('cost')]]],
    [uri('price.dx'), 2, [[2, marked.lastIndexOf('cost')], [4, 11]]]
  ])
  await open('cart.dx')
  await change('cart.dx', 2, {text: example.replace('import price', 'import missing')})
  await assert.rejects(rename(), /missing/)
  await change('cart.dx', 3, {text: example})
  assert.equal((await rename()).documentChanges[0].textDocument.version, 3)
})

test('function rename checks a draft, an aliased call and a closed test before returning versioned edits', async t => {
  const disk = {
    'price.dx': '(export/fn cost [] i32/T 5)',
    'main.dx': '(import price :as p)\n(fn total [] i32/T (+ (p/cost) (p/cost)))',
    'order.test.dx': '(import price)\n(test "cost" (= (price/cost) 5))',
    'other.dx': '(export/fn cost [] bool/T false)'
  }
  const {open, request, at, change, uri} = await server(t, disk, renameClient)
  await open('main.dx')
  await open('price.dx')
  const price = '; 😀 cost\r\n(fn cost [] i32/T 5) (export cost)\r\n(module/exports explicit)\r\n(export "cost" cost)'
  await change('price.dx', 3, {text: price})
  const cursor = at('main.dx', 1, 27)
  assert.deepEqual(await request('textDocument/prepareRename', cursor), {
    start: {line: 1, character: 25}, end: {line: 1, character: 29}
  })
  const rename = point => request('textDocument/rename', {...point, newName: 'charge'})
  const edit = await rename(cursor)
  assert.deepEqual(await rename(at('price.dx', 1, 30)), edit)
  assert.equal(edit.changeAnnotations.rename.needsConfirmation, true)
  assert.equal(edit.changeAnnotations.rename.label, 'Rename cost to charge')
  assert.equal(edit.changeAnnotations.rename.description, undefined)
  const rows = edit.documentChanges.map(change => {
    const {textDocument, edits} = change
    const positions = edits.map(({range: {start, end}, newText, annotationId}) => {
      assert.equal(newText, 'charge')
      assert.equal(annotationId, 'rename')
      assert.equal(end.character - start.character, 4)
      return [start.line, start.character]
    })
    return [textDocument.uri, textDocument.version, positions]
  })
  assert.deepEqual(rows, [
    [uri('main.dx'), 1, [[1, 25], [1, 34]]],
    [uri('order.test.dx'), null, [[1, 23]]],
    [uri('price.dx'), 3, [[1, 4], [1, 29], [3, 15]]]
  ])
  for (const [path, code] of Object.entries(disk)) assert.equal(await readFile(new URL(uri(path)), 'utf8'), code)
  await change('price.dx', 4, {text: disk['price.dx']})
  const warning = (await rename(cursor)).changeAnnotations.rename
  assert.match(warning.label, /automatic Wasm export/)
  assert.match(warning.description, /price\.dx.*cost to charge/)
  await writeFile(new URL(uri('order.test.dx')), '(test "broken" 3)')
  await assert.rejects(rename(cursor), /order\.test\.dx/)
})

test('function rename refuses a shared source with different import roots and clients without versioned edits', async t => {
  const files = {
    'main.dx': '(import sub/m)\n(fn top [] i32/T (m/price))',
    'sub/local.dx': '(import m)\n(fn local [] i32/T (m/price))',
    'sub/m.dx': '(import sub/n)\n(export/fn price [] i32/T (n/cost))',
    'sub/n.dx': '(export/fn cost [] i32/T 1)',
    'sub/sub/n.dx': '(export/fn cost [] i32/T 8)\n(export/fn fee [] i32/T 99)'
  }
  for (const versioned of [true, false]) {
    const {open, request, at} = await server(t, files, versioned ? renameClient : {})
    await open('sub/n.dx')
    const cursor = at('sub/n.dx', 0, 12)
    const range = await request('textDocument/prepareRename', cursor)
    assert.equal(!!range, versioned)
    await assert.rejects(request('textDocument/rename', {...cursor, newName: 'fee'}),
      versioned ? /another caller/ : /versioned/)
  }
})

test('incremental changes, checked rename, declaration filtering and delimiter repair', {timeout: 15000}, async t => {
  const file = 'local.dx'
  const {open, at, change, request, diagnostics, id} = await server(t, {
    [file]: '; 😀\r\n(fn sum [(x i32/T) (y i32/T)] i32/T (+ x y))'
  })
  await open(file)
  const cursor = at(file, 1, 10)
  const edits = await request('textDocument/rename', {...cursor, newName: 'value'})
  assert.equal(edits.changes[cursor.textDocument.uri].length, 2)
  await assert.rejects(request('textDocument/rename', {...cursor, newName: 'y'}), /binding|duplicate|shadow|repeated/i)
  assert.equal((await request('textDocument/references', {...cursor, context: {includeDeclaration: false}})).length, 1)
  const local = await request('textDocument/definition', at(file, 1, 39))
  assert.deepEqual(local?.range, {start: {line: 1, character: 10}, end: {line: 1, character: 11}})
  assert.deepEqual(await request('textDocument/references', {...at(file, 0, 1), context: {includeDeclaration: true}}), [])
  const replacement = '(fn sum [] i32/T\n  1'
  const start = {line: 1, character: 0}
  await change(file, 2, {text: '; 😀\r\n'}, {text: replacement, range: {start, end: start}})
  const problem = await diagnostics(file, e => e.version === 2 && e.diagnostics.length === 1)
  const [action] = await request('textDocument/codeAction', {
    textDocument: id(file), range: problem.diagnostics[0].range, context: {diagnostics: problem.diagnostics}
  })
  assert.equal(action?.kind, 'quickfix')
  const fixed = action.edit.changes[id(file).uri][0].newText
  assert.equal(fixed, '; 😀\r\n' + replacement + ')')
  await change(file, 3, {text: fixed.replace('\n  1)', '\n1)')})
  const formatted = await request('textDocument/formatting', {textDocument: id(file), options: {tabSize: 2, insertSpaces: true}})
  assert.match(formatted[0].newText, /\n  1\)/)
  await diagnostics(file, e => e.version === 3 && !e.diagnostics.length)
  await change(file, 4, {text: '(fn sum [] i32/T\n1'})
  const unclear = await diagnostics(file, e => e.version === 4 && e.diagnostics.length === 1)
  assert.deepEqual(await request('textDocument/codeAction', {
    textDocument: id(file), range: unclear.diagnostics[0].range, context: {diagnostics: unclear.diagnostics}
  }), [])
})

test('half of a surrogate pair leaves a buffer usable', {timeout: 15000}, async t => {
  const file = 'half.dx'
  const source = '; \ud83d\n(fn sum [(x i32/T)] i32/T x)\n(test "sum" (= (sum 1) 1))\n'
  const {open, at, change, request, diagnostics, id} = await server(t, {[file]: ''})
  await open(file, source)
  await diagnostics(file, e => e.version === 1 && !e.diagnostics.length)
  assert.match(JSON.stringify(await request('textDocument/hover', at(file, 2, 16))), /i32\/T/)
  const symbols = await request('textDocument/documentSymbol', {textDocument: id(file)})
  assert.deepEqual(symbols.map(item => item.name), ['sum', '"sum"'])
  assert.equal((await request('textDocument/references', {...at(file, 1, 4), context: {includeDeclaration: true}})).length, 2)
  // The stand-in character alone must not produce an edit.
  assert.deepEqual(await request('textDocument/formatting',
    {textDocument: id(file), options: {tabSize: 2, insertSpaces: true}}), [])
  // A half outside a comment is an error at its own position.
  await change(file, 2, {text: '(fn a\ude00 [] i32/T 1)'})
  const {diagnostics: [problem]} = await diagnostics(file, e => e.version === 2)
  assert.deepEqual(problem.range.start, {line: 0, character: 4})
  assert.match(problem.message, /invalid declaration name/)
})

test('formatting and delimiter repair leave an incomplete character alone', {timeout: 15000}, async t => {
  const file = 'partial.dx'
  const {open, change, request, diagnostics, id} = await server(t, {[file]: ''})
  const head = '; \ud83d\r\n'
  const body = '(fn one [] i32/T\n  1'
  await open(file, head + body + ')')
  await change(file, 2, {text: head + body.replace('  1', '1)')})
  await diagnostics(file, e => e.version === 2 && !e.diagnostics.length)
  assert.deepEqual(await request('textDocument/formatting',
    {textDocument: id(file), options: {tabSize: 2, insertSpaces: true}}), [])
  await change(file, 3, {text: head + body})
  const result = await diagnostics(file, e => e.version === 3 && e.diagnostics.length === 1)
  assert.deepEqual(await request('textDocument/codeAction', {
    textDocument: id(file), range: result.diagnostics[0].range, context: {diagnostics: result.diagnostics}
  }), [])
})

test('one batch cannot insert between two halves it just joined', {timeout: 15000}, async t => {
  const file = 'joined.dx'
  const {open, change, request, diagnostics, id} = await server(t, {[file]: '(fn before [] i32/T 1)\n'})
  await open(file)
  await diagnostics(file, e => e.version === 1 && !e.diagnostics.length)
  const caret = {line: 0, character: 3}
  const range = {start: caret, end: caret}
  await change(file, 2, {text: '; \ud83d\n(fn after [] i32/T 1)\n'}, {range, text: '\ude00'}, {range, text: '!'})
  const symbols = await request('textDocument/documentSymbol', {textDocument: id(file)})
  assert.deepEqual(symbols.map(item => item.name), ['before'])
})

test('separate edits can insert the halves of a surrogate pair', {timeout: 15000}, async t => {
  const file = 'typed.dx'
  const body = '\n(fn one [] i32/T 1)\n'
  const {open, change, request, diagnostics, id} = await server(t, {[file]: ''})
  const insert = (line, character, text) => ({text, range: {start: {line, character}, end: {line, character}}})
  await open(file, '; ' + body)
  await change(file, 2, insert(0, 2, '\ud83d'))
  await change(file, 3, insert(0, 3, '\ude00'), insert(1, 0, ' '))
  await diagnostics(file, e => e.version === 3 && !e.diagnostics.length)
  const [formatted] = await request('textDocument/formatting',
    {textDocument: id(file), options: {tabSize: 2, insertSpaces: true}})
  assert.equal(formatted.newText, '; 😀' + body)
})

test('positions past a line or the document stop at its end', {timeout: 15000}, async t => {
  const {at, change, id, open, request} = await server(t, {
    'm.dx': '(fn one [] i32/T 1)\r\n(fn two [] i32/T (one))\r\n; 🙂 last'
  })
  await open('m.dx')
  const names = async () => (await request('textDocument/documentSymbol', {textDocument: id('m.dx')})).map(s => s.name)
  const replace = (start, end, text) => ({range: {start: {line: start[0], character: start[1]}, end: {line: end[0], character: end[1]}}, text})
  // A cursor past the end of the line sits after its last token, just like one at the end.
  for (const method of ['hover', 'definition', 'completion']) {
    assert.deepEqual(await request('textDocument/' + method, at('m.dx', 1, 999)), await request('textDocument/' + method, at('m.dx', 1, 23)))
  }
  assert.equal(await request('textDocument/hover', at('m.dx', 99, 0)), null)
  for (const [line, character] of [[-1, 0], [0, 1.5], [2 ** 32, 0], [1, 2 ** 32]]) {
    await assert.rejects(request('textDocument/hover', at('m.dx', line, character)), /Invalid dX editor position/)
  }
  // The second edit refers to the shorter first line and must keep the line break.
  await change('m.dx', 2, replace([0, 0], [0, 999], ' (fn uno [] i32/T 1)'), replace([0, 20], [0, 2147483647], ' ; done'))
  assert.deepEqual(await names(), ['uno', 'two'])
  const [edit] = await request('textDocument/formatting', {textDocument: id('m.dx'), options: {tabSize: 2, insertSpaces: true}})
  assert.match(edit.newText, /^\(fn uno \[\] i32\/T 1\) ; done\r?\n\(fn two/)
  // A client can replace the whole document without knowing its last line.
  await change('m.dx', 3, replace([0, 0], [999, 0], '; 🙂\n(fn three [] i32/T 3)'))
  assert.deepEqual(await names(), ['three'])
  // An edit that splits a character or runs backwards is still refused.
  await change('m.dx', 4, replace([0, 3], [0, 999], ''))
  await change('m.dx', 5, replace([1, 999], [0, 0], ''))
  assert.deepEqual(await names(), ['three'])
  // Reversed endpoints can both resolve to the same line end.
  await change('m.dx', 6, replace([1, 999], [1, 998], '\n(fn bad [] i32/T 1)'))
  await change('m.dx', 7, replace([1, 999], [1, 999], '\n(fn partial [] i32/T 1)'),
    replace([4, 0], [3, 0], '\n(fn worse [] i32/T 2)'))
  assert.deepEqual(await names(), ['three'])
  await change('m.dx', 8, replace([999, 0], [999, 0], '\n(fn four [] i32/T 4)'))
  assert.deepEqual(await names(), ['three', 'four'])
})

test('signature help follows imports, live declarations and label order in unfinished calls', async t => {
  const file = 'main.dx'
  const source = '(import price :as p)\r\n(fn run [] i32/T (p/charge "📦",'
  const inputs = {
    [file]: source,
    'price.dx': '; Counts cents.\r\n(export/fn charge [(key text/T) (units i32/T) (rate i32/T :default 5)] i32/T units)\r\n' +
      '(fn secret [(n i32/T)] i32/T n)'
  }
  const config = {textDocument: {signatureHelp: {signatureInformation: {parameterInformation: {labelOffsetSupport: true}}}}}
  const {open, request, capabilities, at, change} = await server(t, inputs, config)
  assert.deepEqual(capabilities.signatureHelpProvider.triggerCharacters, [' ', ','])
  await open(file)
  const hint = line => request('textDocument/signatureHelp', at(file, 1, line.length))
  const info = await hint(source.split('\r\n')[1])
  assert.equal(info.activeParameter, 1)
  assert.equal(info.activeSignature, 0)
  const [signature] = info.signatures
  assert.equal(signature.label, '(fn charge [(key text/T) (units i32/T) (rate i32/T :default 5)] i32/T)')
  assert.equal(signature.documentation, 'Counts cents.')
  assert.deepEqual(signature.parameters.map(({label}) => signature.label.slice(...label)),
    ['(key text/T)', '(units i32/T)', '(rate i32/T :default 5)'])
  let version = 1
  const edit = async tail => {
    const line = '(fn run [] i32/T ' + tail
    await change(file, ++version, {text: '(import price :as p)\r\n' + line})
    return hint(line)
  }
  assert.equal((await edit('(p/charge :rate ')).activeParameter, 2)
  assert.equal((await edit('(p/charge :units 4 :key ')).activeParameter, 0)
  assert.equal(await edit('(p/charge :units 4 :units '), null)
  assert.equal(await edit('(p/secret '), null)
  assert.equal(await edit('(p/charge 1 ; (p/charge '), null)
  await open('price.dx', '(export/fn charge [(amount i32/T)] i32/T amount)')
  const updated = await edit('(p/charge ')
  assert.equal(updated.signatures[0].label, '(fn charge [(amount i32/T)] i32/T)')
  await change('price.dx', 2, {text: '(fn charge [(amount i32/T)] i32/T amount)'})
  assert.equal(await hint('(fn run [] i32/T (p/charge '), null)
})

const labelKind = 'refactor.rewrite.dx.argumentLabels'

test('only the ordinary call inside a generated view offers writable labels', async t => {
  const file = 'main.dx'
  const body = '(fn g [] display/T (display/of (square 3)))'
  const source = ['(import std/display)', '(fn square [(x i32/T)] i32/T (* x x))', body].join('\n')
  const {open, id, request} = await server(t, {[file]: source}, renameClient, {inlayHints: {parameterNames: 'all'}})
  await open(file)
  const textDocument = id(file)
  const point = token => ({line: 2, character: body.indexOf(token)})
  const hints = await request('textDocument/inlayHint', {textDocument,
    range: {start: point('(fn'), end: {line: 2, character: body.length}}})
  assert.deepEqual(hints.map(h => [h.position, h.label]), [[point('3'), ':x']])
  const actions = token => request('textDocument/codeAction', {
    textDocument, range: {start: point(token), end: point(token)},
    context: {only: [labelKind], triggerKind: 1, diagnostics: []}
  })
  assert.deepEqual(await actions('display/of'), [])
  const [inner] = await actions('square')
  assert.deepEqual(inner.edit.documentChanges[0].edits, hints[0].textEdits)
})

test('one versioned action labels the selected call using the open signature', async t => {
  const file = 'cart.dx'
  const dep = 'price.dx'
  const declaration = name => '(export/fn charge [(base i32/T) (' + name +
    ' i32/T :default 0) (extra i32/T :default 1)] i32/T (+ base ' + name + '))'
  const use = '(test "📦" (= (p/charge 3 (p/charge 4) :extra 7) 7))'
  const stage = '(fn g [(x i32/T)] i32/T (|> x (p/charge x 5)))'
  const source = ['(import price :as p)', use, stage].join('\r\n')
  const {open, change, request, id, capabilities} = await server(t, {
    [file]: source, [dep]: declaration('tax')
  }, renameClient, {inlayHints: {parameterNames: 'none'}})
  assert.ok(capabilities.codeActionProvider.codeActionKinds.includes(labelKind))
  await open(file)
  await open(dep, declaration('rate'))
  const textDocument = id(file)
  const point = (token, line = 1) => ({line, character: (line === 1 ? use : stage).indexOf(token)})
  const outer = point('p/charge')
  const inner = point('(p/charge 4)')
  const actions = (start, only, end = start, triggerKind = 1) => request('textDocument/codeAction', {
    textDocument, range: {start, end}, context: {only, triggerKind, diagnostics: []}
  })
  const edit = (at, newText) => ({range: {start: at, end: at}, newText})
  const expected = (version, ...edits) => [{kind: labelKind, title: 'Add argument labels',
    edit: {documentChanges: [{textDocument: {...textDocument, version}, edits}]}}]
  const both = expected(1, edit(point('3'), ':base '), edit(inner, ':rate '))
  assert.deepEqual(await actions(outer), both)
  assert.deepEqual(await actions(outer, ['refactor.rewrite'], inner), both)
  assert.deepEqual(await actions(outer, ['quickfix']), [])
  assert.deepEqual(await actions(outer, ['source']), [])
  assert.deepEqual(await actions(outer, undefined, outer, 2), [])
  assert.deepEqual(await actions(inner, [labelKind]), expected(1, edit(point('4'), ':base ')))
  const pipe = point('p/charge', 2)
  assert.deepEqual(await actions(outer, ['refactor'], pipe), [])
  assert.deepEqual(await actions(pipe, ['refactor']), expected(1,
    edit(point('x 5', 2), ':rate '), edit(point('5', 2), ':extra ')))

  await change(dep, 2, {text: declaration('fee')})
  const [action] = await actions(outer)
  let written = use
  for (const edit of action.edit.documentChanges[0].edits.toReversed()) {
    const at = edit.range.start.character
    written = written.slice(0, at) + edit.newText + written.slice(at)
  }
  assert.equal(written, '(test "📦" (= (p/charge :base 3 :fee (p/charge 4) :extra 7) 7))')
  await change(file, 2, {text: source.replace(use, written)})
  assert.deepEqual(await actions(outer), [])
  assert.deepEqual(await actions(pipe), expected(2,
    edit(point('x 5', 2), ':fee '), edit(point('5', 2), ':extra ')))
  await change(file, 3, {text: source.replace('3', 'false')})
  assert.deepEqual(await actions(outer), [])
})

test('labeling an example uses its own imports and requires versioned edits', async t => {
  const file = 'cart.dx'
  const example = '; (test "📦" (= (p/charge :c 1 2) 2))'
  const source = ['; @example', '; ~~~dx', '; (import price :as p)', example,
    '; ~~~', '(fn idle [] unit/T ())'].join('\r\n')
  const inputs = {[file]: source, 'price.dx': '(export/fn charge [(a i32/T :default 0) (b i32/T :default 0) ' +
    '(c i32/T :default 0) (d i32/T :default 0)] i32/T d)'}
  const at = {line: 3, character: example.indexOf('charge')}
  const point = {line: 3, character: example.indexOf('2')}
  for (const capabilities of [{}, renameClient]) {
    const {open, id, request} = await server(t, inputs, capabilities)
    await open(file)
    const actions = await request('textDocument/codeAction', {textDocument: id(file), range: {start: at, end: at},
      context: {only: ['refactor'], diagnostics: []}})
    if (!capabilities.workspace) assert.deepEqual(actions, [])
    else assert.deepEqual(actions[0].edit.documentChanges, [{textDocument: {...id(file), version: 1},
      edits: [{range: {start: point, end: point}, newText: ':d '}]}])
  }
})

test('inlay hints name the checked slot and follow unsaved imports', {timeout: 12000}, async t => {
  const file = 'main.dx'
  const dep = 'price.dx'
  const declaration = last => '(export/fn charge [(a i32/T :default 0) (b i32/T :default 0) ' +
    '(c i32/T :default 0) (' + last + ' i32/T :default 0)] i32/T ' + last + ')'
  const proof = '(test "price 💡" (= (p/charge :c 1 2) 2))'
  const pipeline = '(fn total [(tax i32/T)] i32/T (|> 1 (p/charge tax :d 4)))'
  const source = ['(import price :as p)', proof, pipeline].join('\r\n')
  const {open, id, change, request, onRequest, notify, capabilities} = await server(t,
    {[file]: source, [dep]: declaration('d')}, {workspace: {inlayHint: {refreshSupport: true}}})
  assert.equal(capabilities.inlayHintProvider, true)
  const position = (line, character) => ({line, character})
  const start = position(1, proof.indexOf('2'))
  const end = position(1, start.character + 1)
  const hints = (from = position(0, 0), to = position(3, 0)) => request('textDocument/inlayHint', {
    textDocument: id(file), range: {start: from, end: to}
  })
  const refresh = () => new Promise(resolve => {
    const subscription = onRequest('workspace/inlayHint/refresh', () => {
      subscription.dispose()
      resolve()
      return null
    })
  })
  const configure = async parameterNames => {
    const ready = refresh()
    await notify('workspace/didChangeConfiguration', {settings: {dx: {inlayHints: {parameterNames}}}})
    await ready
  }
  await open(file)
  const [hint] = await hints()
  assert.deepEqual(hint, {label: ':d', kind: 2, paddingRight: true, position: start,
    textEdits: [{range: {start, end: start}, newText: ':d '}]})
  assert.deepEqual(await hints(start, end), [hint])
  assert.deepEqual(await hints(undefined, start), [])
  assert.deepEqual(await hints(end), [])
  await configure('all')
  assert.deepEqual((await hints()).map(h => [h.label, h.position]), [
    [':d', start], [':b', position(2, pipeline.indexOf('tax :d'))]
  ])
  const ready = refresh()
  await open(dep, '; unsaved\n' + declaration('fee'))
  await ready
  // The explicit :d in the pipeline is now invalid.
  assert.deepEqual(await hints(), [])
  await change(file, 2, {text: source.replace(':d 4', ':fee 4')})
  const [updated] = await hints(start, end)
  assert.equal(updated.label, ':fee')
  const edited = proof.slice(0, start.character) + updated.textEdits[0].newText + proof.slice(start.character)
  assert.ok(edited.includes('(p/charge :c 1 :fee 2)'))
  await change(file, 3, {text: source.replace(proof, edited).replace(':d 4', ':fee 4')})
  assert.deepEqual((await hints()).map(h => h.label), [':b'])
  await configure('none')
  assert.deepEqual(await hints(), [])
})

test('inlay hints keep ordinary calls when a marked example breaks and skip implicit and omitted inputs', async t => {
  const file = 'sample.dx'
  const example = '; (test "extra" (= (choose 3 4) 4))'
  const source = ['(import std/option :as o)', '; @example', '; ~~~dx', example, '; ~~~',
    '(fn (choose A) [(first A) (replacement (o/T A) :optional)] A (o/value-or replacement first))',
    '(fn f [] i32/T (|> (choose 1) ((choose i32/T) 2)))'].join('\n')
  const {open, change, notify, request, id} = await server(t, {[file]: source}, {},
    {inlayHints: {parameterNames: 'none'}})
  const hints = () => request('textDocument/inlayHint', {textDocument: id(file),
    range: {start: {line: 0, character: 0}, end: {line: 8, character: 0}}})
  await open(file)
  assert.deepEqual(await hints(), [])
  await notify('workspace/didChangeConfiguration', {settings: {dx: {inlayHints: {parameterNames: 'literals'}}}})
  const rows = async () => (await hints()).map(h => [h.position.line, h.label])
  const ordinary = [[6, ':first'], [6, ':replacement']]
  assert.deepEqual(await rows(), [[3, ':first'], [3, ':replacement'], ...ordinary])
  await change(file, 2, {text: source.replace(example, '; (test "broken" missing)')})
  assert.deepEqual(await rows(), ordinary)
})

test('signature help accounts for pipeline receivers and shows documentation for a named argument', async t => {
  const file = 'example.dx'
  const head = '(fn run [] unit/T '
  const prefix = head + '(|> (array/literal i32/T 1) (array/maybe-get '
  const text = '(import std/array)\n' + prefix + ':index 0))'
  const {open, at, request, change} = await server(t, {[file]: text})
  await open(file)
  const hint = line => request('textDocument/signatureHelp', at(file, 1, line.length))
  const stage = await hint(prefix)
  assert.equal(stage.activeParameter, 1)
  const named = await hint(prefix + ':index ')
  assert.equal(named.activeParameter, 1)
  const signature = named.signatures[0]
  assert.equal(signature.parameters[1].label, '(index i32/T)')
  assert.equal(signature.parameters[1].documentation, 'Zero-based position in `items`.')
  assert.ok(signature.documentation.includes('Looks up an element by index.'))
  assert.ok(!signature.documentation.includes('@param'))
  const shadow = head + '(let choose 0 (choose '
  await change(file, 2, {text: '(fn choose [(x i32/T)] i32/T x)\n' + shadow})
  assert.equal(await hint(shadow), null)
})

test('signature help supplies string labels inside marked examples and uses the innermost call', async t => {
  const file = 'label.dx'
  const prefix = '; (test "📦" (= (text/trim (text/slice-code-units " a " 1 '
  const inputs = {[file]: '; @example\r\n; ~~~dx\r\n; (import std/text)\r\n' + prefix + '2)) "a"))\r\n; ~~~\r\n(fn idle [] unit/T ())'}
  const {open, at, request} = await server(t, inputs)
  await open(file)
  const hint = (line, n) => request('textDocument/signatureHelp', at(file, line, n))
  const info = await hint(3, prefix.length)
  assert.equal(info.activeParameter, 2)
  assert.deepEqual(info.signatures[0].parameters.map(p => p.label), ['(s text/T)', '(start i32/T)', '(end i32/T)'])
  assert.equal((await hint(3, prefix.length + 2)).signatures[0].label, '(fn trim [(source text/T)] text/T)')
  assert.equal(await hint(0, 4), null)
})

test('argument label completion replaces the whole word and excludes slots used on either side', async t => {
  const file = 'main.dx'
  const first = '(import price :as p)\r\n'
  const head = '(fn run [] i32/T (|> "📦" (p/charge '
  const inputs = {
    [file]: first + head + ':',
    'price.dx': '; Counts cents.\r\n; @param units Number of units.\r\n' +
      '(export/fn charge [(key text/T) (units i32/T) (rate i32/T :default 5)] i32/T units)\r\n' +
      '(fn hidden [(secret i32/T)] i32/T secret)'
  }
  const {open, request, capabilities, at, change} = await server(t, inputs)
  assert.deepEqual(capabilities.completionProvider.triggerCharacters, ['/', ':'])
  await open(file)
  const select = n => request('textDocument/completion', at(file, 1, n))
  const labels = items => items.map(item => item.label)
  const initial = await select(head.length + 1)
  assert.deepEqual(labels(initial), [':units', ':rate'])
  assert.equal(initial[0].kind, 5)
  assert.equal(initial[0].detail, '(units i32/T)')
  assert.equal(initial[0].documentation, 'Number of units.')
  assert.equal(initial[1].detail, '(rate i32/T :default 5)')
  let version = 1
  const edit = async (line, n = line.length) => {
    await change(file, ++version, {text: first + line})
    return select(n)
  }
  const typo = head + ':unots 4 :rate 5)))'
  const middle = await edit(typo, head.length + 2)
  assert.deepEqual(labels(middle), [':units'])
  const {range, newText} = middle[0].textEdit
  assert.deepEqual(range, {start: {line: 1, character: head.length}, end: {line: 1, character: head.length + 6}})
  const fixed = typo.slice(0, range.start.character) + newText + typo.slice(range.end.character)
  assert.equal(fixed, head + ':units 4 :rate 5)))')
  assert.deepEqual(labels(await edit(fixed, head.length + 1)), [':units'])
  assert.deepEqual(labels(await edit(head + ':rate 2 :')), [':units'])
  assert.deepEqual(await edit(head + ':k'), [])
  assert.deepEqual(await edit(head + ':rate :'), [])
  assert.deepEqual(await edit(head + '; :'), [])
  assert.deepEqual(await edit(head + '"a :'), [])
  assert.deepEqual(await edit('(fn run [] i32/T (p/hidden :'), [])
  await open('price.dx', '(export/fn charge [(item text/T) (qty i32/T)] i32/T qty)')
  assert.deepEqual(labels(await edit(head + ':')), [':qty'])
  await change('price.dx', 2, {text: '(fn charge [(item text/T) (qty i32/T)] i32/T qty)'})
  assert.deepEqual(await select(head.length + 1), [])
})

test('argument label completion stays inside a marked example and uses its own imports', async t => {
  const file = 'guide.dx'
  const prefix = '; (test "📦" (= (text/slice-code-units "abc" :end 2 :'
  const inputs = {[file]: '; @example\r\n; ~~~dx\r\n; (import std/text)\r\n' + prefix + 'old 1) "b"))\r\n; ~~~\r\n(fn id [] unit/T ())'}
  const {open, at, request} = await server(t, inputs)
  await open(file)
  const list = await request('textDocument/completion', at(file, 3, prefix.length))
  assert.deepEqual(list.map(item => item.label), [':start'])
  assert.equal(list[0].textEdit.range.end.character, prefix.length + 3)
})

test('missing import fixes validate both providers against the unsaved caller', async t => {
  const file = 'main.dx'
  const dep = 'cli.dx'
  const source = '; @module\r\n; Logs a message. 🐾\r\n\r\n; Starts here.\r\n(fn main [] unit/T (cli/println "hello"))\r\n'
  const caps = {workspace: {workspaceEdit: {documentChanges: true}}}
  const {open, request, id, change, diagnostics, at} = await server(t, {
    [file]: '(fn main [] unit/T ())', [dep]: '(fn println [(s text/T)] unit/T ())'
  }, caps)
  const actions = (error, range = error.range, only = ['quickfix']) => request('textDocument/codeAction',
    {textDocument: id(file), range, context: {diagnostics: [error], only}})
  const next = async version => (await diagnostics(file, e => e.version === version)).diagnostics
  await open(file, source)
  const [error] = await next(1)
  assert.match(error.message, /unbound name 'cli\/println'/)
  assert.deepEqual((await actions(error)).map(a => a.title), ['Import std/cli'])
  await open(dep, '(export/fn println [(s text/T)] unit/T ())')
  const fixes = await actions(error)
  assert.deepEqual(fixes.map(a => a.title), ['Import cli', 'Import std/cli'])
  const pos = {line: 3, character: 0}
  for (const [i, target] of ['cli', 'std/cli'].entries()) {
    const edit = {range: {start: pos, end: pos}, newText: '(import ' + target + ')\r\n\r\n'}
    assert.deepEqual(fixes[i], {title: 'Import ' + target, kind: 'quickfix', diagnostics: [error],
      edit: {documentChanges: [{textDocument: {...id(file), version: 1}, edits: [edit]}]}})
  }
  assert.deepEqual(await actions({...error, message: 'old error'}), [])
  assert.deepEqual(await actions(error, {start: pos, end: pos}), [])
  assert.deepEqual(await actions(error, error.range, ['refactor']), [])
  await change(dep, 2, {text: '(export/fn println [(x i32/T)] unit/T ())'})
  const current = await actions(error)
  assert.deepEqual(current.map(a => a.title), ['Import std/cli'])
  const [edit] = current[0].edit.documentChanges[0].edits
  await change(file, 2, {range: edit.range, text: edit.newText})
  assert.deepEqual(await next(2), [])
  assert.deepEqual(await actions(error), [])
  const definition = await request('textDocument/definition', at(file, 6, 25))
  assert.equal(definition.uri, standard('cli.dx'))
})

test('missing import fixes need versioned edits and do not add a second name for a module', async t => {
  const file = 'main.dx'
  const source = '(fn main [] unit/T (cli/println "hello"))'
  const inspect = async (text, capabilities) => {
    const {open, request, id, diagnostics} = await server(t, {[file]: text}, capabilities)
    await open(file)
    const [error] = (await diagnostics(file, e => e.version === 1)).diagnostics
    assert.match(error.message, /unbound name 'cli\/println'/)
    return request('textDocument/codeAction', {
      textDocument: id(file), range: error.range, context: {diagnostics: [error], only: ['quickfix']}
    })
  }
  assert.deepEqual(await inspect(source, {}), [])
  assert.deepEqual(await inspect('(import std/cli :as c)\n' + source, {workspace: {workspaceEdit: {documentChanges: true}}}), [])
})

test('missing import completion names both sources and edits only the member and header', async t => {
  const file = 'main.dx'
  const source = '(import std/text) ; output 🐾\n\n(fn main [] unit/T (cli/priOld "hello"))\n'
  const {open, request, change, at, diagnostics, uri} = await server(t, {
    [file]: source,
    'cli.dx': '; Prints locally.\n(export/fn println [(s text/T)] unit/T ())\n(fn private [] unit/T ())'
  }, {textDocument: {completion: {completionItem: {labelDetailsSupport: true}}}})
  const line = source.split('\n')[2]
  const start = {line: 2, character: line.indexOf('priOld')}
  const end = {...start, character: start.character + 'priOld'.length}
  await open(file)
  const items = await request('textDocument/completion', at(file, 2, start.character + 3))
  const lines = items.filter(i => i.label === 'println')
  assert.deepEqual(lines.map(i => i.labelDetails.description), ['cli', 'std/cli'])
  assert.ok(!items.some(i => i.label === 'private'))
  assert.match(lines[0].documentation, /Prints locally/)
  const insert = {line: 0, character: source.indexOf('\n')}
  for (const [i, target] of ['cli', 'std/cli'].entries()) {
    assert.deepEqual(lines[i].textEdit, {newText: 'println', range: {start, end}})
    assert.deepEqual(lines[i].additionalTextEdits, [{newText: '\n(import ' + target + ')', range: {start: insert, end: insert}}])
  }
  const edits = [lines[0].textEdit, ...lines[0].additionalTextEdits]
  await change(file, 2, ...edits.map(edit => ({range: edit.range, text: edit.newText})))
  assert.deepEqual((await diagnostics(file, e => e.version === 2)).diagnostics, [])
  const result = await request('textDocument/definition', at(file, 3, start.character))
  assert.equal(result.uri, uri('cli.dx'))
})

test('missing import choices use live exposed paths and direct nicknames only', async t => {
  const file = 'shop/src/menu/order.dx'
  const dep = 'tax/src/band/rate.dx'
  const main = '(fn total [] i32/T (rate/cost 3))'
  const cost = '; Calculates a price.\n(export/fn cost [(n i32/T)] i32/T (+ n 1))'
  const caps = {workspace: {workspaceEdit: {documentChanges: true}},
    textDocument: {completion: {completionItem: {labelDetailsSupport: true}}}}
  const {request, open, change, diagnostics, at, id, uri} = await server(t, {
    'shop/lib.dx': '(library "shop" (source "src") (expose shelf/rate) ' +
      '(depend wholesale (path "../tax")) (depend bargain (path "../sale")))',
    [file]: main, 'shop/src/shelf/rate.dx': cost,
    'tax/lib.dx': '(library "tax" (source "src") (expose band/rate) (depend extra (path "../common")))',
    [dep]: cost, 'tax/src/hidden/rate.dx': cost,
    'common/lib.dx': '(library "common" (expose rate))', 'common/rate.dx': cost,
    'sale/lib.dx': '(library "sale" (expose rate))', 'sale/rate.dx': cost
  }, caps)
  await open(file)
  const [error] = (await diagnostics(file, e => e.version === 1)).diagnostics
  assert.match(error.message, /unbound name 'rate\/cost'/)
  const complete = () => request('textDocument/completion', at(file, 0, main.indexOf('cost') + 2))
  const fix = () => request('textDocument/codeAction', {textDocument: id(file),
    range: error.range, context: {diagnostics: [error], only: ['quickfix']}})
  const paths = ['bargain/rate', 'shelf/rate', 'wholesale/band/rate']
  const all = await complete()
  assert.deepEqual(all.map(i => i.labelDetails.description), paths)
  assert.deepEqual((await fix()).map(a => a.title), paths.map(p => 'Import ' + p))
  await open('sale/lib.dx', '(library "sale")')
  assert.deepEqual((await complete()).map(i => i.labelDetails.description), paths.slice(1))
  await open('shop/src/shelf/rate.dx', '(export/fn cost [(n text/T)] i32/T 1)')
  const actions = await fix()
  assert.deepEqual(actions.map(a => a.title), ['Import wholesale/band/rate'])
  const [edit] = actions[0].edit.documentChanges[0].edits
  assert.deepEqual(edit, all[2].additionalTextEdits[0])
  await change(file, 2, {range: edit.range, text: edit.newText})
  const def = await request('textDocument/definition', at(file, 2, main.indexOf('cost')))
  assert.equal(def.uri, uri(dep))
})

test('missing import completion reads the live project and respects explicit aliases and non-code', async t => {
  const file = 'shop/src/menu/order.dx'
  const dep = 'shop/src/price.dx'
  const source = '(fn cost [] i32/T (price/'
  const {open, request, change, at} = await server(t, {
    'shop/lib.dx': '(library "shop" (source "src"))',
    [dep]: '(export/fn stale [] i32/T 3)',
    'shop/src/empty.dx': '(fn secret [] i32/T 9)', [file]: source
  })
  await open(file)
  await open(dep, '(export/fn live [] i32/T 42)')
  const complete = (text, row = 0) => request('textDocument/completion', at(file, row, text.lastIndexOf('/') + 1))
  const items = await complete(source)
  assert.deepEqual(items.map(i => i.label), ['live'])
  assert.ok(!('labelDetails' in items[0]))
  assert.match(items[0].detail, /^\(import price\)/)
  assert.equal(items[0].additionalTextEdits[0].newText, '(import price)\n\n')
  const cli = '(fn main [] unit/T (cli/'
  await change(file, 2, {text: '(import empty :as cli)\n' + cli})
  assert.deepEqual(await complete(cli, 1), [])
  const example = '(fn f [] text/T "(cli/")'
  await change(file, 3, {text: example})
  assert.deepEqual(await complete(example), [])
  const comment = '; (cli/'
  await change(file, 4, {text: comment})
  assert.deepEqual(await complete(comment), [])
  await change(file, 5, {text: '(import std/cli :as output)\n' + cli})
  assert.deepEqual(await complete(cli, 1), [])
  const param = '(fn f [(value (price/'
  await change(file, 6, {text: param})
  assert.deepEqual(await complete(param), [])
})

test('completion respects visibility even while typing and links to bundled standard sources', {timeout: 15000}, async t => {
  const file = 'menu.dx'
  const {open, request, at, change} = await server(t, {
    [file]: '(import price :as p)\n(fn cost [] i32/T (p/',
    'price.dx': '(fn secret [] i32/T 42)\n(export/fn total [] i32/T (secret))'
  })
  await open(file)
  const items = await request('textDocument/completion', at(file, 1, 21))
  assert.deepEqual(items.map(item => item.label), ['total'])
  await change(file, 2, {text: '(import std/text)\n(fn f [(s text/T)] text/T (text/trim s))'})
  const target = await request('textDocument/definition', at(file, 1, 30))
  assert.equal(target.uri, standard('text.dx'))
  assert.ok(target.range.start.line > 0)
  const [trim] = await request('textDocument/prepareCallHierarchy', at(file, 1, 30))
  assert.equal(trim.uri, target.uri)
  const callers = await request('callHierarchy/incomingCalls', {item: trim})
  assert.deepEqual(callers.map(call => call.from.name), ['f'])
})

test('an installed standard declaration leads back to workspace callers', {timeout: 15000}, async t => {
  const {notify, request, uri} = await server(t, {
    'user.dx': '(import std/text)\n(fn clean [(s text/T)] text/T (text/trim s))',
    'other.dx': '(fn trim [] i32/T 0)\n(fn f [] i32/T (trim))'
  })
  const textDocument = {uri: standard('text.dx')}
  const text = await readFile(new URL(textDocument.uri), 'utf8')
  assert.match(text, /\(export\/fn trim /)
  assert.equal(await request('dx/standard', {path: 'user.dx'}), '')
  await notify('textDocument/didOpen', {textDocument: {...textDocument, version: 1, languageId: 'dx', text}})
  const line = text.split('\n').findIndex(row => row.startsWith('(export/fn trim '))
  const cursor = {textDocument, position: {line, character: 12}}
  const refs = await request('textDocument/references', {...cursor, context: {includeDeclaration: true}})
  assert.ok(refs.some(ref => ref.uri === uri('user.dx')))
  assert.ok(!refs.some(ref => ref.uri === uri('other.dx')))
  assert.equal(refs.filter(ref => ref.uri === textDocument.uri && ref.range.start.line === line).length, 1)
  const [trim] = await request('textDocument/prepareCallHierarchy', cursor)
  assert.ok((await request('callHierarchy/incomingCalls', {item: trim})).some(call => call.from.name === 'clean'))
})
