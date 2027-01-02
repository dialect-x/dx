import * as vscode from 'vscode'
import type {CommandResult} from '../src/command-program'
import {followTests, runCommand, runExpression, runTests, selected} from '../src/test-run'
import type {WorkspaceSummary} from '../src/protocol'

interface TestProfile {
  pinCompiler(): Promise<void>
  pinDefault(): Promise<void>
  clearPin(): Promise<void>
  controller: vscode.TestController
  profile: vscode.TestRunProfile
  completed: vscode.Event<Counts>
  expectChange(uri: vscode.Uri): void
  interruptScan(change?: () => Promise<void>, command?: string): Promise<void>
  selectTests(choose: (items: vscode.QuickPickItem[]) =>
    Promise<vscode.QuickPickItem[]> | vscode.QuickPickItem[] | undefined): Promise<Counts | undefined>
  runWithChange(uri: vscode.Uri): Promise<Counts>
  runFile(value?: string, beforeSubmit?: () => Thenable<void>): Promise<CommandResult | undefined>
  startProject(label?: string, name?: string, beforeSubmit?: () => Thenable<void>): Promise<string | undefined>
}

interface Counts {
  passed: number
  failed: number
  errored: number
  skipped: number
  beforeNotification?: string
}

// Check the exact UTF-16 ranges while the two other files are still closed.
async function checkGreeting(main: vscode.TextDocument) {
  await vscode.window.showTextDocument(main)
  const run = vscode.commands.executeCommand
  const offset = main.getText().indexOf('greeting/arguments')
  if (offset < 0) throw new Error('Missing greeting call')
  const at = main.positionAt(offset)
  const location = (uri: vscode.Uri, range: vscode.Range) => {
    const {start, end} = range
    return vscode.workspace.asRelativePath(uri) + ':' +
      [start.line, start.character, end.line, end.character].join(':')
  }
  const declaration = 'greet/greeting.dx:7:11:7:20'
  const uses = [
    'greet/main.dx:5:55:5:73',
    'greet/greeting.test.dx:5:36:5:54',
    'greet/greeting.test.dx:19:36:19:54'
  ]
  const compare = (actual: string[], expected: string[]) => {
    if (actual.sort().join('\n') !== expected.toSorted().join('\n')) {
      throw new Error('Unexpected greeting locations ' + JSON.stringify({actual, expected}))
    }
  }
  const items = await run<vscode.CallHierarchyItem[]>('vscode.prepareCallHierarchy', main.uri, at)
  if (items.length !== 1 || location(items[0].uri, items[0].selectionRange) !== declaration) {
    throw new Error('Wrong greeting definition')
  }
  let references: vscode.Location[] = []
  for (let i = 0; i < 3; i++) {
    const start = performance.now()
    const calls = await run<vscode.CallHierarchyIncomingCall[]>('vscode.provideIncomingCalls', items[0])
    const middle = performance.now()
    references = await run<vscode.Location[]>('vscode.executeReferenceProvider', main.uri, at)
    const end = performance.now()
    compare(calls.flatMap(call => call.fromRanges.map(range => location(call.from.uri, range))), uses)
    compare(references.map(ref => location(ref.uri, ref.range)), [declaration, ...uses])
    console.log('dX greet search %d, callers %s ms, references %s ms', i + 1,
      (middle - start).toFixed(1), (end - middle).toFixed(1))
  }
  await run('dx.build')
  const root = vscode.workspace.workspaceFolders![0].uri
  const project = vscode.Uri.joinPath(root, 'greet')
  const file = (name: string) => vscode.Uri.joinPath(project, name)
  await vscode.workspace.fs.rename(file('main.wasm'), file('before.wasm'))

  // Ask for the same rename with both the declaration and tests still closed.
  const preview = await run<vscode.WorkspaceEdit>('vscode.executeDocumentRenameProvider', main.uri, at, 'parser')
  const report = async (name: string) =>
    JSON.parse(new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(root, name))))
  const plan = await report('rename.json')
  const found = await report('references.json')
  if (found.name !== plan.original || found.definition !== plan.definition ||
      JSON.stringify(found.files) !== JSON.stringify(plan.files)) {
    throw new Error('CLI references and rename disagree')
  }
  const files: {path: string, spans: [number, number][]}[] = plan.files
  if (plan.original !== 'arguments' || plan.replacement !== 'parser' || !plan.implicitWasmExport ||
      files.map(f => f.path).join() !== 'greeting.dx,greeting.test.dx,main.dx' ||
      files.map(f => f.spans.length).join() !== '1,2,1' || preview?.size !== files.length) {
    throw new Error('Unexpected project rename ' + JSON.stringify(plan))
  }
  const accepted = new vscode.WorkspaceEdit()
  const documents = []
  for (const {path, spans} of files) {
    const doc = await vscode.workspace.openTextDocument(file(path))
    // Editor ranges include the qualifier while both CLI commands report the member span.
    const hits = references.filter(ref => ref.uri.toString() === doc.uri.toString()).map(ref => {
      const end = doc.offsetAt(ref.range.end)
      return [end - found.name.length, end]
    }).sort((a, b) => a[0] - b[0])
    if (JSON.stringify(hits) !== JSON.stringify(spans)) throw new Error('References disagree with CLI for ' + path)
    const edits = preview.get(doc.uri)
    const offsets = edits.map(({range, newText}) => {
      if (doc.getText(range) !== plan.original || newText !== plan.replacement) {
        throw new Error('Incorrect replacement in ' + path)
      }
      return [doc.offsetAt(range.start), doc.offsetAt(range.end)]
    }).sort((a, b) => a[0] - b[0])
    if (JSON.stringify(offsets) !== JSON.stringify(spans)) throw new Error('Rename disagrees with CLI for ' + path)
    accepted.set(doc.uri, edits)
    const expected = spans.reduceRight((text, [start, end]) =>
      text.slice(0, start) + plan.replacement + text.slice(end), doc.getText())
    documents.push({doc, expected})
  }
  if (!await vscode.workspace.applyEdit(accepted)) throw new Error('Could not apply the greeting rename')
  for (const {doc, expected} of documents) {
    if (doc.getText() !== expected || !await doc.save()) throw new Error('Incorrect renamed source ' + doc.fileName)
  }
  await vscode.window.showTextDocument(main)
  await run('dx.build')
  console.log('dX applied the four CLI edits across the greeting project')
}

