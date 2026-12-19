import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {toolModule, takeCommandCompiler} from './standalone.mjs'
import {transfer} from './transfer.mjs'

/** Builds the cached reader with the selected command. */
export function buildReader(compiler) {
  return compileReader(source => toolModule(compiler, source))
}

/** Compiles the reader by path and shares one transfer page for input, labels and output. */
export function compileReader(compile) {
  const source = fileURLToPath(new URL('./wasm-to-dx.dx', import.meta.url))
  const api = new WebAssembly.Instance(compile(source)).exports
  const {input, readText} = transfer(api)

  function labels(names) {
    const selection = api.labels(names.length)
    names.forEach((name, i) => api['set-label'](selection, i, input(Buffer.from(name))))
    return selection
  }

  return {input, labels, recover: api.recover, readText}
}

function recover(reader, binary, names, customDescriptors) {
  const [failed, value] = reader.recover(reader.input(binary), reader.labels(names), customDescriptors)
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
  const usage = 'Usage: dx recover [--compiler FILE.wasm] [--wat] [--custom-descriptors] (FILE.wasm | FILE.wat | -) [EXPORT ...]\n'
  if (args.length === 1 && ['-h', '--help'].includes(args[0])) {
    return {status: 0, stderr: '', stdout: usage + 'Write dX source for the whole module or selected exports to stdout.\n' +
      'Use - for binary stdin or --wat - for text stdin (WAT requires wasm-tools on PATH).\n' +
      'Use --custom-descriptors for cast branches between types in the same reference hierarchy.\n'}
  }
  let start = 0, wat = false, customDescriptors = false
  while (start < args.length) {
    if (args[start] === '--wat' && !wat) wat = true
    else if (args[start] === '--custom-descriptors' && !customDescriptors) customDescriptors = true
    else break
    ++start
  }
  const [path, ...names] = args.slice(start)
  if (!path || (path !== '-' && path.startsWith('-'))) return {status: 2, stderr: usage, stdout: ''}
  try {
    const bytes = readModule(path, wat)
    return {status: 0, stdout: recover(loadReader(), bytes, names, customDescriptors) + '\n', stderr: ''}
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
