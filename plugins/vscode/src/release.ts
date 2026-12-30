import {bounded} from './bridge'

const endpoint = 'https://api.github.com/repos/dialect-x/dx/releases/'
const assetName = 'dx-tools.tar.gz'
const limit = 16 * 1024 * 1024

/** Identifies a stable dX archive independently of the mutable latest release link. */
export interface Release {
  version: string
  asset: number
  digest: string
  size: number
}

/** Checks the metadata used to name stored assets and construct GitHub requests. */
export function valid(input: unknown): input is Release {
  const release = input as Release | null
  return !!release && typeof release.version === 'string' && /^v\d+\.\d+\.\d+$/.test(release.version) &&
    typeof release.digest === 'string' && /^[a-f0-9]{64}$/.test(release.digest) &&
    Number.isSafeInteger(release.asset) && release.asset > 0 &&
    Number.isSafeInteger(release.size) && release.size > 0 && release.size <= limit
}

/** Selects the portable compiler from GitHub's published stable release metadata. */
export function metadata(input: unknown): Release {
  const data = input as {draft?: boolean, prerelease?: boolean, tag_name: string,
    assets?: {name: string, digest: string, id: number, size: number}[]}
  const candidates = Array.isArray(data?.assets) ? data.assets.filter(asset => asset?.name === assetName) : []
  const [asset] = candidates
  if (data?.draft !== false || data?.prerelease !== false || candidates.length !== 1 ||
      typeof asset.digest !== 'string' || !asset.digest.startsWith('sha256:')) {
    throw new Error('Expected a stable dX release with a published archive digest')
  }
  const result = {version: data.tag_name, asset: asset.id, digest: asset.digest.slice(7), size: asset.size}
  if (!valid(result)) throw new Error('Invalid dX release metadata')
  return result
}

async function request(path: string, accept: string, size: number, signal: AbortSignal) {
  const response = await fetch(endpoint + path, {headers: {Accept: accept}, signal, credentials: 'omit'})
  if (!response.ok || !response.body) throw new Error('GitHub returned HTTP ' + response.status)
  return bounded(response.body, size)
}

/** Finds the latest stable release after an explicit user request. */
export async function latest(signal: AbortSignal) {
  const bytes = await request('latest', 'application/vnd.github+json', 1024 * 1024, signal)
  return metadata(JSON.parse(new TextDecoder().decode(bytes)))
}

/** Downloads the exact release asset selected by the user. */
export async function download(release: Release, signal: AbortSignal) {
  if (!valid(release)) throw new Error('Invalid dX release metadata')
  return request('assets/' + release.asset, 'application/octet-stream', release.size, signal)
}

/** Checks every downloaded, selected or previously stored archive before it reaches the compiler. */
export async function verify(release: Release, bytes: Uint8Array<ArrayBuffer>) {
  if (!valid(release) || bytes.length !== release.size) throw new Error('Unexpected dX compiler archive size')
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const digest = Array.from(hash, b => b.toString(16).padStart(2, '0')).join('')
  if (digest !== release.digest) throw new Error('The dX compiler archive did not match the published SHA-256 digest')
}
