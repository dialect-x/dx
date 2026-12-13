import {readdirSync} from 'node:fs'
import {readFile} from '../tools/check-source.mjs'

function snapshot(dir) {
  return Object.fromEntries(readdirSync(dir)
    .filter(file => file.endsWith('.dx') && !file.endsWith('_test.dx'))
    .map(file => [dir + '/' + file, readFile(dir + '/' + file)]))
}

/**
 * Use to prepare a compiler seed for a process without build tools.
 * Emit the compiler with its host interface and capture the compiler and library sources.
 */
export function prepare(emit) {
  const seed = emit('compiler/adapter.dx', [
    'lookup/compile', 'files', 'put', 'loader', 'names', 'name', 'message', 'bytes',
    'units', 'write', 'pack', 'length', 'read', 'size', 'byte',
  ])
  return {seed, sources: snapshot('compiler'), standardLibrary: snapshot('std')}
}
