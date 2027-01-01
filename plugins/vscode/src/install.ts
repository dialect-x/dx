import * as vscode from 'vscode'
import type {BaseLanguageClient} from 'vscode-languageclient'
import {download, latest, valid, verify, type Release} from './release'
import type {ReleaseInput} from './protocol'

const setting = 'dx.compiler'
const {window, workspace, Uri} = vscode

function failure(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

async function network<T>(title: string, get: (signal: AbortSignal) => Promise<T>) {
  return window.withProgress({location: vscode.ProgressLocation.Notification, title, cancellable: true},
    async (_, token) => {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 60000)
      const cancel = token.onCancellationRequested(() => controller.abort())
      try {
        return await get(controller.signal)
      } catch (error) {
        if (token.isCancellationRequested) throw new vscode.CancellationError()
        throw error
      } finally {
        clearTimeout(timer)
        cancel.dispose()
      }
    })
}

async function select(release: Release) {
  const files = await window.showOpenDialog({
    title: 'Choose dx-tools.tar.gz from dX ' + release.version,
    canSelectMany: false, canSelectFolders: false, filters: {'dX release': ['gz']}
  })
  if (!files?.length) throw new vscode.CancellationError()
  const info = await workspace.fs.stat(files[0])
  if (info.size !== release.size) throw new Error('Expected dx-tools.tar.gz from dX ' + release.version)
  return Uint8Array.from(await workspace.fs.readFile(files[0]))
}

async function obtain(release: Release, manual: boolean) {
  if (manual) return select(release)
  try {
    return await network('Downloading dX ' + release.version, signal => download(release, signal))
  } catch (error) {
    if (error instanceof vscode.CancellationError) throw error
    const action = await window.showWarningMessage('Unable to download dX. ' + failure(error) +
      '. You can select dx-tools.tar.gz from the same release.', 'Open Release', 'Choose Archive')
    if (action === 'Open Release') {
      await vscode.env.openExternal(Uri.parse('https://github.com/dialect-x/dx/releases/tag/' + release.version))
    }
    if (action === 'Choose Archive') return select(release)
    throw new vscode.CancellationError()
  }
}

/** Manages an optional release compiler for explicit builds and test runs in the extension. */
export function buildCommands(context: vscode.ExtensionContext, client: BaseLanguageClient) {
  let pending: Promise<ReleaseInput> | undefined

  const stored = () => {
    const item = context.globalState.get<Release>(setting)
    return valid(item) ? item : undefined
  }
  const path = (release: Release) => Uri.joinPath(context.globalStorageUri, release.digest + '.tar.gz')

  async function read(release: Release): Promise<ReleaseInput> {
    const file = path(release)
    if ((await workspace.fs.stat(file)).size !== release.size) throw new Error('Unexpected stored archive size')
    const archive = Uint8Array.from(await workspace.fs.readFile(file))
    await verify(release, archive)
    return {archive, version: release.version}
  }

  async function install() {
    const previous = stored()
    const choice = await window.showInformationMessage('Install the latest stable dX compiler from GitHub?', {
      modal: true, detail: (previous ? 'Current compiler ' + previous.version + '. ' : '') +
        'Builds and tests use a private WebAssembly compiler and its matching standard library. ' +
        'Both options check GitHub for release metadata. Editing works offline without this download.'
    }, 'Download', 'Choose Archive')
    if (!choice) throw new vscode.CancellationError()
    const release = await network('Checking the latest dX release', latest)
    if (previous?.digest === release.digest) {
      const result = await read(release).catch(() => undefined)
      if (result) {
        void window.showInformationMessage('dX ' + release.version + ' is already installed.')
        return result
      }
    }

    const archive = await obtain(release, choice === 'Choose Archive')
    await verify(release, archive)
    const input = {archive, version: release.version}
    await client.sendRequest('dx/verify', input)
    await workspace.fs.createDirectory(context.globalStorageUri)
    await workspace.fs.writeFile(path(release), archive)
    const result = await read(release)
    await context.globalState.update(setting, release)
    if (previous && previous.digest !== release.digest) {
      try { await workspace.fs.delete(path(previous)) } catch { /* A previous archive may already be gone. */ }
    }
    void window.showInformationMessage('Installed dX ' + release.version + ' for VS Code.')
    return result
  }

  const update = () => pending ??= install().finally(() => { pending = undefined })

  async function acquire() {
    if (!workspace.isTrusted) throw new Error('Trust this workspace before using the dX compiler')
    const previous = stored()
    return previous ? read(previous).catch(() => update()) : update()
  }

  function compile(document: vscode.TextDocument, input: ReleaseInput, asModule: boolean, token: vscode.CancellationToken) {
    return client.sendRequest<Uint8Array<ArrayBuffer>>('dx/build', {...input, uri: document.uri.toString(), asModule}, token)
  }

  async function build(asModule: boolean) {
    const document = window.activeTextEditor?.document
    if (!document || document.languageId !== 'dx' || document.uri.scheme === 'dx-std') {
      throw new Error('Open a dX source file to build')
    }
    const input = await acquire()
    if (document.isClosed) return
    const version = document.version
    const bytes = await window.withProgress({location: vscode.ProgressLocation.Notification,
      title: 'Building with dX ' + input.version}, (_, token) => compile(document, input, asModule, token))
    if (document.isClosed || document.version !== version) throw new Error('Source changed during the build')
    const file = await window.showSaveDialog({
      title: 'Save dX WebAssembly',
      defaultUri: document.isUntitled ? undefined : document.uri.with({path: document.uri.path.replace(/\.dx$/, '') + '.wasm'}),
      filters: {WebAssembly: ['wasm']}
    })
    if (!file) return
    if (!file.path.endsWith('.wasm')) throw new Error('Choose a .wasm file')
    if (document.isClosed || document.version !== version) throw new Error('Source changed before saving the build')
    await workspace.fs.writeFile(file, bytes)
    void window.showInformationMessage('Built ' + vscode.workspace.asRelativePath(file) + ' with dX ' + input.version + '.')
  }

  function register(command: string, run: () => Promise<unknown>) {
    return vscode.commands.registerCommand(command, async () => {
      try {
        if (!workspace.isTrusted) throw new Error('Trust this workspace before installing or building with dX')
        await run()
      } catch (error) {
        if (!(error instanceof vscode.CancellationError)) void window.showErrorMessage(failure(error))
      }
    })
  }
  const commands = [
    register('dx.installCompiler', update),
    register('dx.build', () => build(false)),
    register('dx.buildModule', () => build(true))
  ]
  return {commands, acquire, compile}
}
