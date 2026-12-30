import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'
import {test} from 'node:test'
import {pathToFileURL} from 'node:url'
import {createMessageConnection, StreamMessageReader, StreamMessageWriter} from 'vscode-jsonrpc/node'

async function server(t, inputs) {
  const root = await mkdtemp(join(tmpdir(), 'dx lsp-'))
  const uri = file => pathToFileURL(join(root, file)).href
  for (const [name, source] of Object.entries(inputs)) {
    await mkdir(dirname(join(root, name)), {recursive: true})
    await writeFile(join(root, name), source, {flag: 'wx'})
  }
  const proc = spawn(process.execPath, ['dist/server.js', '--stdio'], {stdio: ['pipe', 'pipe', 'inherit']})
  const exit = once(proc, 'exit')
  const rpc = createMessageConnection(new StreamMessageReader(proc.stdout), new StreamMessageWriter(proc.stdin))
  const request = (method, params) => rpc.sendRequest(method, params)
  const notify = (method, params) => rpc.sendNotification(method, params)
  const events = []
  rpc.onNotification('textDocument/publishDiagnostics', event => events.push(event))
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
  const response = await request('initialize', {processId: null, capabilities: {}, rootUri: uri('')})
  assert.equal(response.capabilities.positionEncoding, 'utf-16')
  assert.equal(response.capabilities.textDocumentSync.change, 2)
  assert.equal(response.capabilities.callHierarchyProvider, true)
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
  return {at, change, diagnostics, id, notify, open, request, uri}
}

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
  assert.equal(target.uri, 'dx-std:/std/text.dx')
  assert.ok(target.range.start.line > 0)
  const [trim] = await request('textDocument/prepareCallHierarchy', at(file, 1, 30))
  assert.equal(trim.uri, target.uri)
  const callers = await request('callHierarchy/incomingCalls', {item: trim})
  assert.deepEqual(callers.map(call => call.from.name), ['f'])
})

test('a virtual standard declaration leads back to workspace callers', {timeout: 15000}, async t => {
  const {notify, request, uri} = await server(t, {
    'user.dx': '(import std/text)\n(fn clean [(s text/T)] text/T (text/trim s))',
    'other.dx': '(fn trim [] i32/T 0)\n(fn f [] i32/T (trim))'
  })
  const text = await readFile('../../std/text.dx', 'utf8')
  const textDocument = {uri: 'dx-std:/std/text.dx'}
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
