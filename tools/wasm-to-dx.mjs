import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {isAbsolute, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {compileMoonBit} from './moonbit.mjs'
import {localCompiler} from './local-compiler.mjs'
import {toolModule, takeCompiler} from './standalone.mjs'

/**
 * Builds a reusable Wasm reader and removes the temporary build directory.
 */
export function buildReader(compiler) {
  const source = fileURLToPath(new URL('./wasm-to-dx.dx', import.meta.url))
  if (compiler) return toolModule(compiler, source)
  const work = mkdtempSync(join(tmpdir(), 'dx-wasm-reader-'))
  try {
    const client = readFileSync(source, 'utf8')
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
 * Recovers dX source from a Wasm file and optional export names.
 * @returns The command status and output streams without exiting the process.
 */
export function runRecovery(args, loadReader = buildReader) {
  if (args.length === 0) {
    return {status: 2, stderr: 'Usage: node tools/wasm-to-dx.mjs [--compiler FILE.wasm] FILE [EXPORT ...]\n', stdout: ''}
  }
  try {
    const bytes = readFileSync(args[0])
    return {status: 0, stdout: recover(loadReader(), bytes, args.slice(1)) + '\n', stderr: ''}
  } catch (error) {
    return {status: 1, stderr: error.message + '\n', stdout: ''}
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  let compiler
  try {
    compiler = takeCompiler(args) ?? process.env.DX_COMPILER
    if (compiler && !isAbsolute(compiler)) throw new Error('DX_COMPILER must be an absolute path.')
  } catch (error) {
    console.error(error.message)
    process.exit(2)
  }
  const result = runRecovery(args, () => buildReader(compiler || localCompiler()))
  process.stdout.write(result.stdout)
  process.stderr.write(result.stderr)
  process.exitCode = result.status
}
