import {createHash} from 'node:crypto'
import {linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'

const releases = 'https://github.com/dialect-x/dx/releases'
const [version, sha256] = readFileSync(new URL('./seed.txt', import.meta.url), 'utf8').trim().split(/\s+/)

async function download(request, url, signal) {
  const response = await request(url, {signal})
  if (!response.ok) {
    throw new Error(`No compiler asset at ${url} (HTTP ${response.status}). Supply a local SEED.wasm instead.`)
  }
  return Buffer.from(await response.arrayBuffer())
}

/** Verifies the release command against this checkout's recorded digest. */
export async function pinnedSeed(request = fetch) {
  const bytes = await download(request, `${releases}/download/${version}/dx.wasm`, AbortSignal.timeout(30000))
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) {
    throw new Error(`Compiler seed checksum mismatch for ${version}`)
  }
  return bytes
}

/** Checks the downloaded compiler against the checksum from the same release channel. */
export async function latestSeed(request = fetch) {
  const url = releases + '/latest/download/dx.wasm'
  const signal = AbortSignal.timeout(30000)
  const [bytes, checksum] = await Promise.all([download(request, url, signal), download(request, url + '.sha256', signal)])
  const digest = createHash('sha256').update(bytes).digest('hex')
  if (checksum.toString('utf8').trimEnd() !== digest + '  dx.wasm') {
    throw new Error('Compiler seed checksum mismatch. Retry the download or supply a trusted local SEED.wasm.')
  }
  return bytes
}

// Publish complete bytes without replacing a compiler installed by another process.
async function install(output) {
  if (lstatSync(output, {throwIfNoEntry: false})) throw new Error('Output already exists: ' + output)
  const bytes = await pinnedSeed()
  const dir = dirname(output)
  mkdirSync(dir, {recursive: true})
  const stage = mkdtempSync(join(dir, '.seed-'))
  try {
    const file = join(stage, 'dx.wasm')
    writeFileSync(file, bytes, {flag: 'wx'})
    linkSync(file, output)
  } finally {
    rmSync(stage, {recursive: true, force: true})
  }
  console.log(`Installed dX ${version} seed at ${output}`)
}

if (import.meta.main) {
  const files = process.argv.slice(2)
  const [output = fileURLToPath(new URL('../lib/dx.wasm', import.meta.url))] = files
  try {
    if (files.length === 1 && output === '--prepare') {
      const {prepareDiscovery} = await import('./test-discovery.mjs')
      prepareDiscovery()
      console.log('Prepared dX test discovery')
    } else if (!output || output.startsWith('-') || files.length > 1) {
      console.error('Usage: node tools/seed.mjs [OUTPUT.wasm | --prepare]')
      process.exitCode = output === '--help' ? 0 : 2
    } else await install(output)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
