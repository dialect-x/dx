import {isAbsolute} from 'node:path'
import {fileURLToPath} from 'node:url'

// The launcher and its workers can run in different working directories.
const custom = process.env.DX_CACHE_DIR
if (custom && !isAbsolute(custom)) throw new Error('DX_CACHE_DIR must be an absolute path')

/** Selects the root for reusable compiler and launcher caches. */
export const cacheDir = custom || fileURLToPath(new URL('../_build/', import.meta.url))
