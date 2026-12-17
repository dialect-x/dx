import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {toolModule, takeCompiler} from './standalone.mjs'

/**
 * Builds a reusable Wasm reader.
 */
export function buildReader(compiler) {
  const source = fileURLToPath(new URL('./wasm-to-dx.dx', import.meta.url))
  return toolModule(compiler, source)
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

function readModule(path, wat) {
  if (!wat && !path.endsWith('.wat')) return readFileSync(path === '-' ? 0 : path)
  // Keep the filename in assembler diagnostics and accept modules beyond the default 1 MiB pipe limit.
  const result = spawnSync('wasm-tools', ['parse', '--', path], {
    stdio: [path === '-' ? 'inherit' : 'ignore', 'pipe', 'pipe'], maxBuffer: Infinity,
  })
  if (result.error?.code === 'ENOENT') throw new Error('Recovering WAT requires wasm-tools on PATH.')
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(result.stderr.toString().trimEnd() || `Could not assemble ${path}`)
  return result.stdout
}

/**
 * Recovers dX source from a Wasm binary or WAT file and optional export names.
 * @returns The command status and output streams without exiting the process.
 */
export function runRecovery(args, loadReader = buildReader) {
  const usage = 'Usage: dx recover [--compiler FILE.wasm] [--wat] (FILE.wasm | FILE.wat | -) [EXPORT ...]\n'
  if (args.length === 1 && ['-h', '--help'].includes(args[0])) {
    return {status: 0, stderr: '', stdout: usage + 'Write dX source for the whole module or selected exports to stdout.\n' +
      'Use - for binary stdin or --wat - for text stdin (WAT requires wasm-tools on PATH).\n'}
  }
  const wat = args[0] === '--wat'
  const [path, ...names] = wat ? args.slice(1) : args
  if (!path || (path !== '-' && path.startsWith('-'))) return {status: 2, stderr: usage, stdout: ''}
  try {
    const bytes = readModule(path, wat)
    return {status: 0, stdout: recover(loadReader(), bytes, names) + '\n', stderr: ''}
  } catch (error) {
    return {status: 1, stderr: error.message + '\n', stdout: ''}
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  let compiler
  try {
    compiler = takeCompiler(args)
  } catch (error) {
    console.error(error.message)
    process.exit(2)
  }
  const result = runRecovery(args, () => buildReader(compiler))
  process.stdout.write(result.stdout)
  process.stderr.write(result.stderr)
  process.exitCode = result.status
}