async function interruptPreview(command: boolean, when: 'during' | 'timeout') {
  const source = new vscode.CancellationTokenSource()
  let stopped = 0
  let late: (() => void) | undefined
  const worker: import('../src/test-run').ProgramWorker = {
    start(_input, send) { late = () => send({type: 'value', display: 'late'}) },
    dispose() { stopped++ }
  }
  const result = command ? runCommand(worker, {args: [], bytes: new Uint8Array()}, source.token, 25) :
    runExpression(worker, {wasm: '', shape: 'i32/T', type: 'i32/T', limit: 16}, source.token, 25)
  if (when === 'during') source.cancel()
  const error = await result.then(() => undefined, reason => reason)
  source.dispose()
  late?.()
  const label = command ? 'command' : 'expression'
  if (stopped !== 1 || (when === 'timeout' ? !error?.message.includes(label + ' timed out') :
      !(error instanceof vscode.CancellationError))) throw new Error(label + ' worker outlived ' + when)
}

async function interrupt(when: 'before' | 'during' | 'timeout') {
  const cancel = new vscode.CancellationTokenSource()
  if (when === 'before') cancel.cancel()
  let starts = 0
  let disposals = 0
  let progress = 0
  let late: (() => void) | undefined
  const pending = runTests({
    start(_program, send) {
      starts++
      late = () => send({type: 'result', index: 0})
      send({type: 'started', index: 0})
    },
    dispose() { disposals++ }
  }, {bytes: new Uint8Array(), selected: []}, cancel.token, () => { progress++ }, 25)
  if (when === 'during') cancel.cancel()
  const error = await pending.then(() => undefined, reason => reason)
  cancel.dispose()
  late?.()
  const expected = when === 'before' ? 0 : 1
  if (starts !== expected || progress !== expected || disposals !== 1 ||
      (when === 'timeout' ? !error?.message.includes('timed out') : !(error instanceof vscode.CancellationError))) {
    throw new Error('Unexpected worker state for ' + when)
  }
}

