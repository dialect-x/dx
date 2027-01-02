import * as vscode from 'vscode'
import type {BaseLanguageClient} from 'vscode-languageclient'
import type {Source} from './protocol'
import {inputLimit, inputPath, searchLimit, skipped} from './worker'
import {projectPath} from './bridge'

/** Identifies this window's unpublished project directories in searches and late file events. */
export const stagePrefix = '.dx-new-' + crypto.randomUUID() + '-'

/** Watches project sources without cancelling tests when a staging directory disappears. */
export function watchSources(): vscode.FileSystemWatcher {
  const watch = vscode.workspace.createFileSystemWatcher('**/*.{dx,lock,wit,json,csv}')
  const visible = (event: vscode.Event<vscode.Uri>): vscode.Event<vscode.Uri> =>
    (listener, receiver, subscriptions) => event(uri => {
      if (!uri.path.includes('/' + stagePrefix)) listener.call(receiver, uri)
    }, undefined, subscriptions)
  return {
    ignoreCreateEvents: false, ignoreDeleteEvents: false, ignoreChangeEvents: false,
    onDidCreate: visible(watch.onDidCreate), onDidDelete: visible(watch.onDidDelete),
    onDidChange: visible(watch.onDidChange), dispose: () => watch.dispose()
  }
}

function folder(root: string) {
  if (!vscode.workspace.isTrusted) return
  return vscode.workspace.workspaceFolders?.find(folder => folder.uri.toString() === root)
}

async function read({root, path}: {root: string, path: string}): Promise<Source> {
  const selected = folder(root)
  if (!selected) return {error: 'open a trusted workspace folder to resolve project imports'}
  const fs = vscode.workspace.fs
  try {
    let file = selected.uri
    for (const part of inputPath(path).split('/')) {
      file = vscode.Uri.joinPath(file, part)
      const stat = await fs.stat(file)
      if (stat.type & vscode.FileType.SymbolicLink) return {error: 'cannot read a symbolic link'}
      if (stat.type & vscode.FileType.File && stat.size > inputLimit) return {error: 'source exceeds the editor size limit'}
    }
    const bytes = await fs.readFile(file)
    if (bytes.length > inputLimit) return {error: 'source exceeds the editor size limit'}
    return {content: new TextDecoder('utf-8', {fatal: true}).decode(bytes)}
  } catch (error) {
    return {error: error instanceof vscode.FileSystemError && error.code === 'FileNotFound' ? 'not found' : 'cannot read source'}
  }
}

async function list({root, directory, manifests}: {root: string, directory?: string, manifests?: boolean}) {
  const selected = folder(root)
  if (!selected) return []
  if (directory !== undefined) {
    let start = selected.uri
    if (directory) {
      for (const part of projectPath(directory).split('/')) {
        start = vscode.Uri.joinPath(start, part)
        if ((await vscode.workspace.fs.stat(start)).type !== vscode.FileType.Directory) throw new Error('Expected a project directory')
      }
    }
    const files = await vscode.workspace.fs.readDirectory(start)
    const names = files.filter(([name, kind]) => kind === vscode.FileType.File && name.endsWith('.dx'))
    if (names.length > searchLimit) throw new Error('Open a smaller workspace to search dX callers')
    return names.map(([name]) => name).sort()
  }
  const include = new vscode.RelativePattern(selected, manifests ? '**/lib.dx' : '**/*.dx')
  const exclude = manifests ? '**/{.*,node_modules,_build}/**' : '**/{' + skipped.join(',') + ',' + stagePrefix + '*}/**'
  const paths = await vscode.workspace.findFiles(include, exclude, searchLimit + 1)
  if (paths.length > searchLimit) {
    throw new Error(manifests ? 'Open a smaller folder to find dX packages' : 'Open a smaller workspace to search dX callers')
  }
  const length = selected.uri.path.replace(/\/$/, '').length + 1
  return paths.map(uri => uri.path.slice(length)).sort()
}

/** Serves only compiler-requested sources and workspaces approved by the editor. */
export function workspaceAccess(client: BaseLanguageClient) {
  return [
    client.onRequest('dx/read', read),
    client.onRequest('dx/list', list),
    vscode.workspace.onDidGrantWorkspaceTrust(() => client.sendNotification('dx/trust')),
    vscode.workspace.registerTextDocumentContentProvider('dx-std', {
      provideTextDocumentContent: uri => client.sendRequest<string>('dx/standard', {path: uri.path.slice(1)})
    })
  ]
}
