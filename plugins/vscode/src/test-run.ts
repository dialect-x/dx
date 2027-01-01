import * as vscode from 'vscode'
import type {CommandProgram, CommandResult} from './command-program'
import type {Program, ProgramEvent} from './program'
import type {ExpressionProgram} from './protocol'
import type {TestEvent, TestProgram} from './test-program'

/** Owns one worker for a single invocation with no filesystem access. */
export interface ProgramWorker extends vscode.Disposable {
  /** Starts one module and reports progress until the worker finishes or is terminated. */
  start(program: Program, send: (event: ProgramEvent) => void, fail: (error: Error) => void): void
}

/** Resolves file and individual selections with explicit exclusions taking precedence. */
export function selected(request: vscode.TestRunRequest, parent: vscode.TestItem, item: vscode.TestItem) {
  const {include, exclude} = request
  // A repair can recreate both objects and two suites can use the same test name.
  const contains = (items: readonly vscode.TestItem[] | undefined, candidate: vscode.TestItem) =>
    items?.some(previous => previous === candidate || (request.continuous && previous.id === candidate.id &&
      !!previous.uri && previous.uri.toString() === candidate.uri?.toString()))
  return (!include || !!contains(include, parent) || !!contains(include, item)) &&
    !contains(exclude, parent) && !contains(exclude, item)
}

/** Runs once and coalesces saves during a run into one more pass in the same workspace. */
export async function followTests(request: vscode.TestRunRequest, token: vscode.CancellationToken,
    saves: vscode.Event<vscode.Uri>, run: () => Promise<unknown>) {
  const folder = (uri: vscode.Uri) => (vscode.workspace.getWorkspaceFolder(uri)?.uri ?? uri).toString()
  const roots = request.include && new Set(request.include.flatMap(item => item.uri ? [folder(item.uri)] : []))
  let pending = true
  let resume: (() => void) | undefined
  const saved = saves(uri => {
    if (roots && !roots.has(folder(uri))) return
    pending = true
    resume?.()
  })
  const stopped = token.onCancellationRequested(() => resume?.())
  try {
    while (!token.isCancellationRequested) {
      if (!pending) await new Promise<void>(resolve => { resume = resolve })
      resume = undefined
      if (token.isCancellationRequested) break
      pending = false
      await run()
    }
  } finally {
    saved.dispose()
    stopped.dispose()
  }
}

type Progress = (event: Extract<TestEvent, {type: 'started' | 'result'}>) => void

/** Resets the per-test deadline as the suite advances. */
export async function runTests(worker: ProgramWorker, program: TestProgram, token: vscode.CancellationToken,
    progress: Progress, limit = 10000) {
  await run(worker, program, token, limit, progress)
}

/** Returns one typed value and includes startup and formatting in the execution deadline. */
export async function runExpression(worker: ProgramWorker, program: ExpressionProgram, token: vscode.CancellationToken,
    limit = 10000) {
  const value = await run(worker, program, token, limit)
  if (typeof value !== 'string') throw new Error('The dX worker returned no value.')
  return value
}

/** Captures both text streams and the status before terminating the command worker. */
export async function runCommand(worker: ProgramWorker, program: CommandProgram, token: vscode.CancellationToken,
    limit = 10000) {
  const result = await run(worker, program, token, limit)
  if (!result || typeof result === 'string') throw new Error('The dX worker returned no command result.')
  return result
}

// Always terminate the worker, including on cancellation before startup.
async function run(worker: ProgramWorker, program: Program, token: vscode.CancellationToken, limit: number,
    progress?: Progress) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let listener: vscode.Disposable | undefined
  let closed = false
  try {
    return await new Promise<string | CommandResult | undefined>((resolve, reject) => {
      const watch = () => {
        clearTimeout(timer)
        const label = progress ? 'test' : 'args' in program ? 'command' : 'expression'
        timer = setTimeout(() => reject(new Error('dX ' + label + ' timed out.')), limit)
      }
      if (token.isCancellationRequested) throw new vscode.CancellationError()
      listener = token.onCancellationRequested(() => reject(new vscode.CancellationError()))
      watch()
      worker.start(program, event => {
        if (closed || token.isCancellationRequested) return
        if (event.type === 'done') return resolve(undefined)
        if (event.type === 'value') return resolve(event.display)
        if (event.type === 'exit') return resolve(event.result)
        if (event.type === 'error') return reject(new Error(event.message))
        watch()
        try {
          progress?.(event)
        } catch (error) {
          reject(error)
        }
      }, reject)
    })
  } finally {
    closed = true
    clearTimeout(timer)
    listener?.dispose()
    worker.dispose()
  }
}
