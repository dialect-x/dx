import {readFileSync} from 'node:fs'
import {getSystemErrorMessage} from 'node:util'

const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})

/**
 * Use to discover test suites in a directory.
 * Match the dedicated dX test suffix.
 */
export function isTestFile(name) {
  return name.endsWith('.test.dx')
}

/**
 * Use to collect dX modules for compilation or documentation.
 * Exclude dedicated test suites from the source inventory.
 */
export function isModuleFile(name) {
  return name.endsWith('.dx') && !isTestFile(name)
}

/**
 * Use to distinguish source loading failures from compiler failures.
 * Catch this error to display a file read or decoding diagnostic.
 */
export class SourceError extends Error {}

/**
 * Use to load source for the checker.
 * Decode strict UTF-8 and report read or decoding failures with the file path.
 */
export function readFile(path) {
  let bytes
  try {
    bytes = readFileSync(path)
  } catch (error) {
    if (!(error.errno < 0)) throw error
    const reason = error.code === 'EISDIR' ? 'Is a directory' : getSystemErrorMessage(error.errno)
    throw new SourceError(`${path}: Failed to read file ${path}: ${reason[0].toUpperCase()}${reason.slice(1)} (os error ${-error.errno})`)
  }
  try {
    return decoder.decode(bytes)
  } catch {
    throw new SourceError(path + ': invalid UTF-8')
  }
}
