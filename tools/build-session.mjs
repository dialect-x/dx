import {once} from 'node:events'
import {lstatSync, mkdtempSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {basename, dirname, join} from 'node:path'
import {replaceOutput} from './artifact.mjs'
import {protocolLines, standaloneSession} from './standalone-session.mjs'
import {checkoutCompiler, printWat, validateWithWasmtime} from './standalone.mjs'

const [entry, output, format, selected, workspace, seed, mode, image] = process.argv.slice(2)
const standalone = selected || await checkoutCompiler()
// A redirected native session already checked the destination before reading its first request.
if (seed && !image) {
  let previous
  // Leave inaccessible paths to the per-request output check.
  try { previous = statSync(output, {bigint: true, throwIfNoEntry: false}) } catch {}
  if (previous && sameFile(previous, standalone)) {
    console.error('Invalid output path: ' + output)
    process.exit(2)
  }
}
const session = standaloneSession(image || standalone, entry, workspace, {builder: true})
const plain = mode === '--module'

function sameFile(previous, path) {
  const input = statSync(path, {bigint: true})
  return previous.dev === input.dev && previous.ino === input.ino
}

async function build(line) {
  const reply = await session.request(plain ? 'module' + line.slice('build'.length) : line)
  if (!reply.ok) return reply

  // Assemble privately on the output filesystem, then publish in one rename.
  const work = mkdtempSync(join(dirname(output), '.dx-build-'))
  try {
    const path = join(work, 'command.' + format)
    const draft = line === 'build' ? undefined : reply.sources.shift()
    const inputs = [standalone, entry, ...reply.sources]
    const {bytes} = reply
    const binary = join(work, 'command.wasm')
    writeFileSync(binary, bytes, {flag: 'wx'})
    if (!WebAssembly.validate(bytes)) validateWithWasmtime(binary, bytes)
    if (format === 'wat') printWat(binary, path)
    // A library reads its lockfile even when it is absent.
    if (basename(output) === 'dx.lock' && reply.sources.some(file => basename(file) === 'lib.dx') &&
        sameFile(statSync(dirname(output), {bigint: true}), dirname(entry))) {
      throw new Error('Invalid output path: ' + output)
    }
    if (draft) {
      const parent = statSync(dirname(draft), {bigint: true})
      if (!parent.isDirectory() || (basename(output) === basename(draft) && sameFile(parent, dirname(output)))) {
        throw new Error('Invalid output path: ' + output)
      }
      if (lstatSync(draft, {throwIfNoEntry: false})) inputs.push(draft)
    }
    const previous = lstatSync(output, {bigint: true, throwIfNoEntry: false})
    if (previous) {
      if (seed) inputs.push(seed)
      if (!previous.isFile() || inputs.some(file => sameFile(previous, file))) {
        throw new Error('Invalid output path: ' + output)
      }
    }
    replaceOutput(path, output)
    return {ok: true}
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}

try {
  for await (const line of protocolLines(process.stdin)) {
    let reply
    try {
      reply = line === 'build' || line.startsWith('build-import ') ? await build(line) : {ok: false, diagnostic: 'expected build'}
    } catch (error) {
      reply = {ok: false, diagnostic: error.stderr?.toString().trim() || error.message}
    }
    if (!process.stdout.write(JSON.stringify(reply) + '\n')) await once(process.stdout, 'drain')
  }
} finally {
  session.close()
}
