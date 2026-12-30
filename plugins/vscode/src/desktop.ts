import {Worker} from 'node:worker_threads'
import * as vscode from 'vscode'
import {LanguageClient, PortMessageReader, PortMessageWriter} from 'vscode-languageclient/node'
import {connect} from './extension'

/** Launches the dX language server in a desktop extension worker. */
export function activate(context: vscode.ExtensionContext) {
  return connect(context, (dist, options) => new LanguageClient('dx', 'dX', async () => {
    const worker = new Worker(vscode.Uri.joinPath(dist, 'server.js').fsPath, {execArgv: []})
    context.subscriptions.push(new vscode.Disposable(() => { void worker.terminate() }))
    return {reader: new PortMessageReader(worker), writer: new PortMessageWriter(worker)}
  }, options))
}
