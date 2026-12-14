import {execFileSync} from 'node:child_process'
import {readdirSync, readFileSync} from 'node:fs'
import {join} from 'node:path'
import {isModuleFile, readFile} from '../tools/check-source.mjs'

function snapshot(dir) {
  return Object.fromEntries(readdirSync(dir)
    .filter(isModuleFile)
    .map(file => [dir + '/' + file, readFile(dir + '/' + file)]))
}

/**
 * Captures a compiler seed and its library sources for tests without build tools.
 */
export function prepare(compiler, work) {
  const output = join(work, 'seed.wasm')
  execFileSync('./dx', ['build', '--compiler', compiler, '--module', 'compiler/adapter.dx', '-o', output])
  return {seed: readFileSync(output), sources: snapshot('compiler'), standardLibrary: snapshot('std')}
}
