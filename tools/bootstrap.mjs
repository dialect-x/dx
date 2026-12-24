import {execFileSync} from 'node:child_process'
import {cpSync, lstatSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'
import {moduleSnapshot} from './check-source.mjs'
import {createCompiler} from './in-memory.mjs'
import {bootstrapHeap, compilerFeatures} from './standalone.mjs'

const {values: {module: adapter, help}, positionals} = parseArgs({
  allowPositionals: true, options: {module: {type: 'boolean'}, help: {type: 'boolean'}},
})
const [output, seed] = positionals
if (help || !output || seed === '' || positionals.length > 2) {
  console.error('Usage: node tools/bootstrap.mjs [--module] OUTPUT.wasm [SEED.wasm]')
  process.exit(help ? 0 : 2)
}

const entry = adapter ? 'compiler/adapter.dx' : 'compiler/lookup.dx'

function hasFunction(module, name) {
  return WebAssembly.Module.exports(module).some(item => item.kind === 'function' && item.name === name)
}

function isAdapter(module) {
  return WebAssembly.Module.imports(module).length === 0 &&
    hasFunction(module, 'build-command') && hasFunction(module, 'compile-module')
}

function fromCommand(bytes) {
  const work = mkdtempSync(join(tmpdir(), 'dx bootstrap '))
  try {
    // Limit the seed's WASI file access to a temporary copy of the dX sources.
    const cwd = join(work, 'source')
    for (const dir of ['compiler', 'std']) {
      cpSync(dir, join(cwd, dir), {
        recursive: true,
        filter: path => statSync(path).isDirectory() || path.endsWith('.dx'),
      })
    }
    const compiler = join(work, 'seed.wasm')
    writeFileSync(compiler, bytes, {flag: 'wx'})
    return execFileSync('wasmtime', [
      '-W', compilerFeatures, '-O', bootstrapHeap,
      '--dir', '.', compiler, '--std', '--entry', entry, adapter ? 'module' : 'build',
    ], {cwd, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit']})
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}

function bootstrap(bytes) {
  const module = new WebAssembly.Module(bytes)
  if (hasFunction(module, '_start')) return fromCommand(bytes)
  if (!isAdapter(module)) {
    throw new Error('Expected a dX command or an import-free in-memory compiler seed')
  }
  const host = createCompiler(module, moduleSnapshot('std'))
  const sources = host.snapshot(moduleSnapshot('compiler'))
  const result = adapter ? sources.compile(entry) : sources.buildCommand(entry)
  if (result.error) throw new Error(result.error)
  return result.bytes
}

function latestSeed() {
  const dir = mkdtempSync(join(tmpdir(), 'dx release '))
  try {
    const file = join(dir, 'dx.wasm')
    execFileSync('bash', [fileURLToPath(new URL('./seed.sh', import.meta.url)), '--latest', file])
    return readFileSync(file)
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
}

// Fail before downloading a seed or rebuilding, then create exclusively in case the path changes.
if (lstatSync(output, {throwIfNoEntry: false})) throw new Error('Output already exists: ' + output)
const result = bootstrap(seed ? readFileSync(seed) : latestSeed())
const compiled = new WebAssembly.Module(result)
if (adapter ? !isAdapter(compiled) : !hasFunction(compiled, '_start')) {
  throw new Error(adapter ? 'Expected an import-free compiler module' : 'Expected a WASI compiler command')
}
writeFileSync(output, result, {flag: 'wx'})
