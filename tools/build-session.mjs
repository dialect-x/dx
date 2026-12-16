import {once} from 'node:events'
import {lstatSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {createInterface} from 'node:readline'
import {referenceCompiler, printWat, validateWithWasmtime} from './standalone.mjs'

const [entry, output, format, standalone, workspace, seed, mode] = process.argv.slice(2)
const session = standalone
  ? (await import('./standalone-session.mjs')).standaloneSession(standalone, entry, workspace)
  : undefined
const plain = mode === '--module'
const compile = session ? null : referenceCompiler().buildSession(entry, plain, format)

async function build() {
  const reply = await session?.build(plain)
  if (reply && !reply.ok) return reply

  // Assemble privately on the output filesystem, then publish in one rename.
  const work = mkdtempSync(join(dirname(output), '.dx-build-'))
  try {
    const path = join(work, 'command.' + format)
    const inputs = reply ? [standalone, entry, ...reply.sources] : compile(work)
    if (reply) {
      const bytes = Buffer.from(reply.wasm, 'base64')
      const binary = join(work, 'command.wasm')
      writeFileSync(binary, bytes, {flag: 'wx'})
      if (!WebAssembly.validate(bytes)) validateWithWasmtime(binary, bytes)
      if (format === 'wat') printWat(binary, path)
    }
    const previous = lstatSync(output, {throwIfNoEntry: false})
    if (previous) {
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
