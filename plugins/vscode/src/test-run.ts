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
  return (!include || include.includes(parent) || include.includes(item)) &&
    !exclude?.includes(parent) && !exclude?.includes(item)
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
