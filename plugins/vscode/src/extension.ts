import * as vscode from 'vscode'
import {
  LSPErrorCodes, ResponseError, WorkDoneProgress, type BaseLanguageClient, type LanguageClientOptions
} from 'vscode-languageclient'
import {watchSources, workspaceAccess} from './client'
import {commandRunner} from './command'
import {expressionCommand} from './expression'
import {buildCommands} from './install'
import {newProjectCommand} from './starter'
import {testCommands} from './testing'
import type {ProgramWorker} from './test-run'
import type {WorkspacePackage, WorkspaceSummary} from './protocol'

type Launch = (dist: vscode.Uri, options: LanguageClientOptions) => BaseLanguageClient

let request = 0

function checkWorkspace(client: BaseLanguageClient, command: string) {
  return vscode.window.withProgress({
    location: vscode.ProgressLocation.Notification, title: 'Checking dX workspace', cancellable: true
  }, async (progress, token) => {
    const workDoneToken = 'dx-check-' + ++request
    const listener = client.onProgress(WorkDoneProgress.type, workDoneToken, update => {
      if (update.kind === 'report') progress.report({message: update.message})
    })
    try {
      const result = await client.sendRequest<WorkspaceSummary>('workspace/executeCommand', {command, workDoneToken}, token)
      const {checked, errors, skipped} = result
      const files = checked === 1 ? 'file' : 'files'
      const issues = errors === 1 ? 'error' : 'errors'
      const warnings = result.warnings ? ', ' + result.warnings + (result.warnings === 1 ? ' warning' : ' warnings') : ''
      const omitted = skipped ? ', ' + skipped + ' skipped' : ''
      vscode.window.setStatusBarMessage(`dX checked ${checked} ${files}, ${errors} ${issues}${warnings}${omitted}`, 6000)
      return result
    } catch (error) {
      if (token.isCancellationRequested || error instanceof vscode.CancellationError) return
      if (error instanceof ResponseError && error.code === LSPErrorCodes.ContentModified) {
        vscode.window.setStatusBarMessage('dX stopped checking because the workspace changed', 6000)
        return
      }
      throw error
    } finally {
      listener.dispose()
    }
  })
}

async function findPackage(client: BaseLanguageClient) {
  if (!vscode.workspace.isTrusted || !vscode.workspace.workspaceFolders?.length) {
    throw new Error('Open a trusted folder to find dX packages')
  }
  const packages = await vscode.window.withProgress({
    location: vscode.ProgressLocation.Notification, title: 'Finding dX packages', cancellable: true
  }, async (_, token) => {
    try {
      const rows = await client.sendRequest<WorkspacePackage[]>('workspace/executeCommand', {command: 'dx.listPackages'}, token)
      if (!token.isCancellationRequested) return rows
    } catch (error) {
      if (token.isCancellationRequested || error instanceof vscode.CancellationError) return
      if (error instanceof ResponseError && error.code === LSPErrorCodes.ContentModified) {
        vscode.window.setStatusBarMessage('The workspace changed during the package search', 6000)
        return
      }
      throw error
    }
  })
  if (!packages) return
  if (!packages.length) {
    vscode.window.showInformationMessage('No dX package declarations found in this workspace.')
    return
  }
  if (packages.length === 1) {
    await vscode.window.showTextDocument(vscode.Uri.parse(packages[0].uri))
    return
  }
  const choices = packages.map(item => {
    const uri = vscode.Uri.parse(item.uri)
    const details = []
    if (item.expose.length) details.push('Modules ' + item.expose.join(', '))
    if (item.subjects?.length) details.push('Subjects ' + item.subjects.join(', '))
    if (item.targets.length) details.push('Targets ' + item.targets.join(', '))
    return {label: item.name, description: vscode.workspace.asRelativePath(uri, true),
      detail: details.join(' · ') || undefined, uri}
  })
  const choice = await vscode.window.showQuickPick(choices, {
    placeHolder: 'Find a dX package by name, module, subject, target or path',
    matchOnDescription: true, matchOnDetail: true
  })
  if (choice) await vscode.window.showTextDocument(choice.uri)
}

/** Starts the same worker-based LSP client on desktop and in the browser. */
export async function connect(context: vscode.ExtensionContext, launch: Launch,
    worker: (dist: vscode.Uri) => Promise<ProgramWorker>) {
  const dist = vscode.Uri.joinPath(context.extensionUri, 'dist')
  const load = async (file: string) => Uint8Array.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(dist, file)))
  const [editor, kit, protocol, standard] = await Promise.all([
    load('editor.wasm'), load('kit.wasm'), load('protocol.wasm'), load('std.tar')
  ])
  const watch = watchSources()
  const delivered = new vscode.EventEmitter<vscode.Uri>()
  const client: BaseLanguageClient = launch(dist, {
    documentSelector: [{language: 'dx'}],
    middleware: {
      // The client batches disk notifications, so a test started by the raw watcher can race its own invalidation.
      workspace: {
        async didChangeWatchedFile(event, next) {
          await next(event)
          delivered.fire(vscode.Uri.parse(event.uri))
        }
      },
      executeCommand: (command, args, next) => command === 'dx.checkWorkspace' ?
        checkWorkspace(client, command) : next(command, args)
    },
    // The language client omits a false leaf value when sending settings.
    synchronize: {fileEvents: watch, configurationSection: ['dx.lint', 'dx.inlayHints']},
    initializationOptions: {trusted: vscode.workspace.isTrusted, assets: {editor, kit, protocol, standard},
      inlayHints: {parameterNames: vscode.workspace.getConfiguration('dx.inlayHints').get('parameterNames', 'literals')},
      lint: {
        unusedLocals: vscode.workspace.getConfiguration('dx.lint').get('unusedLocals', false),
        flow: vscode.workspace.getConfiguration('dx.lint').get('flow', false)
      }}
  })
  const runtime = buildCommands(context, client)
  context.subscriptions.push(watch, delivered, client, newProjectCommand(load),
    vscode.commands.registerCommand('dx.findPackage', () => findPackage(client)),
    ...workspaceAccess(client), ...runtime.commands)
  await client.start()
  const start = () => worker(dist)
  context.subscriptions.push(commandRunner(runtime, start), expressionCommand(client, start),
    ...testCommands(client, runtime.acquire, start, watch, delivered.event))
}
