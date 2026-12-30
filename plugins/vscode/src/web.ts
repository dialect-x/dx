import * as vscode from 'vscode'
import {BrowserMessageReader, BrowserMessageWriter, LanguageClient} from 'vscode-languageclient/browser'
import {connect} from './extension'

async function launch(dist: vscode.Uri, name: string) {
  const source = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(dist, name))
  const url = URL.createObjectURL(new Blob([Uint8Array.from(source)], {type: 'text/javascript'}))
  try {
    // The VS Code worker wrapper imports this URL asynchronously after construction.
    const worker = new Worker(url)
    return {worker, dispose() {
      worker.terminate()
      URL.revokeObjectURL(url)
    }}
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  }
}

/** Launches the same dX language server without a Node installation or a local filesystem. */
export function activate(context: vscode.ExtensionContext) {
  return connect(context, (dist, options) => new LanguageClient('dx', 'dX', async () => {
    const host = await launch(dist, 'web-worker.js')
    const {worker} = host
    context.subscriptions.push(host)
    // VS Code can wrap Worker, so pass explicit transports to the language client.
    return {reader: new BrowserMessageReader(worker), writer: new BrowserMessageWriter(worker)}
  }, options), async dist => {
    const {worker, dispose} = await launch(dist, 'web-test.js')
    return {
      start(program, send, fail) {
        worker.onmessage = event => send(event.data)
        worker.onerror = event => fail(new Error(event.message || 'dX test worker failed'))
        worker.postMessage(program)
      },
      dispose
    }
  })
}
