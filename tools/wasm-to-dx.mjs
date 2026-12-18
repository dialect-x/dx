import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {toolModule, takeCommandCompiler} from './standalone.mjs'

/** Builds a reusable reader with a single transfer page for input, labels and output. */
export function buildReader(compiler) {
  const source = fileURLToPath(new URL('./wasm-to-dx.dx', import.meta.url))
  const api = new WebAssembly.Instance(toolModule(compiler, source)).exports
  const page = Buffer.from(api.memory.buffer)

  function input(bytes) {
    const target = api.buffer(bytes.length)
    for (let offset = 0; offset < bytes.length; offset += page.length) {
      api['copy-input'](target, offset, bytes.copy(page, 0, offset))
    }
    return target
  }

  function labels(names) {
    const selection = api.labels(names.length)
    names.forEach((name, i) => api['set-label'](selection, i, input(Buffer.from(name))))
    return selection
  }

  function readText(value) {
    const length = api.units(value)
    const capacity = page.length / 2
    let result = ''
    for (let offset = 0; offset < length; offset += capacity) {
      const count = Math.min(length - offset, capacity)
      api['copy-text'](value, offset, count)
      result += page.toString('utf16le', 0, count * 2)
    }
    return result
  }

  return {input, labels, recover: api.recover, readText}
}

function recover(reader, binary, names) {
  const [failed, value] = reader.recover(reader.input(binary), reader.labels(names))
  const message = reader.readText(value)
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
    compiler = await takeCommandCompiler(args)
  } catch (error) {
    console.error(error.message)
    process.exit(2)
  }
  const result = runRecovery(args, () => buildReader(compiler))
  process.stdout.write(result.stdout)
  process.stderr.write(result.stderr)
  process.exitCode = result.status
}
