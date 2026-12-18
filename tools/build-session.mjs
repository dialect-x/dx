import {once} from 'node:events'
import {lstatSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {createInterface} from 'node:readline'
import {standaloneSession} from './standalone-session.mjs'
import {checkoutCompiler, printWat, validateWithWasmtime} from './standalone.mjs'

const [entry, output, format, selected, workspace, seed, mode] = process.argv.slice(2)
const standalone = selected || await checkoutCompiler()
// The shell checked the seed, but only this process knows the rebuilt compiler path.
if (seed) {
  let previous
  // Leave inaccessible paths to the per-request output check.
  try { previous = statSync(output, {bigint: true, throwIfNoEntry: false}) } catch {}
  if (previous && sameFile(previous, standalone)) {
    console.error('Invalid output path: ' + output)
    process.exit(2)
  }
}
const session = standaloneSession(standalone, entry, workspace)
const plain = mode === '--module'

function sameFile(previous, path) {
  const input = statSync(path, {bigint: true})
  return previous.dev === input.dev && previous.ino === input.ino
}

async function build() {
  const reply = await session.build(plain)
  if (!reply.ok) return reply

  // Assemble privately on the output filesystem, then publish in one rename.
  const work = mkdtempSync(join(dirname(output), '.dx-build-'))
  try {
    const path = join(work, 'command.' + format)
    const inputs = [standalone, entry, ...reply.sources]
    const bytes = Buffer.from(reply.wasm, 'base64')
    const binary = join(work, 'command.wasm')
    writeFileSync(binary, bytes, {flag: 'wx'})
    if (!WebAssembly.validate(bytes)) validateWithWasmtime(binary, bytes)
    if (format === 'wat') printWat(binary, path)
    const previous = lstatSync(output, {bigint: true, throwIfNoEntry: false})
    if (previous) {
      if (seed) inputs.push(seed)
      if (!previous.isFile() || inputs.some(file => sameFile(previous, file))) {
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
  session.close()
}
