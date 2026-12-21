import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {compileStandalone, compilerFrames} from './standalone.mjs'

/** Builds sibling tools or fixtures in one compiler and writes their binaries after checking every frame. */
export function buildSiblings(compiler, root, kind, names, destination) {
  const [first, ...rest] = names.map(name => name + '.dx')
  const bytes = compileStandalone(compiler, join(root, first), kind,
    {names: rest.length ? ['--', '--batch', ...rest] : []})
  const frames = compilerFrames(bytes, names.length, kind + ' batch')
  for (const result of frames) if (result.error) throw new Error(result.error)
  for (const [i, name] of names.entries()) writeFileSync(join(destination, name + '.wasm'), frames[i], {flag: 'wx'})
}
