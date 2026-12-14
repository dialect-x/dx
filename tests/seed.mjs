import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {moduleSnapshot} from '../tools/check-source.mjs'

/**
 * Captures a compiler seed and its library sources for tests without build tools.
 */
export function prepare(compiler, work) {
  const output = join(work, 'seed.wasm')
  execFileSync('./dx', ['build', '--compiler', compiler, '--module', 'compiler/adapter.dx', '-o', output])
  return {seed: readFileSync(output), sources: moduleSnapshot('compiler'), standardLibrary: moduleSnapshot('std')}
}
