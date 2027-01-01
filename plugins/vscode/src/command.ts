import * as vscode from 'vscode'
import {LSPErrorCodes, ResponseError} from 'vscode-languageclient'
import type {buildCommands} from './install'
import {runCommand, type ProgramWorker} from './test-run'

function parse(value: string): string[] {
  if (!value) return []
  if (value.length > 8192) throw new Error('Keep the arguments within 8192 UTF-16 units.')
  let args: unknown = [value]
  if (value.trimStart().startsWith('[')) {
    try { args = JSON.parse(value) } catch { args = undefined }
  }
  if (!Array.isArray(args) || !args.every(item => typeof item === 'string' && !item.includes('\0'))) {
    throw new Error('Enter one argument or a JSON array of strings without null characters.')
  }
  return args
}

/** Runs the active command with literal arguments in a fresh desktop or web worker. */
export function commandRunner(runtime: ReturnType<typeof buildCommands>, worker: () => Promise<ProgramWorker>) {
  const {window, workspace} = vscode
  let output: vscode.OutputChannel | undefined
  const command = vscode.commands.registerCommand('dx.run', async () => {
    const file = window.activeTextEditor?.document
    if (!file || file.languageId !== 'dx' || !workspace.isTrusted || !workspace.getWorkspaceFolder(file.uri)) {
      void window.showWarningMessage('Open a dX command in a trusted workspace folder to run it.')
      return
    }
    const path = workspace.asRelativePath(file.uri)
    const version = file.version
    const current = () => {
      if (file.isClosed || file.version !== version || !workspace.getWorkspaceFolder(file.uri)) {
        throw new Error('The active file changed. Run the command again.')
      }
    }
    try {
      const value = await window.showInputBox({
        title: 'Run ' + path,
        prompt: 'Leave blank for no arguments, enter one literal argument or supply a JSON array of strings.',
        placeHolder: 'Ada or ["--loud", "Ada Lovelace"]',
        validateInput(text) {
          try { parse(text) } catch (error) { return (error as Error).message }
        }
      })
      if (value === undefined) return
      const args = [file.uri.path.split('/').at(-1)!, ...parse(value)]
      current()
      const input = await runtime.acquire()
      current()
      const result = await window.withProgress({
        title: 'Running ' + path, location: vscode.ProgressLocation.Notification, cancellable: true
      }, async (_, token) => {
        const bytes = await runtime.compile(file, input, false, token)
        if (token.isCancellationRequested) throw new vscode.CancellationError()
        current()
        return runCommand(await worker(), {bytes, args}, token)
      })
      current()
      output ??= window.createOutputChannel('dX Commands')
      output.clear()
      output.appendLine(path + ' with dX ' + input.version)
      const write = (text: string) => output!.append(text.endsWith('\n') ? text : text + '\n')
      if (result.stdout) write(result.stdout)
      if (result.stderr) {
        output.appendLine('Standard error')
        write(result.stderr)
      }
      output.appendLine('Exit status ' + result.status)
      output.show(true)
      return result
    } catch (error) {
      if (error instanceof vscode.CancellationError ||
          error instanceof ResponseError && error.code === LSPErrorCodes.RequestCancelled) return
      void window.showErrorMessage(error instanceof Error ? error.message : String(error))
    }
  })
  return vscode.Disposable.from(command, {dispose: () => output?.dispose()})
}
