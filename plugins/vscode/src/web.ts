import * as vscode from 'vscode'
import {BrowserMessageReader, BrowserMessageWriter, LanguageClient} from 'vscode-languageclient/browser'
import {connect} from './extension'

/** Launches the same dX language server without a Node installation or a local filesystem. */
export function activate(context: vscode.ExtensionContext) {
  return connect(context, (dist, options) => new LanguageClient('dx', 'dX', async () => {
    const source = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(dist, 'web-worker.js'))
    const url = URL.createObjectURL(new Blob([Uint8Array.from(source)], {type: 'text/javascript'}))
    context.subscriptions.push(new vscode.Disposable(() => URL.revokeObjectURL(url)))
    const worker = new Worker(url)
    context.subscriptions.push(new vscode.Disposable(() => worker.terminate()))
    // VS Code can wrap Worker, so pass explicit transports to the language client.
    return {reader: new BrowserMessageReader(worker), writer: new BrowserMessageWriter(worker)}
  }, options))
}
