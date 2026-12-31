import * as vscode from 'vscode'
import type {BaseLanguageClient} from 'vscode-languageclient'
import type {ReleaseInput, TestCase} from './protocol'
import {runTests, selected, type TestWorker} from './test-run'

interface Suite {
  document: vscode.TextDocument
  version: number
  parent: vscode.TestItem
  tests: {item: vscode.TestItem, test: TestCase}[]
}

function message(item: vscode.TestItem, text: string) {
  const result = new vscode.TestMessage(text)
  if (item.uri && item.range) result.location = new vscode.Location(item.uri, item.range)
  return result
}

/** Discovers named tests in open editors and runs explicit selections in isolated workers. */
export function testCommands(client: BaseLanguageClient, acquire: () => Promise<ReleaseInput>,
    worker: () => Promise<TestWorker>, watch: vscode.FileSystemWatcher) {
  const controller = vscode.tests.createTestController('dialect-x.dialect-x', 'dX')
  const suites = new Map<string, Suite>()
  const changes = new Map<string, ReturnType<typeof setTimeout>>()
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
    const parent = controller.items.get(uri) ??
      controller.createTestItem(uri, vscode.workspace.asRelativePath(document.uri), document.uri)
    const tests = cases.map(test => {
      const id = encodeURIComponent(test.name)
      const item = parent.children.get(id) ??
        controller.createTestItem(id, test.name.slice('dx.test:'.length), document.uri)
      item.range = new vscode.Range(document.positionAt(test.start), document.positionAt(test.end))
      return {item, test}
    })
    parent.children.replace(tests.map(t => t.item))
    if (!controller.items.get(uri)) controller.items.add(parent)
    const suite = {document, version, parent, tests}
    suites.set(uri, suite)
    return suite
  }

  function refresh(document: vscode.TextDocument) {
    void discover(document).catch(() => {
      // A subsequent edit or a manual refresh can retry interrupted discovery.
    })
  }

  async function execute(request: vscode.TestRunRequest, token?: vscode.CancellationToken) {
    // A click in the gutter can arrive before the pending edit has been indexed.
    for (const {document, version, parent, tests} of [...suites.values()]) {
      if (document.version !== version && tests.some(t => selected(request, parent, t.item))) await discover(document)
    }
    const groups = [...suites.values()].map(suite => ({
      ...suite, tests: suite.tests.filter(t => selected(request, suite.parent, t.item))
    })).filter(suite => suite.tests.length)
    const run = controller.createTestRun(request)
    const remaining = new Set(groups.flatMap(suite => suite.tests.map(t => t.item)))
    const result = {passed: 0, failed: 0, errored: 0, skipped: 0, firstError: undefined as string | undefined}
    const cancel = new vscode.CancellationTokenSource()
    const stop = () => cancel.cancel()
    const listeners = [run.token.onCancellationRequested(stop), token?.onCancellationRequested(stop),
      vscode.workspace.onDidChangeTextDocument(event => {
        if (event.contentChanges.length && event.document.languageId === 'dx') stop()
      }), vscode.workspace.onDidCloseTextDocument(document => {
        if (document.languageId === 'dx' && document.isDirty) stop()
        if (groups.some(g => g.document === document)) stop()
      }), watch.onDidCreate(stop), watch.onDidDelete(stop), watch.onDidChange(uri => {
        // Buffer edits cancel above, even when the editor also reports the save later.
        const changed = uri.toString()
        if (!vscode.workspace.textDocuments.some(doc => doc.languageId === 'dx' && doc.uri.toString() === changed)) stop()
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
      if (!remaining.size || token?.isCancellationRequested || run.token.isCancellationRequested) return result
      const compiler = await acquire()
      for (const {document, version, tests} of groups) {
        if (cancel.token.isCancellationRequested) break
        if (document.isClosed || document.version !== version) continue
        try {
          const bytes = await client.sendRequest<Uint8Array<ArrayBuffer>>('dx/testModule', {
            ...compiler, uri: document.uri.toString(), documentVersion: version
          }, cancel.token)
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
          for (const {item} of tests) fail(item, error)
        }
      }
    } catch (error) {
      if (!(error instanceof vscode.CancellationError)) for (const item of remaining) fail(item, error)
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

  const scan = () => { for (const doc of vscode.workspace.textDocuments) refresh(doc) }
  controller.refreshHandler = async () => { await Promise.all(vscode.workspace.textDocuments.map(discover)) }
  scan()
  return [
    controller, {dispose() {
      disposed = true
      for (const uri of changes.keys()) clear(uri)
    }},
    controller.createRunProfile('Run dX Tests', vscode.TestRunProfileKind.Run, async (request, token) => {
      await execute(request, token)
    }, true),
    vscode.workspace.onDidGrantWorkspaceTrust(scan),
    vscode.workspace.onDidOpenTextDocument(refresh),
    vscode.workspace.onDidChangeTextDocument(event => {
      if (!event.contentChanges.length || event.document.languageId !== 'dx') return
      const uri = event.document.uri.toString()
      clear(uri)
      changes.set(uri, setTimeout(() => refresh(event.document), 120))
    }),
    vscode.workspace.onDidCloseTextDocument(doc => remove(doc.uri.toString())),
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
