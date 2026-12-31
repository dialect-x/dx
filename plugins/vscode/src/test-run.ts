import * as vscode from 'vscode'
import type {TestEvent, TestProgram} from './test-program'

/** Owns one worker for a single invocation with no filesystem or WASI imports. */
export interface TestWorker extends vscode.Disposable {
  /** Starts a test module and reports progress until the worker finishes or is terminated. */
  start(program: TestProgram, send: (event: TestEvent) => void, fail: (error: Error) => void): void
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

/** Terminates a worker on cancellation, timeout or completion, including the startup path. */
export async function runTests(worker: TestWorker, program: TestProgram, token: vscode.CancellationToken,
    progress: (event: Extract<TestEvent, {type: 'started' | 'result'}>) => void, limit = 10000) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let listener: vscode.Disposable | undefined
  let closed = false
  try {
    await new Promise<void>((resolve, reject) => {
      const watch = () => {
        clearTimeout(timer)
        timer = setTimeout(() => reject(new Error('dX test timed out.')), limit)
      }
      if (token.isCancellationRequested) throw new vscode.CancellationError()
      listener = token.onCancellationRequested(() => reject(new vscode.CancellationError()))
      watch()
      worker.start(program, event => {
        if (closed || token.isCancellationRequested) return
        if (event.type === 'done') return resolve()
        if (event.type === 'error') return reject(new Error(event.message))
        watch()
        try {
          progress(event)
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
