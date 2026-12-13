import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {compileMoonBit} from './moonbit.mjs'

/**
 * Use to reuse the dX Wasm reader across recovery requests.
 * Compile the reader into a WebAssembly module and remove the temporary build directory.
 */
export function buildReader() {
  const work = mkdtempSync(join(tmpdir(), 'dx-wasm-reader-'))
  try {
    const client = readFileSync(new URL('./wasm-to-dx.dx', import.meta.url), 'utf8')
    return new WebAssembly.Module(compileMoonBit(work, client))
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}

function recover(module, binary, names) {
  const api = new WebAssembly.Instance(module).exports
  function readText(value) {
    const length = api.units(value)
    const chars = Array.from({length}, (_, i) => String.fromCharCode(api['unit-at'](value, i)))
    return chars.join('')
  }
  function buffer(bytes) {
    const target = api.buffer(bytes.length)
    bytes.forEach((byte, i) => api.put(target, i, byte))
    return target
  }
  const labels = api.labels(names.length)
  const encoder = new TextEncoder()
  names.forEach((name, index) => api['set-label'](labels, index, buffer(encoder.encode(name))))
  const [failed, value] = api.recover(buffer(binary), labels)
  const message = readText(value)
  if (failed) throw new Error(message)
  return message
}

/**
 * Use to recover dX source from a Wasm file and optional export names.
 * Return the command status and output streams without exiting the process.
 */
export function runRecovery(args, loadReader = buildReader) {
  if (args.length === 0) {
    return {status: 2, stderr: 'Usage: node tools/wasm-to-dx.mjs FILE [EXPORT ...]\n', stdout: ''}
  }
  try {
    const bytes = readFileSync(args[0])
    return {status: 0, stdout: recover(loadReader(), bytes, args.slice(1)) + '\n', stderr: ''}
  } catch (error) {
    return {status: 1, stderr: error.message + '\n', stdout: ''}
  }
}

if (import.meta.main) {
  const result = runRecovery(process.argv.slice(2))
  process.stdout.write(result.stdout)
  process.stderr.write(result.stderr)
  process.exitCode = result.status
}
