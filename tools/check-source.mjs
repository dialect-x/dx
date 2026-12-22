import {readdirSync, readFileSync} from 'node:fs'
import {getSystemErrorMessage} from 'node:util'

const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})

/**
 * Checks whether a filename ends in `.test.dx`.
 */
export function isTestFile(name) {
  return name.endsWith('.test.dx')
}

/**
 * Recognizes dX source modules and excludes dedicated test suites.
 */
export function isModuleFile(name) {
  return name.endsWith('.dx') && !isTestFile(name)
}

/**
 * Reports a file read or decoding failure.
 */
export class SourceError extends Error {}

/** Reads the bytes of a source file and includes its path in any I/O diagnostic. */
export function readSourceBytes(path) {
  const label = path === 0 ? '<stdin>' : path
  try {
    return readFileSync(path)
  } catch (error) {
    if (!(error.errno < 0)) throw error
    const reason = error.code === 'EISDIR' ? 'Is a directory' : getSystemErrorMessage(error.errno)
    throw new SourceError(`${label}: Failed to read file ${label}: ${reason[0].toUpperCase()}${reason.slice(1)} (os error ${-error.errno})`)
  }
}

/** Decodes source as strict UTF-8 and preserves an initial byte order mark. */
export function decodeSource(path, bytes) {
  const label = path === 0 ? '<stdin>' : path
  try {
    return decoder.decode(bytes)
  } catch {
    throw new SourceError(label + ': invalid UTF-8')
  }
}

/** Reads a source file as strict UTF-8 and preserves an initial byte order mark. */
export function readFile(path) {
  return decodeSource(path, readSourceBytes(path))
}

/** Reads the dX modules under a source directory for an in-memory compiler. */
export function moduleSnapshot(dir) {
  const files = readdirSync(dir, {recursive: true, withFileTypes: true})
    .filter(file => file.isFile() && isModuleFile(file.name))
    .map(file => file.parentPath + '/' + file.name)
  return Object.fromEntries(files.map(path => [path, readFile(path)]))
}
