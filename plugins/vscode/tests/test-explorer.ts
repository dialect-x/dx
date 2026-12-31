import * as vscode from 'vscode'
import {runTests, selected} from '../src/test-run'

interface Counts {
  passed: number
  failed: number
  errored: number
  skipped: number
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

/** Exercises the extension command with a private install, an unsaved fix and a changed dependency. */
export async function run() {
  console.log('dX editor test host', typeof process === 'undefined' ? 'web' : 'node')
  await interrupt('before')
  await interrupt('during')
  await interrupt('timeout')
  const root = vscode.workspace.workspaceFolders![0].uri
  const open = (path: string) => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, path))
  const suite = await open('price.test.dx')
  await vscode.window.showTextDocument(suite)
  const controller = await vscode.extensions.getExtension<vscode.TestController>('dialect-x.dialect-x')!.activate()
  const expect = async (passed: number, failed: number) => {
    const counts = await vscode.commands.executeCommand<Counts>('dx.test')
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
  const include = (request: vscode.TestRunRequest) =>
    [price, valid].filter(item => selected(request, group, item)).map(item => item.label).join(',')
  if (include(new vscode.TestRunRequest()) !== 'price,valid' ||
      include(new vscode.TestRunRequest([group], [price])) !== 'valid' ||
      include(new vscode.TestRunRequest([price])) !== 'price' ||
      include(new vscode.TestRunRequest([valid], [group])) !== '') throw new Error('Incorrect test selection')
  await change(suite, '99', '10')
  await expect(2, 0)
  const dependency = await open('price.dx')
  await change(dependency, '10', '11')
  await expect(1, 1)
  if (!suite.isDirty || !dependency.isDirty) throw new Error('Tests saved a source buffer')
  await vscode.window.showTextDocument(await open('greet/greeting.test.dx'))
  await expect(4, 0)
  await change(suite, 'valid', 'price')
  const refresh = new vscode.CancellationTokenSource()
  try {
    await controller.refreshHandler!(refresh.token)
  } finally {
    refresh.dispose()
  }
  if (controller.items.get(suite.uri.toString())) throw new Error('Duplicate names left stale test items')
  console.log('dX Test Explorer passed the four greet project tests')
  console.log('dX Test Explorer reported a failure, an unsaved fix and a changed dependency')
}
