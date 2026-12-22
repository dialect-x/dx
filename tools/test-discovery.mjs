import {existsSync, readFileSync, readdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {bootstrapHeap, preparedToolModule, toolModule} from './standalone.mjs'
import {transfer} from './transfer.mjs'

const entry = fileURLToPath(new URL('./test-discovery.dx', import.meta.url))
const seed = fileURLToPath(new URL('../lib/dx.wasm', import.meta.url))

/** Prepares the checkout's test discovery module with its installed seed. */
export function prepareDiscovery() {
  toolModule(seed, entry, undefined, bootstrapHeap)
}

/** Uses a current checkout module if preparation already built it. */
export function preparedDiscovery(seedDigest) {
  if (!existsSync(seed) || !existsSync(entry)) return
  const module = preparedToolModule(seed, entry, seedDigest)
  if (module) return testDiscovery(module)
}

/** Discovers regular test suites using dX with the host's directory reads and path rules. */
export function testDiscovery(module) {
  let root, visit
  const api = new WebAssembly.Instance(module, {discovery: {
    list(relative, entries) {
      const path = readText(relative)
      for (const entry of readdirSync(path === '.' ? root : join(root, path), {withFileTypes: true})) {
        if (entry.isDirectory() || entry.isFile()) {
          api['add-entry'](entries, inputText(entry.name), entry.isDirectory())
        }
      }
    },
    visit(relative) { visit(join(root, readText(relative))) },
  }}).exports
  const {inputText, readText} = transfer(api)
  return (path, accept) => {
    const previousRoot = root
    const previousVisit = visit
    root = path
    visit = accept
    try {
      api.discover()
    } finally {
      root = previousRoot
      visit = previousVisit
    }
  }
}

/** Loads the installed discovery module when the distribution includes it. */
export function bundledDiscovery() {
  let bytes
  try {
    bytes = readFileSync(new URL('../lib/test-discovery.wasm', import.meta.url))
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
  return testDiscovery(new WebAssembly.Module(bytes))
}
