// Supplies the release compiler and accepts only the greeting project's default save path.
;{
  const api = require('vscode')
  async function showSaveDialog(options) {
    const root = api.workspace.workspaceFolders[0].uri
    const output = api.Uri.joinPath(root, 'greet', 'main.wasm')
    if (options.defaultUri?.toString() !== output.toString()) throw new Error('Unexpected dX build destination')
    return output
  }
  // The language client enumerates the API's own properties when loading VS Code.
  const replace = (source, name, value) => Object.defineProperties({}, {
    ...Object.getOwnPropertyDescriptors(source), [name]: {value, enumerable: true}
  })
  // Pause discovery in the real client so the cancellation or edit reaches a running server request.
  let scan
  function withProgress(options, task) {
    if (!scan || options.title !== scan.title) return api.window.withProgress(options, task)
    if (!options.cancellable) throw new Error('Workspace progress cannot be cancelled')
    scan.started = true
    return task({report() {}}, scan.cancel.token)
  }
  async function findFiles(...args) {
    if (scan?.started && !scan.discovered) {
      scan.discovered = true
      if (scan.change) await scan.change()
      else scan.cancel.cancel()
    }
    return api.workspace.findFiles(...args)
  }
  async function interruptScan(change, command = 'dx.checkWorkspace') {
    const title = command === 'dx.checkWorkspace' ? 'Checking dX workspace' : 'Finding affected dX tests'
    scan = {cancel: new api.CancellationTokenSource(), change, title}
    try {
      const result = await api.commands.executeCommand(command)
      if (!scan.discovered || result !== undefined) throw new Error(command + ' did not stop during discovery')
    } finally {
      scan.cancel.dispose()
      scan = undefined
    }
  }
  // Deliver one pending disk event as the test run subscribes, without a timing delay.
  let pending
  function createFileSystemWatcher(...args) {
    const events = api.workspace.createFileSystemWatcher(...args)
    return Object.create(events, {onDidChange: {value(listener, receiver, subscriptions) {
      const subscription = events.onDidChange(listener, receiver, subscriptions)
      if (pending) {
        const uri = pending
        pending = undefined
        listener.call(receiver, uri)
      }
      return subscription
    }}})
  }
  async function runWithChange(uri) {
    pending = uri
    try {
      const result = await api.commands.executeCommand('dx.test')
      if (pending) throw new Error('The test run did not subscribe to file changes')
      return result
    } finally {
      pending = undefined
    }
  }
  // Drive both project prompts while leaving all workspace operations to VS Code.
  let project
  async function startProject(label, name, beforeSubmit) {
    project = {label, name, beforeSubmit}
    try {
      await api.commands.executeCommand('dx.newProject')
      if (!project.picked || (label && !project.prompted)) throw new Error('Missing project prompt')
      return project.error
    } finally {
      project = undefined
    }
  }
  let command
  async function runFile(value, beforeSubmit) {
    command = {value, beforeSubmit}
    try {
      const result = await api.commands.executeCommand('dx.run')
      if (!command.prompted) throw new Error('Missing argument prompt')
      if (command.error) throw new Error(command.error)
      return result
    } finally {
      command = undefined
    }
  }
  let pin
  async function showInformationMessage(...args) {
    const [, options, ...actions] = args
    if (!pin || !options?.modal) return api.window.showInformationMessage(...args)
    if (!pin.digest || !options.detail?.includes(pin.digest) || actions.join() !== 'Choose Archive') {
      throw new Error('Expected the offline digest and only a file picker')
    }
    pin.confirmed = true
    return actions[0]
  }
  async function showOpenDialog(options) {
    if (!pin) return api.window.showOpenDialog(options)
    if (!pin.confirmed) throw new Error('No digest confirmation before choosing an archive')
    return [pin.archive]
  }
  async function showInputBox(options) {
    if (pin) {
      const stage = pin.digest ? 'offline selection' : pin.input ? 'release selection' : 'clear selection'
      const prompt = 'Workspace compiler during ' + stage + ' '
      if (options.value !== pin.version) {
        throw new Error(prompt + 'expected ' + pin.version + ' but found ' + options.value)
      }
      if (!options.validateInput) throw new Error(prompt + 'has no input validator')
      if (!await options.validateInput('../latest')) throw new Error(prompt + 'accepted a relative path')
      if (await options.validateInput(pin.input)) throw new Error(prompt + 'rejected the requested selection')
      if (pin.input && await options.validateInput('')) throw new Error(prompt + 'rejected clearing the selection')
      return pin.input
    }
    if (command) {
      command.prompted = true
      for (const invalid of ['[12]', '["open"', 'x\0y', '["\\u0000"]', 'a'.repeat(8193)]) {
        if (!await options.validateInput(invalid)) throw new Error('Accepted invalid command arguments')
      }
      if (command.value !== undefined && await options.validateInput(command.value)) {
        throw new Error('Rejected valid command arguments')
      }
      await command.beforeSubmit?.()
      return command.value
    }
    if (!project || !options.validateInput) throw new Error('Missing project name validation')
    project.prompted = true
    for (const invalid of ['', '../escape', 'a/b', 'x\\y', 'foo\0bar', 'std', 'true', 'greet']) {
      if (!await options.validateInput(invalid)) throw new Error('Accepted invalid project ' + invalid)
    }
    if (project.name && await options.validateInput(project.name)) throw new Error('Rejected ' + project.name)
    await project.beforeSubmit?.()
    return project.name
  }
  async function showErrorMessage(message, ...args) {
    if (pin) pin.error = message
    else if (command) command.error = message
    else if (project) project.error = message
    else return api.window.showErrorMessage(message, ...args)
  }
  let picker
  async function showQuickPick(items, options) {
    if (project) {
      if (items.map(item => item.label).join() !== 'Command,Library') throw new Error('Unexpected project choices')
      project.picked = true
      return items.find(item => item.label === project.label)
    }
    if (!picker || !options.canPickMany || !options.matchOnDescription || !items.every(i => i.picked)) {
      throw new Error('Unexpected test selection prompt')
    }
    const choose = picker
    picker = undefined
    return choose(items)
  }
  async function selectTests(choose) {
    picker = choose
    try {
      const result = await api.commands.executeCommand('dx.selectAffectedTests')
      if (picker) throw new Error('No affected test picker')
      return result
    } finally {
      picker = undefined
    }
  }
  const dialogs = replace(replace(api.window, 'showSaveDialog', showSaveDialog), 'withProgress', withProgress)
  const prompts = replace(replace(dialogs, 'showQuickPick', showQuickPick), 'showInputBox', showInputBox)
  const choices = replace(replace(prompts, 'showInformationMessage', showInformationMessage), 'showOpenDialog', showOpenDialog)
  const window = replace(choices, 'showErrorMessage', showErrorMessage)
  const workspace = replace(replace(api.workspace, 'findFiles', findFiles), 'createFileSystemWatcher', createFileSystemWatcher)
  // Observe real test runs without replacing the compiler, worker or editor results.
  const completed = new api.EventEmitter()
  let expectedChange
  function expectChange(uri) {
    expectedChange = uri.toString()
  }
  function createTestController(...args) {
    const controller = api.tests.createTestController(...args)
    let previous
    return replace(controller, 'createTestRun', (request, ...rest) => {
      const run = controller.createTestRun(request, ...rest)
      if (!request.continuous) return run
      if (previous === request) throw new Error('A new pass reused the prior result group')
      previous = request
      const counts = {passed: 0, failed: 0, errored: 0, skipped: 0}
      let recording = run
      for (const key of Object.keys(counts)) {
        recording = replace(recording, key, (...args) => {
          counts[key]++
          if (key === 'errored') counts.firstError ??= args[1]?.message
          run[key](...args)
        })
      }
      if (expectedChange) counts.beforeNotification = expectedChange
      return replace(recording, 'end', () => {
        run.end()
        completed.fire(counts)
      })
    })
  }
  const tests = replace(api.tests, 'createTestController', createTestController)
  const editor = replace(replace(replace(api, 'window', window), 'workspace', workspace), 'tests', tests)
  ;((require) => {
    // Insert the client bundle here.
  })(name => name === 'vscode' ? editor : require(name))
  const activate = module.exports.activate
  module.exports = {async activate(context) {
    if (context.extensionMode !== api.ExtensionMode.Test) throw new Error('Expected an extension test profile')
    const read = name => api.workspace.fs.readFile(api.Uri.joinPath(context.extensionUri, name))
    const data = await read('test.tar.gz')
    const version = new TextDecoder().decode(await read('test.version')).trim()
    const hash = await crypto.subtle.digest('SHA-256', Uint8Array.from(data))
    const digest = [...new Uint8Array(hash)].map(x => x.toString(16).padStart(2, '0')).join('')
    await activate(context)
    const controller = context.subscriptions.find(value => value.id === 'dialect-x.dialect-x' && value.createTestRun)
    if (!controller) throw new Error('Missing dX test controller')
    const profile = context.subscriptions.find(value => value.supportsContinuousRun && value.runHandler)
    if (!profile) throw new Error('Missing continuous test profile')
    // Observe delivery of the actual file notification without relying on a timer.
    const client = context.subscriptions.find(value => value.sendRequest && value.sendNotification)
    if (!client) throw new Error('Missing dX language client')
    const send = client.sendNotification.bind(client)
    client.sendNotification = async (type, ...args) => {
      await send(type, ...args)
      if ((type.method ?? type) === 'workspace/didChangeWatchedFiles' &&
          args[0].changes.some(change => change.uri === expectedChange)) expectedChange = undefined
    }
    async function selectCompiler(input, expected, offline) {
      pin = {input, version: expected, ...offline}
      try {
        await api.commands.executeCommand('dx.selectWorkspaceCompiler')
        if (pin.error) throw new Error(pin.error)
        return context.workspaceState.get('dx.compiler')
      } finally {
        pin = undefined
      }
    }
    // Start with an empty profile so offline selection never depends on a previous global settings write.
    async function pinCompiler() {
      if (context.globalState.get('dx.compiler') || context.workspaceState.get('dx.compiler')) {
        throw new Error('Expected a fresh compiler profile')
      }
      const archive = api.Uri.joinPath(context.extensionUri, 'test.tar.gz')
      const selected = await selectCompiler('--release ' + version + ' --sha256 ' + digest, undefined, {digest, archive})
      if (selected?.digest !== digest || selected.asset !== 'offline') throw new Error('Missing offline compiler')
    }
    async function clearPin() {
      if (await selectCompiler('', version)) throw new Error('Workspace selection was not cleared')
      try {
        await api.workspace.fs.stat(api.Uri.joinPath(context.storageUri, digest + '.tar.gz'))
        throw new Error('Clearing a pin kept the workspace archive')
      } catch (error) {
        if (error.code !== 'FileNotFound') throw error
      }
    }
    // Check the installed default separately after every build and test has used the offline pin.
    async function pinDefault() {
      await clearPin()
      await api.workspace.fs.createDirectory(context.globalStorageUri)
      await api.workspace.fs.writeFile(api.Uri.joinPath(context.globalStorageUri, digest + '.tar.gz'), data)
      await context.globalState.update('dx.compiler', {version, digest, size: data.length, asset: 1})
      const saved = await selectCompiler(version, version)
      if (saved?.digest !== digest || saved.asset !== 1) throw new Error('Missing workspace compiler')
      await context.globalState.update('dx.compiler', undefined)
      await api.workspace.fs.delete(api.Uri.joinPath(context.globalStorageUri, digest + '.tar.gz'))
    }
    context.subscriptions.push(completed)
    return {controller, profile, completed: completed.event, expectChange, interruptScan, runWithChange, selectTests,
      startProject, runFile, pinCompiler, pinDefault, clearPin}
  }}
}
