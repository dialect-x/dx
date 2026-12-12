import {readFileSync} from 'node:fs'
import {getSystemErrorMessage} from 'node:util'

const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})
export class SourceError extends Error {}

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
