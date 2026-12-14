import {execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {lstatSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {compilerBinary, createCompilerSession} from './compiler-session.mjs'
import {readFile} from './check-source.mjs'
import {printWat, validateWithWasmtime} from './standalone.mjs'

const [entry, output, format, standalone, workspace, seed, mode] = process.argv.slice(2)
const session = standalone
  ? (await import('./standalone-session.mjs')).standaloneSession(standalone, entry, workspace)
  : undefined
const assembler = fileURLToPath(new URL('./assemble-command.sh', import.meta.url))
const plain = mode === '--module'
const sources = new Set()
let selected, compiler

function compile() {
  // Recheck the compiler on every edit.
  // Never run a previously selected compiler when the current build fails.
  const bytes = compilerBinary({recover: true})
  if (!selected?.equals(bytes)) {
    compiler = createCompilerSession(path => {
      sources.add(path)
      return readFile(path)
    }, bytes)
    selected = bytes
  }
  sources.clear()
  const source = readFile(entry)
  if (plain) return compiler.compile_module(entry, source)
  return format === 'wat'
    ? compiler.compile_command(entry, source)
    : compiler.compile_command_fixture(entry, source)
}

async function build() {
  const reply = await session?.build(plain)
  if (reply && !reply.ok) return reply
  const result = reply ? 'wasm:' + reply.wasm : compile()

  // Assemble privately on the output filesystem, then publish in one rename.
  const work = mkdtempSync(join(dirname(output), '.dx-build-'))
  try {
    const path = join(work, 'command.' + format)
    if (result.startsWith('wasm:')) {
      const bytes = Buffer.from(result.slice(5), 'base64')
      const binary = join(work, 'command.wasm')
      writeFileSync(binary, bytes, {flag: 'wx'})
      if (reply && !WebAssembly.validate(bytes)) validateWithWasmtime(binary, bytes)
      if (format === 'wat') printWat(binary, path)
    } else {
      writeFileSync(join(work, 'command.wat'), result + '\n', {flag: 'wx'})
      if (format === 'wasm') execFileSync('bash', ['-eu', assembler, work, ''], {stdio: 'pipe'})
    }
    const previous = lstatSync(output, {throwIfNoEntry: false})
    if (previous) {
      const inputs = reply ? [standalone, entry, ...reply.sources] : [entry, ...sources]
      if (seed) inputs.push(seed)
      if (!previous.isFile() || inputs.some(file => {
        const input = statSync(file)
        return previous.dev === input.dev && previous.ino === input.ino
      })) {
        throw new Error('Invalid output path: ' + output)
      }
    }
    renameSync(path, output)
    return {ok: true}
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}

try {
  for await (const line of createInterface({input: process.stdin, crlfDelay: Infinity})) {
    let reply
    try {
      reply = line === 'build' ? await build() : {ok: false, diagnostic: 'expected build'}
    } catch (error) {
      reply = {ok: false, diagnostic: error.stderr?.toString().trim() || error.message}
    }
    if (!process.stdout.write(JSON.stringify(reply) + '\n')) await once(process.stdout, 'drain')
  }
} finally {
  session?.close()
}
