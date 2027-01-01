import {ConsoleStdout, File, OpenFile} from '@bjorn3/browser_wasi_shim'
import {start} from './wasi'

/** Carries the active command and its literal argument vector, including the program name. */
export interface CommandProgram {
  bytes: Uint8Array<ArrayBuffer>
  args: string[]
}

/** Preserves both text streams and the exit status, including an explicit nonzero exit. */
export interface CommandResult {
  status: number
  stdout: string
  stderr: string
}

const imports = new Set(['args_sizes_get', 'args_get', 'fd_write', 'proc_exit'])
const limit = 1024 * 1024

/** Runs a text command in a disposable worker with no directory or environment grants. */
export function executeCommand(program: CommandProgram): CommandResult {
  const module = new WebAssembly.Module(program.bytes)
  for (const {module: namespace, kind, name} of WebAssembly.Module.imports(module)) {
    if (kind !== 'function' || namespace !== 'wasi_snapshot_preview1' || !imports.has(name)) {
      throw new Error('This command needs ' + namespace + '.' + name + '. Use dx run in a terminal.')
    }
  }
  if (!WebAssembly.Module.exports(module).some(item => item.kind === 'function' && item.name === '_start')) {
    throw new Error('Open a dX command with a main function.')
  }
  let available = limit
  function channel() {
    const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})
    let text = ''
    const fd = new ConsoleStdout(bytes => {
      available -= bytes.byteLength
      if (available < 0) throw new Error('The dX command exceeded 1 MiB of output.')
      text += decoder.decode(bytes, {stream: true})
    })
    return {fd, finish: () => text + decoder.decode()}
  }
  const out = channel()
  const err = channel()
  const input = new OpenFile(new File([], {readonly: true}))
  const status = start(module, program.args, [input, out.fd, err.fd])
  return {status, stdout: out.finish(), stderr: err.finish()}
}
