import {execFileSync} from 'node:child_process'
import {basename} from 'node:path'
import {moduleCompiler} from '../tests/fixture.mjs'
import {takeCompiler} from '../tools/standalone.mjs'

/** Selects the compiler and optionally builds both sides of a cross-compiler link. */
export function fixture(work) {
  const args = process.argv.slice(2)
  const selected = takeCompiler(args)
  const cross = selected && args.length === 1 && args[0] === '--cross'
  if (args.length && !cross) {
    throw new Error(`Usage: node verify/${basename(process.argv[1])} [--compiler FILE.wasm [--cross]]`)
  }
  const build = moduleCompiler(work, selected)
  const peer = cross ? moduleCompiler(work, null) : null

  // Keep standalone verification independent of the bootstrap optimizer.
  function variants(bytes) {
    if (selected) return [bytes]
    const optimized = execFileSync('moon-wasm-opt',
      ['-', '-O3', '--all-features', '--disable-custom-descriptors', '-o', '-'], {input: bytes})
    return [bytes, optimized]
  }

  function directions(create) {
    const own = create(build)
    if (!peer) return [[own, own]]
    const other = create(peer)
    return [[own, own], [own, other], [other, own]]
  }
  return {build, peer, variants, directions}
}
