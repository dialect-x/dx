import {readdirSync} from 'node:fs'
import {isModuleFile, readFile} from '../tools/check-source.mjs'

function snapshot(dir) {
  return Object.fromEntries(readdirSync(dir)
    .filter(isModuleFile)
    .map(file => [dir + '/' + file, readFile(dir + '/' + file)]))
}

/**
 * Captures a compiler seed and its library sources for tests without build tools.
 */
export function prepare(emit) {
  const seed = emit('compiler/adapter.dx', [
    'lookup/compile', 'files', 'put', 'loader', 'names', 'name', 'message', 'bytes',
    'units', 'write', 'pack', 'length', 'read', 'size', 'byte',
  ])
  return {seed, sources: snapshot('compiler'), standardLibrary: snapshot('std')}
}
