import {bounded} from './bridge'

const endpoint = 'https://api.github.com/repos/dialect-x/dx/releases/'
const assetName = 'dx-tools.tar.gz'
const limit = 16 * 1024 * 1024

/** Identifies a stable dX archive independently of the mutable latest release link. */
export interface Release {
  version: string
  asset: number | 'offline'
  digest: string
  size: number
}

/** Accepts exact stable release tags for the compiler picker and release requests. */
export function stableTag(value: unknown): value is string {
  return typeof value === 'string' && /^v(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(value)
}

/** Reads the trusted archive selection printed by the command-line installer. */
export function offlineSelection(value: string) {
  const match = /^--release +([^ ]+) +--sha256 +([a-f0-9]{64})$/.exec(value)
  if (match && stableTag(match[1])) return {version: match[1], digest: match[2]}
}

/** Bounds local file reads and remote downloads before allocating the archive. */
export function validSize(size: number) {
  return Number.isSafeInteger(size) && size > 0 && size <= limit
}

/** Accepts a local archive only for workspace storage and verification, never as a GitHub asset. */
export function valid(input: unknown, workspace = false): input is Release {
  const release = input as Release | null
  return !!release && stableTag(release.version) &&
    typeof release.digest === 'string' && /^[a-f0-9]{64}$/.test(release.digest) &&
    (release.asset === 'offline' ? workspace : Number.isSafeInteger(release.asset) && release.asset > 0) &&
    validSize(release.size)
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

/** Resolves an exact tag or the latest stable release after an explicit user request. */
export async function published(signal: AbortSignal, tag?: string) {
  if (tag !== undefined && !stableTag(tag)) throw new Error('Expected a stable dX release tag')
  const bytes = await request(tag ? 'tags/' + tag : 'latest', 'application/vnd.github+json', 1024 * 1024, signal)
  const release = metadata(JSON.parse(new TextDecoder().decode(bytes)))
  if (tag && release.version !== tag) throw new Error('GitHub returned a different dX release than ' + tag)
  return release
}

/** Downloads the exact release asset selected by the user. */
export async function download(release: Release, signal: AbortSignal) {
  if (!valid(release)) throw new Error('Invalid dX release metadata')
  return request('assets/' + release.asset, 'application/octet-stream', release.size, signal)
}

/** Checks every downloaded, selected or previously stored archive before it reaches the compiler. */
export async function verify(release: Release, bytes: Uint8Array<ArrayBuffer>) {
  if (!valid(release, true) || bytes.length !== release.size) throw new Error('Unexpected dX compiler archive size')
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const digest = Array.from(hash, b => b.toString(16).padStart(2, '0')).join('')
  if (digest !== release.digest) throw new Error('The dX compiler archive did not match the expected SHA-256 digest')
}