// A continuous request can outlive the items that were visible when it started.
async function checkContinuous(controller: vscode.TestController, group: vscode.TestItem, item: vscode.TestItem,
    profile: vscode.TestRunProfile) {
  const uri = group.uri!
  const other = vscode.Uri.joinPath(uri, '..', 'unrelated.test.dx')
  const replacement = controller.createTestItem(group.id, group.label, uri)
  const same = controller.createTestItem(item.id, item.label, uri)
  const sibling = controller.createTestItem(other.toString(), other.path, other)
  const duplicate = controller.createTestItem(item.id, item.label, other)
  const skip = new vscode.TestRunRequest(undefined, [item], profile, true)
  const only = new vscode.TestRunRequest([item], undefined, profile, true)
  const none = new vscode.TestRunRequest([], undefined, profile, true)
  if (selected(skip, replacement, same) || !selected(skip, sibling, duplicate) ||
      !selected(only, replacement, same) || selected(only, sibling, duplicate) || selected(none, replacement, same)) {
    throw new Error('A recreated selection confused tests with the same name')
  }

  const token = new vscode.CancellationTokenSource()
  const saves = new vscode.EventEmitter<vscode.Uri>()
  let calls = 0
  let busy = false
  try {
    const operation = followTests(only, token.token, saves.event, async () => {
      if (busy || ++calls > 2) throw new Error('Overlapping or duplicate test runs')
      busy = true
      if (calls === 1) {
        saves.fire(uri)
        saves.fire(other)
        await Promise.resolve()
      } else {
        saves.fire(vscode.Uri.parse('untitled:other'))
      }
      busy = false
    })
    // Let both passes drain their microtasks before stopping the idle listener.
    await new Promise(resolve => setTimeout(resolve, 0))
    token.cancel()
    await operation
    saves.fire(uri)
    await followTests(only, token.token, saves.event, async () => calls++)
    if (calls !== 2) throw new Error('The save burst or cancellation lost its boundary')
  } finally {
    token.dispose()
    saves.dispose()
  }
}

