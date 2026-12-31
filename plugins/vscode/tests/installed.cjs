// Preload the private compiler only in the disposable Test Explorer host.
;{
  const api = require('vscode')
  const activate = module.exports.activate
  module.exports = {async activate(context) {
    if (context.extensionMode !== api.ExtensionMode.Test) throw new Error('Expected an extension test profile')
    const read = name => api.workspace.fs.readFile(api.Uri.joinPath(context.extensionUri, name))
    const data = await read('test.tar.gz')
    const version = new TextDecoder().decode(await read('test.version')).trim()
    const hash = await crypto.subtle.digest('SHA-256', Uint8Array.from(data))
    const digest = [...new Uint8Array(hash)].map(x => x.toString(16).padStart(2, '0')).join('')
    await api.workspace.fs.createDirectory(context.globalStorageUri)
    await api.workspace.fs.writeFile(api.Uri.joinPath(context.globalStorageUri, digest + '.tar.gz'), data)
    await context.globalState.update('dx.compiler', {version, digest, size: data.length, asset: 1})
    await activate(context)
    const controller = context.subscriptions.find(value => value.id === 'dialect-x.dialect-x' && value.createTestRun)
    if (!controller) throw new Error('Missing dX test controller')
    return controller
  }}
}
