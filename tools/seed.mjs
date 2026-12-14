import {createHash} from 'node:crypto'

/** Checks the downloaded compiler against the checksum from the same release channel. */
export async function latestSeed(request = fetch) {
  const url = 'https://github.com/mirek/dx/releases/latest/download/dx.wasm'
  const signal = AbortSignal.timeout(30000)
  async function download(path) {
    const response = await request(path, {signal})
    if (!response.ok) {
      throw new Error(`No compiler asset at ${path} (HTTP ${response.status}). Supply a local SEED.wasm instead.`)
    }
    return Buffer.from(await response.arrayBuffer())
  }
  const [bytes, checksum] = await Promise.all([download(url), download(url + '.sha256')])
  const digest = createHash('sha256').update(bytes).digest('hex')
  if (checksum.toString('utf8').trimEnd() !== digest + '  dx.wasm') {
    throw new Error('Compiler seed checksum mismatch. Retry the download or supply a trusted local SEED.wasm.')
  }
  return bytes
}