/** Exercises the extension command with a private install, an unsaved fix and a changed dependency. */
export async function run() {
  console.log('dX editor test host', typeof process === 'undefined' ? 'web' : 'node')
  await interrupt('before')
  await interrupt('during')
  await interrupt('timeout')
  for (const command of [false, true]) {
    await interruptPreview(command, 'during')
    await interruptPreview(command, 'timeout')
  }
  const root = vscode.workspace.workspaceFolders![0].uri
  const open = (path: string) => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, path))
  const suite = await open('price.test.dx')
  await vscode.window.showTextDocument(suite)
  const {controller, profile, completed, expectChange, interruptScan, runWithChange, selectTests, startProject, runFile,
    pinCompiler, pinDefault, clearPin} =
    await vscode.extensions.getExtension<TestProfile>('dialect-x.dialect-x')!.activate()
  await pinCompiler()
  console.log('dX selected an offline archive in a fresh profile')
  const expect = async (passed: number, failed: number, command = 'dx.test') => {
    const counts = await vscode.commands.executeCommand<Counts>(command)
    if (counts?.passed !== passed || counts.failed !== failed || counts.errored || counts.skipped) {
      throw new Error('Unexpected Test Explorer result ' + JSON.stringify(counts))
    }
  }
  const change = async (doc: vscode.TextDocument, before: string, after: string) => {
    const at = doc.getText().indexOf(before)
    if (at < 0) throw new Error('Missing test input ' + before)
    const patch = new vscode.WorkspaceEdit()
    patch.replace(doc.uri, new vscode.Range(doc.positionAt(at), doc.positionAt(at + before.length)), after)
    if (!await vscode.workspace.applyEdit(patch)) throw new Error('Could not edit the test input')
  }
  await expect(1, 1)
  const group = controller.items.get(suite.uri.toString())!
  const price = group.children.get(encodeURIComponent('dx.test:price'))!
  const valid = group.children.get(encodeURIComponent('dx.test:valid'))!
  if (suite.getText(price.range) !== '(= (price/cost) 99)') throw new Error('Incorrect test expression')
  if (suite.getText(valid.range) !== '(>= seed 0)') throw new Error('Incorrect example expression')
  const include = (request: vscode.TestRunRequest) =>
    [price, valid].filter(item => selected(request, group, item)).map(item => item.label).join(',')
  if (include(new vscode.TestRunRequest()) !== 'price,valid' ||
      include(new vscode.TestRunRequest([group], [price])) !== 'valid' ||
      include(new vscode.TestRunRequest([price])) !== 'price' ||
      include(new vscode.TestRunRequest([valid], [group])) !== '') throw new Error('Incorrect test selection')
  await checkContinuous(controller, group, price, profile)
  await change(suite, '99', '10')
  const saved = await runWithChange(suite.uri)
  if (saved.passed !== 2) throw new Error('A delayed save cancelled the test run')
  const changed = await runWithChange(vscode.Uri.joinPath(root, 'price.dx'))
  if (changed.skipped !== 2) throw new Error('A closed dependency change did not cancel the test run')
  const dependency = await open('price.dx')
  await change(dependency, '10', '11')
  await expect(1, 1)
  await interruptScan()
  await interruptScan(async () => {
    await change(dependency, 'i32/T 11', 'bool/T true')
    await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', dependency.uri)
  })
  const scan = () => vscode.commands.executeCommand<WorkspaceSummary>('dx.checkWorkspace')
  const broken = await scan()
  if (broken?.checked !== 15 || broken.errors !== 3 || broken.skipped) {
    throw new Error('Unexpected workspace after interrupted scans ' + JSON.stringify(broken))
  }
  await change(dependency, 'bool/T true', 'i32/T 11')
  const repaired = await scan()
  if (repaired?.checked !== 15 || repaired.errors) throw new Error('Workspace did not recover after the edit')
  console.log('dX cancelled a workspace check, interrupted another with an edit and verified all fifteen files')
  const affected = 'dx.testAffected'
  await vscode.window.showTextDocument(dependency)
  await expect(1, 1, affected)
  if (!suite.isDirty || !dependency.isDirty) throw new Error('Tests saved a source buffer')

  const flag = await open('impact/flag.dx')
  await vscode.window.showTextDocument(flag)
  await interruptScan(undefined, affected)
  await interruptScan(async () => {
    await change(flag, 'false', 'true')
    await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', flag.uri)
  }, affected)
  const closed = (file: string) => controller.items.get(vscode.Uri.joinPath(root, 'impact', file).toString())
  if (await selectTests(() => undefined) !== undefined || closed('a.test.dx')) throw new Error('Cancelled picker ran tests')
  async function compareChoices(file: string, items: vscode.QuickPickItem[]) {
    const listing = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(root, file))
    const expected = new TextDecoder().decode(listing).trimEnd().split('\n').map(line => line.replace(/:\d+ /, ' '))
    const names = items.map(item => item.description + ' ' + item.label)
    if (names.length !== expected.length || names.some((name, i) => name !== expected[i])) {
      throw new Error('Test choices differ from the CLI ' + JSON.stringify({names, expected}))
    }
  }
  const result = await selectTests(async items => {
    await compareChoices('impact.txt', items)
    return [items[2]]
  })
  if (result?.passed || result?.failed !== 1 || result.errored || result.skipped) {
    throw new Error('A single duplicate name did not select one case ' + JSON.stringify(result))
  }
  await expect(2, 1, affected)
  const range = closed('a.test.dx')?.children.get(encodeURIComponent('dx.test:open 🐾'))?.range
  const example = closed('b.test.dx')?.children.get(encodeURIComponent('dx.test:same'))?.range
  if (!range?.isEqual(new vscode.Range(2, 16, 2, 32)) ||
      !example?.isEqual(new vscode.Range(4, 15, 4, 45)) || closed('other.test.dx')) {
    throw new Error('Unexpected closed test items ' + JSON.stringify({range, example}))
  }
  if (!flag.isDirty || vscode.workspace.textDocuments.some(doc => doc.uri.path.includes('/impact/') && doc !== flag)) {
    throw new Error('Affected tests saved the input or opened a caller')
  }
  const setting = () => vscode.workspace.getConfiguration('dx.tests', flag.uri)
  if (setting().get('includeInline') !== false || closed('bridge.dx')) throw new Error('Inline discovery must be opt-in')
  // The configuration notification can arrive after the settings write resolves.
  async function configureInline(value?: boolean) {
    let listener: vscode.Disposable | undefined
    const changed = new Promise<void>(resolve => {
      listener = vscode.workspace.onDidChangeConfiguration(event => {
        if (event.affectsConfiguration('dx.tests.includeInline', flag.uri)) resolve()
      })
    })
    try {
      await setting().update('includeInline', value, vscode.ConfigurationTarget.Workspace)
      await changed
      if (setting().get('includeInline') !== (value ?? false)) throw new Error('Unexpected inline test setting')
    } finally {
      listener?.dispose()
    }
  }
  await configureInline(true)
  try {
    const embedded = await selectTests(async items => {
      await compareChoices('inline.txt', items)
      return items.filter(item => item.description?.startsWith('impact/bridge.dx:'))
    })
    if (embedded?.passed !== 1 || embedded.failed !== 1 || embedded.errored || embedded.skipped) {
      throw new Error('Unexpected inline results ' + JSON.stringify(embedded))
    }
    await expect(3, 2, affected)
    if (closed('bridge.dx')?.children.size !== 2) throw new Error('Missing inline test items')
  } finally {
    await configureInline()
  }
  if (closed('bridge.dx')) throw new Error('Inline tests survived a configuration change')
  console.log('dX selected inline tests in a closed module and reset the selection when disabled')
  const stale = await selectTests(async items => {
    await change(flag, 'true', 'false')
    return items
  })
  if (stale !== undefined || closed('a.test.dx') || closed('b.test.dx')) throw new Error('Stale test selection survived')
  await expect(1, 2, affected)
  console.log('dX selected closed tests, cancelled discovery and stopped a stale preview')
  await checkGreeting(await open('greet/main.dx'))
  const greetings = await open('greet/greeting.test.dx')
  await vscode.window.showTextDocument(greetings)
  await change(greetings, 'Hello, world!', 'HELLO, world!')
  await expect(3, 1)
  await change(greetings, 'HELLO, world!', 'Hello, world!')
  await expect(4, 0)
  const source = new vscode.CancellationTokenSource()
  let watching: Promise<void> | undefined
  const update = async (passed: number, failed: number, action: () => Promise<void>) => {
    let listener: vscode.Disposable | undefined
    let timeout: ReturnType<typeof setTimeout> | undefined
    const next = new Promise<Counts>((resolve, reject) => {
      listener = completed(resolve)
      timeout = setTimeout(() => reject(new Error('No continuous result after a save')), 30000)
    })
    try {
      await action()
      const result = await next
      if (result.beforeNotification) throw new Error('Continuous tests started before sending ' + result.beforeNotification)
      if (result.passed !== passed || result.failed !== failed || result.skipped || result.errored) {
        throw new Error('Unexpected continuous result ' + JSON.stringify(result))
      }
    } finally {
      clearTimeout(timeout)
      listener?.dispose()
    }
  }
  const save = async (doc: vscode.TextDocument, before: string, after: string) => {
    await change(doc, before, after)
    if (!await doc.save()) throw new Error('Could not save ' + doc.fileName)
  }
  try {
    const request = new vscode.TestRunRequest([group], [valid], profile, true)
    await update(0, 1, async () => { watching = Promise.resolve(profile.runHandler(request, source.token)) })
    await update(1, 0, () => save(dependency, 'i32/T 11', 'i32/T 10'))
    await update(0, 0, () => save(suite, '(import price)', '(import price'))
    if (controller.items.get(suite.uri.toString())) throw new Error('A broken suite left stale items')
    await update(1, 0, () => save(suite, '(import price', '(import price)'))
    if (controller.items.get(suite.uri.toString()) === group) throw new Error('Expected new test items after the repair')
    await update(0, 1, () => save(dependency, 'i32/T 10', 'i32/T 11'))
    await update(0, 1, () => save(suite, '(import price)', '(import tax :as price)'))
    const tax = vscode.Uri.joinPath(root, 'tax.dx')
    if (vscode.workspace.textDocuments.some(doc => doc.uri.toString() === tax.toString())) {
      throw new Error('Expected a closed dependency')
    }
    const write = (uri: vscode.Uri, contents: string) => async () => {
      expectChange(uri)
      await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(contents))
    }
    await update(1, 0, write(tax, [
      '(import "base.json" :as base)',
      '(import "rates.csv" :as rates)',
      '(import std/text)',
      '(export/fn cost [] i32/T',
      '  (if (text/= (immutable-array/get (rates/code) 0) "local") (base/cost) 10))'
    ].join('\n')))
    const base = vscode.Uri.joinPath(root, 'base.json')
    const rates = vscode.Uri.joinPath(root, 'rates.csv')
    await update(0, 1, write(base, '{"cost":11}\n'))
    await update(1, 0, write(rates, 'code\ntrade\n'))
    await update(0, 1, write(rates, 'code\nlocal\n'))
    await update(1, 0, write(base, '{"cost":10}\n'))
    console.log('dX continuous testing reloaded closed JSON and CSV dependencies')
  } finally {
    source.cancel()
    await watching
    source.dispose()
  }
  console.log('dX continuous testing followed a saved dependency and kept exclusions after a repair')
  await change(suite, 'valid', 'price')
  const refresh = new vscode.CancellationTokenSource()
  try {
    await controller.refreshHandler!(refresh.token)
  } finally {
    refresh.dispose()
  }
  if (controller.items.get(suite.uri.toString())) throw new Error('Duplicate names left stale test items')
  console.log('dX Test Explorer passed the four greet project tests')
  const entries = async () => (await vscode.workspace.fs.readDirectory(root)).map(([name]) => name).sort().join()
  const before = await entries()
  if (await startProject() || await startProject('Library') || await entries() !== before) {
    throw new Error('Cancelling a project prompt changed the workspace')
  }
  const occupied = vscode.Uri.joinPath(root, 'occupied')
  const conflict = await startProject('Command', 'occupied', () => vscode.workspace.fs.createDirectory(occupied))
  if (!conflict || (await vscode.workspace.fs.readDirectory(occupied)).length) {
    throw new Error('A folder created during the prompt should survive unchanged')
  }
  for (const [label, name, file] of [['Command', 'postcard', 'main.dx'], ['Library', 'labels', 'greeting.dx']]) {
    const error = await startProject(label, name)
    if (error) throw new Error(error)
    const target = vscode.Uri.joinPath(root, name, file)
    if (vscode.window.activeTextEditor?.document.uri.toString() !== target.toString()) {
      throw new Error('Expected to open ' + target.path)
    }
    await vscode.window.showTextDocument(await open(name + '/greeting.test.dx'))
    await expect(1, 0)
  }
  const postcard = await open('postcard/main.dx')
  await vscode.window.showTextDocument(postcard)
  if (await runFile() !== undefined) throw new Error('Ran a command after dismissing its prompt')
  const greeting = async (args: string, expected: string) => {
    const reply = await runFile(args)
    if (!reply || reply.status || reply.stderr || reply.stdout !== expected + '\n') {
      throw new Error('Unexpected command result ' + JSON.stringify(reply))
    }
  }
  await greeting('', 'Hello, world!')
  await greeting('Ada & Lin 🐾', 'Hello, Ada & Lin 🐾!')
  const bad = await runFile('--unknown')
  if (bad?.status !== 2 || bad.stdout || !bad.stderr.includes("unknown option '--unknown'")) {
    throw new Error('Missing command diagnostic or exit status ' + JSON.stringify(bad))
  }
  const local = await open('postcard/greeting.dx')
  await change(local, 'Hello, ', 'Welcome, ')
  await greeting('["café 🐾"]', 'Welcome, café 🐾!')
  if (!local.isDirty) throw new Error('Running a command saved its dependency')
  const outdated = await runFile('', () => change(postcard, 'world', 'earth')).then(() => '', error => error.message)
  if (!outdated.includes('active file changed')) throw new Error('The runner accepted a stale entry')
  await greeting('', 'Welcome, earth!')
  console.log('dX ran literal and JSON arguments, kept a failure status and followed two unsaved edits')
  if ((await entries()).includes('.dx-new-')) throw new Error('A staged project was left behind')
  console.log('dX created and tested a command and a library and preserved an intervening folder')
  await pinDefault()
  await greeting('', 'Welcome, earth!')
  await clearPin()
  console.log('dX ran with the workspace copy after deleting the default and cleared both pins')
  console.log('dX Test Explorer reported a failure, an unsaved fix and a changed dependency')
}
