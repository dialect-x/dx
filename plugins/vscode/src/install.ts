import * as vscode from 'vscode'
import type {BaseLanguageClient} from 'vscode-languageclient'
import {download, offlineSelection, published, stableTag, valid, validSize, verify, type Release} from './release'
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

async function select(release: {version: string, size?: number}) {
  const files = await window.showOpenDialog({
    title: 'Choose dx-tools.tar.gz from dX ' + release.version,
    canSelectMany: false, canSelectFolders: false, filters: {'dX release': ['gz']}
  })
  if (!files?.length) throw new vscode.CancellationError()
  const info = await workspace.fs.stat(files[0])
  if (!validSize(info.size) || (release.size !== undefined && info.size !== release.size)) {
    throw new Error('Expected dx-tools.tar.gz from dX ' + release.version)
  }
  const archive = await workspace.fs.readFile(files[0])
  if (archive.length !== info.size) throw new Error('The dX compiler archive changed while reading it')
  return Uint8Array.from(archive)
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

// Each workspace owns its archive even when it pins the current default.
function compilerStore(directory: vscode.Uri, state: vscode.Memento, allowOffline = false) {
  const path = (release: Release) => Uri.joinPath(directory, release.digest + '.tar.gz')
  const selected = () => state.get<unknown>(setting)
  const current = () => {
    const item = selected()
    return valid(item, allowOffline) ? item : undefined
  }

  async function read(release: Release): Promise<ReleaseInput> {
    const file = path(release)
    if ((await workspace.fs.stat(file)).size !== release.size) throw new Error('Unexpected stored archive size')
    const archive = Uint8Array.from(await workspace.fs.readFile(file))
    await verify(release, archive)
    return {archive, version: release.version}
  }

  async function change(release?: Release) {
    const previous = current()
    await state.update(setting, release)
    if (previous && previous.digest !== release?.digest) {
      try { await workspace.fs.delete(path(previous)) } catch { /* A previous archive may already be gone. */ }
    }
  }

  async function save(release: Release, archive: Uint8Array<ArrayBuffer>) {
    await workspace.fs.createDirectory(directory)
    await workspace.fs.writeFile(path(release), archive)
    const result = await read(release)
    await change(release)
    return result
  }
  return {current, selected, read, save, clear: () => change()}
}

/** Manages an optional release compiler for explicit builds and test runs in the extension. */
export function buildCommands(context: vscode.ExtensionContext, client: BaseLanguageClient) {
  const global = compilerStore(context.globalStorageUri, context.globalState)
  const project = context.storageUri && compilerStore(context.storageUri, context.workspaceState, true)
  let pending: Promise<ReleaseInput> | undefined
  let selecting: Promise<void> | undefined

  async function store(target: typeof global, release: Release, archive: Uint8Array<ArrayBuffer>) {
    await verify(release, archive)
    await client.sendRequest('dx/verify', {archive, version: release.version})
    return target.save(release, archive)
  }

  async function install() {
    const previous = global.current()
    const pinned = project?.current()
    const choice = await window.showInformationMessage('Install the latest stable dX compiler from GitHub?', {
      modal: true, detail: (previous ? 'Default compiler ' + previous.version + '. ' : '') +
        (pinned ? 'This workspace will keep ' + pinned.version + '. ' : '') +
        'Builds and tests use a private WebAssembly compiler and its matching standard library. ' +
        'Both options check GitHub for release metadata. Editing works offline without this download.'
    }, 'Download', 'Choose Archive')
    if (!choice) throw new vscode.CancellationError()
    const release = await network('Checking the latest dX release', published)
    if (previous?.digest === release.digest) {
      const result = await global.read(release).catch(() => undefined)
      if (result) {
        void window.showInformationMessage('dX ' + release.version + ' is already installed.')
        return result
      }
    }

    const archive = await obtain(release, choice === 'Choose Archive')
    const result = await store(global, release, archive)
    void window.showInformationMessage('Installed dX ' + release.version + ' as the default compiler for VS Code.')
    return result
  }

  async function choose() {
    if (!project) throw new Error('Open a folder before selecting a workspace compiler.')
    const previous = project.current()
    const installed = global.current()
    const invalid = 'Enter a stable release tag, paste the --release and --sha256 line from --save or leave the field empty.'
    const value = (await window.showInputBox({
      title: 'Select Workspace Compiler',
      value: previous?.version ?? installed?.version,
      placeHolder: 'v0.53.0 or --release v0.53.0 --sha256 …',
      prompt: 'Enter a tag or paste the selection from dx upgrade --save for offline use. Clear to follow the default.',
      validateInput: text => {
        const input = text.trim()
        return !input || stableTag(input) || offlineSelection(input) ? undefined : invalid
      }
    }))?.trim()
    if (value === undefined) return
    if (!value) {
      await project.clear()
      void window.showInformationMessage('This workspace now uses the default dX compiler.')
      return
    }
    const selection = offlineSelection(value)
    const tag = selection?.version ?? value
    if (!stableTag(tag)) throw new Error(invalid)
    let release = previous?.version === tag ? previous : installed?.version === tag ? installed : undefined
    if (selection && release && selection.digest !== release.digest) {
      throw new Error('The archive digest differs from the saved digest for dX ' + tag + '.')
    }
    if (previous?.version === tag && await project.read(previous).catch(() => undefined)) {
      void window.showInformationMessage('This workspace already uses dX ' + tag + '.')
      return
    }

    // Repair a damaged pin against the original digest even if a release changes upstream.
    let archive = installed && installed.digest === release?.digest
      ? (await global.read(installed).catch(() => undefined))?.archive : undefined
    if (!archive || !release) {
      const local = !!selection || release?.asset === 'offline'
      const detail = local
        ? 'Choose dx-tools.tar.gz only if you trust this SHA-256 digest. This selection will not contact GitHub.\n\n' +
          (selection?.digest ?? release?.digest)
        : release ? 'The archive must match the saved release digest.'
          : 'Both options check the release tag and archive digest with GitHub.'
      const actions = local ? ['Choose Archive'] : ['Download', 'Choose Archive']
      const choice = await window.showInformationMessage('Use dX ' + tag + ' for this workspace?',
        {modal: true, detail}, ...actions)
      if (!choice) return
      if (selection && !release) {
        archive = await select(selection)
        release = {...selection, asset: 'offline', size: archive.length}
      } else {
        release ??= await network('Checking dX ' + tag, signal => published(signal, tag))
        archive = await obtain(release, local || choice === 'Choose Archive')
      }
    }
    await store(project, release, archive)
    void window.showInformationMessage('Pinned dX ' + tag + ' for builds, runs and tests in this workspace.')
  }

  function update() {
    if (selecting) throw new Error('Finish selecting the dX workspace compiler first.')
    return pending ??= install().finally(() => { pending = undefined })
  }

  function pin() {
    if (pending) throw new Error('Finish installing the default dX compiler first.')
    return selecting ??= choose().finally(() => { selecting = undefined })
  }

  async function acquire() {
    if (!workspace.isTrusted) throw new Error('Trust this workspace before using the dX compiler')
    if (selecting) await selecting
    if (project && project.selected() !== undefined) {
      const pinned = project.current()
      const input = pinned && await project.read(pinned).catch(() => undefined)
      if (input) return input
      throw new Error('The workspace compiler is missing or damaged. Run dX: Select Workspace Compiler to restore or clear the pin.')
    }
    const previous = global.current()
    return previous ? global.read(previous).catch(() => update()) : update()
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
    register('dx.selectWorkspaceCompiler', pin),
    register('dx.build', () => build(false)),
    register('dx.buildModule', () => build(true))
  ]
  return {commands, acquire, compile}
}
