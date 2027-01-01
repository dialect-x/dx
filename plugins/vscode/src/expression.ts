import * as vscode from 'vscode'
import {LSPErrorCodes, ResponseError, type BaseLanguageClient} from 'vscode-languageclient'
import {expressionLimit, type ExpressionReply} from './protocol'
import {runExpression, type ProgramWorker} from './test-run'

/** Tries one explicit selection or prompt in the active module without saving or downloading tools. */
export function expressionCommand(client: BaseLanguageClient, worker: () => Promise<ProgramWorker>) {
  const previous = new WeakMap<vscode.TextDocument, string>()
  let output: vscode.OutputChannel | undefined
  const command = vscode.commands.registerCommand('dx.tryExpression', async () => {
    const editor = vscode.window.activeTextEditor
    const file = editor?.document
    if (!editor || !file || file.languageId !== 'dx' ||
        !vscode.workspace.isTrusted || !vscode.workspace.getWorkspaceFolder(file.uri)) {
      void vscode.window.showWarningMessage('Open a dX module in a trusted workspace folder to try an expression.')
      return
    }
    const name = vscode.workspace.asRelativePath(file.uri)
    const selected = file.getText(editor.selection).trim()
    const expression = selected || await vscode.window.showInputBox({
      title: 'Try an expression with ' + name,
      prompt: 'Call an exported function or type :help to list the public API.',
      placeHolder: 'Expression, :type EXPR, :take N EXPR, :help or :search TERM',
      value: previous.get(file) ?? ':help',
      validateInput: value => value.length > expressionLimit ? 'Keep the expression within ' + expressionLimit + ' UTF-16 units.' : undefined
    })
    if (!expression?.trim() || file.isClosed) return
    if (expression.length > expressionLimit) {
      void vscode.window.showWarningMessage('Select at most ' + expressionLimit + ' UTF-16 units to try an expression.')
      return
    }
    if (!/[\r\n]/.test(expression)) previous.set(file, expression)
    const version = file.version
    const write = (message: string) => {
      output ??= vscode.window.createOutputChannel('dX Expressions')
      output.appendLine(name + '> ' + expression)
      output.appendLine(message)
      output.show(true)
    }
    try {
      const display = await vscode.window.withProgress({
        title: 'Trying an expression with ' + name, location: vscode.ProgressLocation.Notification, cancellable: true
      }, async (_, token) => {
        const reply = await client.sendRequest<ExpressionReply>('dx/prepareExpression',
          {uri: file.uri.toString(), version, expression}, token)
        if (token.isCancellationRequested) throw new vscode.CancellationError()
        if ('help' in reply) return reply.help
        if (!('wasm' in reply)) return reply.type
        return runExpression(await worker(), reply, token)
      })
      if (file.isClosed || file.version !== version) {
        write('The active module changed. Try the expression again.')
        return
      }
      write(display)
      return display
    } catch (error) {
      if (error instanceof vscode.CancellationError ||
          error instanceof ResponseError && error.code === LSPErrorCodes.RequestCancelled) return
      write(error instanceof Error ? error.message : String(error))
    }
  })
  return vscode.Disposable.from(command, new vscode.Disposable(() => output?.dispose()))
}
