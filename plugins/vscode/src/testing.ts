import * as vscode from 'vscode'
import {LSPErrorCodes, ResponseError, type BaseLanguageClient} from 'vscode-languageclient'
import type {AffectedTests, ReleaseInput, TestCase} from './protocol'
import {followTests, runTests, selected, type ProgramWorker} from './test-run'

interface Suite {
  document?: vscode.TextDocument
  version?: number
  selection?: number
  parent: vscode.TestItem
  tests: {item: vscode.TestItem, test: TestCase}[]
}

function message(item: vscode.TestItem, text: string) {
  const result = new vscode.TestMessage(text)
  if (item.uri && item.range) result.location = new vscode.Location(item.uri, item.range)
  return result
}

function modified(error: unknown) {
  return error instanceof ResponseError && error.code === LSPErrorCodes.ContentModified
}

function stopped() {
  vscode.window.setStatusBarMessage('The affected dX tests changed. Select them again.', 6000)
}

async function pickTests(plan: AffectedTests, active: vscode.Uri) {
  const rows = plan.suites.flatMap(suite => {
    const path = vscode.workspace.asRelativePath(vscode.Uri.parse(suite.uri))
    return suite.tests.map(test => ({
      label: test.name.slice('dx.test:'.length), description: path + ':' + (test.range.start.line + 1),
      picked: true, test
    }))
  })
  const choice = await vscode.window.showQuickPick(rows, {
    canPickMany: true, matchOnDescription: true, title: 'Run dX tests affected by ' + vscode.workspace.asRelativePath(active)
  })
  return new Set<TestCase>(choice?.map(row => row.test))
}

