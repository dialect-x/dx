import * as vscode from 'vscode'
import type {BaseLanguageClient, LanguageClientOptions} from 'vscode-languageclient'
import {workspaceAccess} from './client'
import {buildCommands} from './install'
import {testCommands} from './testing'
import type {TestWorker} from './test-run'

type Launch = (dist: vscode.Uri, options: LanguageClientOptions) => BaseLanguageClient

/** Starts the same worker-based LSP client on desktop and in the browser. */
export async function connect(context: vscode.ExtensionContext, launch: Launch,
    worker: (dist: vscode.Uri) => Promise<TestWorker>) {
  const dist = vscode.Uri.joinPath(context.extensionUri, 'dist')
  const load = async (file: string) => Uint8Array.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(dist, file)))
  const [editor, kit, protocol, standard] = await Promise.all([
    load('editor.wasm'), load('kit.wasm'), load('protocol.wasm'), load('std.tar')
  ])
  const watch = vscode.workspace.createFileSystemWatcher('**/*.{dx,lock,wit,json,csv}')
  const client = launch(dist, {
    documentSelector: [{language: 'dx'}],
    synchronize: {fileEvents: watch},
    initializationOptions: {trusted: vscode.workspace.isTrusted, assets: {editor, kit, protocol, standard}}
  })
  const runtime = buildCommands(context, client)
  context.subscriptions.push(watch, client, ...workspaceAccess(client), ...runtime.commands)
  await client.start()
  context.subscriptions.push(...testCommands(client, runtime.acquire, () => worker(dist), watch))
}
