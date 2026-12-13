import {execFileSync} from 'node:child_process'
import {cpSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const [output, seed] = process.argv.slice(2)
if (!output || output === '--help' || process.argv.length > 4) {
  console.error('Usage: node tools/bootstrap.mjs OUTPUT.wasm [SEED.wasm]')
  process.exit(output === '--help' ? 0 : 2)
}

async function latestSeed() {
  const url = 'https://github.com/mirek/dx/releases/latest/download/dx.wasm'
  const response = await fetch(url, {signal: AbortSignal.timeout(30000)})
  if (!response.ok) {
    throw new Error(`No compiler seed at ${url} (HTTP ${response.status}). Supply a local SEED.wasm instead.`)
  }
  return new Uint8Array(await response.arrayBuffer())
}

const bytes = seed ? readFileSync(seed) : await latestSeed()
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
  const result = execFileSync('wasmtime', [
    '-W', 'gc=y,function-references=y,tail-call=y,exceptions=y',
    '--dir', '.', compiler, '--std', '--entry', 'compiler/lookup.dx', 'build',
  ], {cwd, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit']})
  const exports = WebAssembly.Module.exports(new WebAssembly.Module(result))
  if (!exports.some(item => item.name === '_start' && item.kind === 'function')) {
    throw new Error('Expected a WASI compiler command')
  }
  writeFileSync(output, result, {flag: 'wx'})
} finally {
  rmSync(work, {recursive: true, force: true})
}