/** Discovers open and explicitly requested tests and runs selections in isolated workers. */
export function testCommands(client: BaseLanguageClient, acquire: () => Promise<ReleaseInput>,
    worker: () => Promise<ProgramWorker>, watch: vscode.FileSystemWatcher, delivered: vscode.Event<vscode.Uri>) {
  const controller = vscode.tests.createTestController('dialect-x.dialect-x', 'dX')
  const suites = new Map<string, Suite>()
  const changes = new Map<string, ReturnType<typeof setTimeout>>()
  const invalidated = new vscode.EventEmitter<void>()
  const saved = new vscode.EventEmitter<vscode.Uri>()
  const active = new Set<vscode.CancellationTokenSource>()
  let generation = 0
  let disposed = false

  function clear(uri: string) {
    clearTimeout(changes.get(uri))
    changes.delete(uri)
  }

  function remove(uri: string) {
    clear(uri)
    suites.delete(uri)
    controller.items.delete(uri)
  }

  async function discover(document: vscode.TextDocument) {
    const uri = document.uri.toString()
    clear(uri)
    if (!vscode.workspace.isTrusted || document.languageId !== 'dx' || document.uri.scheme === 'dx-std') return
    const version = document.version
    const prior = suites.get(uri)
    if (prior?.document === document && prior.version === version) return prior
    let cases: TestCase[] = []
    try {
      if (document.getText().includes('test')) cases = await client.sendRequest('dx/testList', {uri, version})
    } catch (error) {
      if (disposed || document.isClosed || document.version !== version) return
      throw error
    }
    if (disposed || document.isClosed || document.version !== version) return
    if (!cases.length) {
      remove(uri)
      return
    }
    return install(document.uri, cases.map(test => ({test,
      range: new vscode.Range(document.positionAt(test.start), document.positionAt(test.end))
    })), document)
  }

  function install(file: vscode.Uri, cases: {test: TestCase, range: vscode.Range}[],
      document?: vscode.TextDocument, selection?: number): Suite {
    const uri = file.toString()
    const parent = controller.items.get(uri) ??
      controller.createTestItem(uri, vscode.workspace.asRelativePath(file), file)
    const tests = cases.map(({test, range}) => {
      const id = encodeURIComponent(test.name)
      const item = parent.children.get(id) ??
        controller.createTestItem(id, test.name.slice('dx.test:'.length), file)
      item.range = range
      return {item, test}
    })
    parent.children.replace(tests.map(t => t.item))
    if (!controller.items.get(uri)) controller.items.add(parent)
    const suite = {document, version: document?.version, selection: document ? undefined : selection, parent, tests}
    suites.set(uri, suite)
    return suite
  }

  // Closed suites are runnable only while the server still holds their selection.
  function invalidate() {
    generation++
    invalidated.fire()
    for (const [uri, suite] of suites) if (!suite.document) remove(uri)
  }

  function open(uri: string) {
    return vscode.workspace.textDocuments.find(doc => doc.languageId === 'dx' && doc.uri.toString() === uri)
  }

  function refresh(document: vscode.TextDocument) {
    void discover(document).catch(() => {
      // A subsequent edit or a manual refresh can retry interrupted discovery.
    })
  }

  async function execute(request: vscode.TestRunRequest, token?: vscode.CancellationToken,
      selection?: {id: number, suites: Suite[]}) {
    // A click in the gutter can arrive before the pending edit has been indexed.
    if (!selection) {
      for (const {document, version, parent, tests} of [...suites.values()]) {
        if (document && document.version !== version && tests.some(t => selected(request, parent, t.item))) {
          await discover(document)
        }
      }
    }
    const groups = selection?.suites ?? [...suites.values()]
      .filter(suite => !request.continuous || suite.document)
      .map(suite => ({...suite, tests: suite.tests.filter(t => selected(request, suite.parent, t.item))}))
      .filter(suite => suite.tests.length)
    const remaining = new Set(groups.flatMap(suite => suite.tests.map(t => t.item)))
    // Separate each pass in Test Results and use only current items after a declaration is repaired.
    const run = controller.createTestRun(request.continuous ?
      new vscode.TestRunRequest([...remaining], undefined, request.profile, true, true) : request)
    const result = {passed: 0, failed: 0, errored: 0, skipped: 0, firstError: undefined as string | undefined}
    const cancel = new vscode.CancellationTokenSource()
    const stop = () => cancel.cancel()
    const snapshot = selection !== undefined || groups.some(g => g.selection !== undefined)
    const listeners = [run.token.onCancellationRequested(stop), token?.onCancellationRequested(stop),
      snapshot ? invalidated.event(stop) : undefined,
      vscode.workspace.onDidChangeTextDocument(event => {
        if (event.contentChanges.length && event.document.languageId === 'dx') stop()
      }), vscode.workspace.onDidCloseTextDocument(document => {
        if (document.languageId === 'dx' && document.isDirty) stop()
        if (groups.some(g => g.document === document)) stop()
      }), watch.onDidCreate(stop), watch.onDidDelete(stop), watch.onDidChange(uri => {
        // Buffer edits cancel above, even when the editor also reports the save later.
        if (!open(uri.toString())) stop()
      })]
    for (const item of remaining) run.enqueued(item)
    const fail = (item: vscode.TestItem, error: unknown) => {
      if (!remaining.delete(item)) return
      const reason = error instanceof Error ? error.message : String(error)
      result.firstError ??= reason
      run.errored(item, message(item, reason))
      result.errored++
    }
    try {
      if (!remaining.size || token?.isCancellationRequested || run.token.isCancellationRequested ||
          cancel.token.isCancellationRequested) return result
      const compiler = await acquire()
      let loaded: number | undefined
      for (const {document, version, parent, selection: prior, tests} of groups) {
        if (cancel.token.isCancellationRequested) break
        if (document && (document.isClosed || document.version !== version)) continue
        try {
          const plan = selection?.id ?? prior
          const input = plan !== undefined && plan === loaded ? {version: compiler.version} : compiler
          const bytes = await client.sendRequest<Uint8Array<ArrayBuffer>>('dx/testModule', {
            ...input, uri: parent.id, ...(plan === undefined ? {documentVersion: version} : {selection: plan})
          }, cancel.token)
          if (plan !== undefined) loaded = plan
          if (cancel.token.isCancellationRequested) break
          const program = {bytes, selected: tests.map(t => t.test)}
          await runTests(await worker(), program, cancel.token, event => {
            const {item} = tests[event.index]
            if (event.type === 'started') return run.started(item)
            remaining.delete(item)
            if (event.error) {
              run.failed(item, message(item, event.error))
              result.failed++
            } else {
              run.passed(item)
              result.passed++
            }
          })
        } catch (error) {
          if (cancel.token.isCancellationRequested) break
          if (snapshot && modified(error)) {
            invalidate()
            stopped()
            break
          }
          for (const {item} of tests) fail(item, error)
        }
      }
    } catch (error) {
      // Dismissing the compiler download ends the watch instead of prompting again on each save.
      if (request.continuous && error instanceof vscode.CancellationError && !cancel.token.isCancellationRequested) throw error
      if (!cancel.token.isCancellationRequested && !(error instanceof vscode.CancellationError)) {
        for (const item of remaining) fail(item, error)
      }
    } finally {
      for (const item of remaining) {
        run.skipped(item)
        result.skipped++
      }
      for (const listener of listeners) listener?.dispose()
      cancel.dispose()
      run.end()
    }
    return result
  }

  async function affected(preview: boolean) {
    const doc = vscode.window.activeTextEditor?.document
    if (!doc || doc.languageId !== 'dx' || !vscode.workspace.isTrusted) return
    if (!vscode.workspace.getWorkspaceFolder(doc.uri)) {
      return vscode.window.showInformationMessage('Open a dX file in a workspace folder to find its tests.')
    }
    invalidate()
    const current = generation
    const uri = doc.uri.toString()
    const version = doc.version
    const stale = () => disposed || generation !== current || doc.isClosed || doc.version !== version
    const plan = await vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification, title: 'Finding affected dX tests', cancellable: true
    }, async (_, token) => {
      try {
        const inline = vscode.workspace.getConfiguration('dx.tests', doc.uri).get('includeInline', false)
        const result = await client.sendRequest<AffectedTests>('dx/affectedTests', {uri, version, inline}, token)
        if (!token.isCancellationRequested) return result
      } catch (error) {
        if (token.isCancellationRequested || error instanceof vscode.CancellationError) return
        if (modified(error) || stale()) return stopped()
        throw error
      }
    })
    if (!plan) return
    if (stale()) return stopped()
    if (!plan.suites.length) return vscode.window.showInformationMessage('No dX tests depend on this file.')
    const chosen = preview ? await pickTests(plan, doc.uri) : undefined
    if (chosen && !chosen.size) return
    if (stale()) return stopped()
    const groups = plan.suites.map(suite => {
      const cases = suite.tests.map(test => {
        const {start, end} = test.range
        return {test, range: new vscode.Range(start.line, start.character, end.line, end.character)}
      })
      const installed = install(vscode.Uri.parse(suite.uri), cases, open(suite.uri), plan.selection)
      if (!chosen) return installed
      return {...installed, tests: installed.tests.filter(row => chosen.has(row.test))}
    }).filter(suite => suite.tests.length)
    const items = groups.flatMap(suite => suite.tests.map(row => row.item))
    return execute(new vscode.TestRunRequest(items), undefined, {id: plan.selection, suites: groups})
  }

  async function runProfile(request: vscode.TestRunRequest, token: vscode.CancellationToken) {
    if (token.isCancellationRequested || !vscode.workspace.isTrusted) return
    if (!request.continuous) {
      await execute(request, token)
      return
    }
    const cancel = new vscode.CancellationTokenSource()
    const stop = token.onCancellationRequested(() => cancel.cancel())
    active.add(cancel)
    try {
      await followTests(request, cancel.token, saved.event, async () => {
        // An incomplete declaration can remove a suite entirely until the next save.
        await Promise.all(vscode.workspace.textDocuments.map(discover))
        if (!cancel.token.isCancellationRequested) await execute(request, cancel.token)
      })
    } catch (error) {
      if (!(error instanceof vscode.CancellationError)) throw error
    } finally {
      active.delete(cancel)
      stop.dispose()
      cancel.dispose()
    }
  }

  const scan = () => { for (const doc of vscode.workspace.textDocuments) refresh(doc) }
  controller.refreshHandler = async () => {
    invalidate()
    await Promise.all(vscode.workspace.textDocuments.map(discover))
  }
  scan()
  return [
    controller, invalidated, saved, {dispose() {
      disposed = true
      for (const repeat of active) repeat.cancel()
      for (const uri of changes.keys()) clear(uri)
    }},
    controller.createRunProfile('Run dX Tests', vscode.TestRunProfileKind.Run, runProfile, true, undefined, true),
    vscode.workspace.onDidGrantWorkspaceTrust(scan),
    vscode.workspace.onDidChangeWorkspaceFolders(invalidate),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('dx.tests.includeInline')) invalidate()
    }),
    vscode.workspace.onDidSaveTextDocument(doc => {
      if (doc.languageId === 'dx') saved.fire(doc.uri)
    }),
    // Invalidate selections immediately and rerun closed inputs only after the server notification.
    watch.onDidCreate(invalidate), watch.onDidDelete(invalidate),
    watch.onDidChange(uri => { if (!open(uri.toString())) invalidate() }),
    delivered(uri => { if (!open(uri.toString())) saved.fire(uri) }),
    vscode.workspace.onDidOpenTextDocument(doc => {
      if (doc.languageId === 'dx') invalidate()
      refresh(doc)
    }),
    vscode.workspace.onDidChangeTextDocument(event => {
      if (!event.contentChanges.length || event.document.languageId !== 'dx') return
      invalidate()
      const uri = event.document.uri.toString()
      clear(uri)
      changes.set(uri, setTimeout(() => refresh(event.document), 120))
    }),
    vscode.workspace.onDidCloseTextDocument(doc => {
      if (doc.languageId === 'dx') invalidate()
      remove(doc.uri.toString())
    }),
    vscode.commands.registerCommand('dx.testAffected', () => affected(false)),
    vscode.commands.registerCommand('dx.selectAffectedTests', () => affected(true)),
    vscode.commands.registerCommand('dx.test', async () => {
      const doc = vscode.window.activeTextEditor?.document
      if (!doc || !vscode.workspace.isTrusted) return
      const version = doc.version
      const suite = await discover(doc)
      if (doc.isClosed || version !== doc.version) return
      if (!suite) return vscode.window.showInformationMessage('No named dX tests found in this file.')
      return execute(new vscode.TestRunRequest([suite.parent]))
    })
  ]
}
