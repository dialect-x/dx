import * as vscode from 'vscode'
import {stagePrefix} from './client'
import {projectFiles} from './kit'

const {window, workspace, Uri} = vscode

async function publish(parent: vscode.Uri, name: string, files: Map<string, Uint8Array>) {
  const destination = Uri.joinPath(parent, name)
  const stage = Uri.joinPath(parent, stagePrefix + crypto.randomUUID())
  await workspace.fs.createDirectory(stage)
  try {
    for (const [path, bytes] of files) await workspace.fs.writeFile(Uri.joinPath(stage, path), bytes)
    await workspace.fs.rename(stage, destination, {overwrite: false})
  } catch (error) {
    await workspace.fs.delete(stage, {recursive: true})
    throw error
  }
  return destination
}

type Load = (file: string) => Promise<Uint8Array<ArrayBuffer>>

async function create(load: Load) {
  const roots = workspace.workspaceFolders
  if (!workspace.isTrusted || !roots?.length) throw new Error('Open a trusted folder to create a dX project.')
  const parent = roots.length === 1 ? roots[0] :
    await window.showWorkspaceFolderPick({placeHolder: 'Choose a parent folder for the dX project'})
  if (!parent) return
  if (workspace.fs.isWritableFileSystem(parent.uri.scheme) === false) throw new Error(parent.name + ' is read-only.')
  const choice = await window.showQuickPick([
    {label: 'Command', description: 'Run a program with a main function', project: 'command' as const},
    {label: 'Library', description: 'Expose a module for other projects', project: 'library' as const}
  ], {title: 'New dX Project', placeHolder: 'Choose a project type'})
  if (!choice) return
  const [module, children] = await Promise.all([
    load('project.wasm').then(bytes => WebAssembly.compile(bytes)),
    workspace.fs.readDirectory(parent.uri)
  ])
  const names = new Set(children.map(([name]) => name))
  const prepare = (name: string) => {
    const files = projectFiles(module, choice.project, name)
    if (names.has(name)) throw new Error(name + ' already exists in ' + parent.name + '.')
    return files
  }
  const name = await window.showInputBox({
    title: 'New dX ' + choice.label,
    prompt: 'Create a new folder in ' + parent.name + '. Start with a lowercase letter.',
    placeHolder: choice.project === 'command' ? 'hello' : 'labels',
    validateInput(value) {
      try { prepare(value) } catch (error) { return (error as Error).message }
    }
  })
  if (!name) return
  if (!workspace.isTrusted || !workspace.getWorkspaceFolder(parent.uri)) throw new Error('The workspace changed.')
  const root = await publish(parent.uri, name, prepare(name))
  const file = Uri.joinPath(root, choice.project === 'command' ? 'main.dx' : 'greeting.dx')
  try { await window.showTextDocument(file) } catch (error) {
    void window.showWarningMessage('Created ' + name + ' but could not open ' + file.path + '. ' + (error as Error).message)
  }
}

/** Creates a command or library inside the chosen workspace folder without installing a compiler. */
export function newProjectCommand(load: Load) {
  return vscode.commands.registerCommand('dx.newProject', async () => {
    try { await create(load) } catch (error) {
      void window.showErrorMessage('dX could not create the project. ' + (error as Error).message)
    }
  })
}
