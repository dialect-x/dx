// Cache the compiled suite and source locations together. Never cache results.
import {execFileSync} from 'node:child_process'
import {createHash, randomUUID} from 'node:crypto'
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {compilerBinary, createCompilerSession} from './compiler-session.mjs'

const cacheDir = fileURLToPath(new URL('../_build/dx-tests-v1/', import.meta.url))
const hash = data => createHash('sha256').update(data).digest('hex')
const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})

function cached(path, entry, compiler, list, block) {
  try {
    const {digest, suite} = JSON.parse(readFileSync(path, 'utf8'))
    if (suite.compiler !== compiler || !Object.hasOwn(suite.inputs, entry) ||
        (!list && suite.wasm === null) || hash(JSON.stringify(suite)) !== digest) return
    for (const [file, expected] of Object.entries(suite.inputs)) {
      if (expected === null ? existsSync(file) : hash(file === entry && block ? block.source : readFileSync(file)) !== expected) return
    }
    const module = list ? null : new WebAssembly.Module(Buffer.from(suite.wasm, 'base64'))
    return {tests: suite.tests, module}
  } catch {
    // Missing inputs need a fresh diagnostic. An unreadable record is a miss.
  }
}

function save(path, suite) {
  const temp = path + '.' + randomUUID()
  try {
    mkdirSync(cacheDir, {recursive: true})
    const digest = hash(JSON.stringify(suite))
    writeFileSync(temp, JSON.stringify({digest, suite}), {mode: 0o600})
    renameSync(temp, path)
  } catch {
    try { rmSync(temp, {force: true}) } catch {}
  }
}

export function testCompiler() {
  const binary = compilerBinary()
  const compiler = hash(binary)
  let session, inputs
  function read(file) {
    const bytes = readFileSync(file)
    inputs[resolve(file)] = hash(bytes)
    try { return decoder.decode(bytes) }
    catch { throw new Error(file + ': invalid UTF-8') }
  }
  return (file, list, block) => {
    const entry = resolve(file)
    const key = block ? entry + '\0' + block.index : entry
    const path = join(cacheDir, hash(key) + '.json')
    const hit = cached(path, entry, compiler, list, block)
    if (hit) return hit
    inputs = Object.create(null)
    session ??= createCompilerSession(read, binary, (path, present) => {
      if (!present) inputs[resolve(path)] = null
    })
    if (block) inputs[entry] = hash(block.source)
    const [wat, tests] = JSON.parse(block
      ? session.test_block(file, block.source, list)
      : session.tests(file, list))
    if (block && !tests.length) return {tests, module: null}
    const bytes = list || !tests.length ? null :
      execFileSync('wasm-tools', ['parse', '-'], {input: wat, maxBuffer: 256 * 1024 * 1024})
    const module = bytes ? new WebAssembly.Module(bytes) : null
    save(path, {compiler, inputs, tests, wasm: bytes?.toString('base64') ?? null})
    return {tests, module}
  }
}
