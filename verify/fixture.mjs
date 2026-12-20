import {execFileSync} from 'node:child_process'
import {readFileSync, writeFileSync} from 'node:fs'
import {basename, join} from 'node:path'
import {moduleCompiler} from '../tests/fixture.mjs'
import {localCompiler} from '../tools/local-compiler.mjs'
import {takeCompiler} from '../tools/standalone.mjs'

/** Selects the compiler and checks links across optimization levels. */
export function fixture(work) {
  const args = process.argv.slice(2)
  const selected = takeCompiler(args) ?? localCompiler()
  const optimized = selected && args.length === 1 && args[0] === '--optimized'
  if (args.length && !optimized) {
    throw new Error(`Usage: node verify/${basename(process.argv[1])} [--compiler FILE.wasm ] [--optimized]`)
  }
  // Share compiled code while giving every producer and consumer its own WASI instance and files.
  const build = moduleCompiler(work, selected, {precompile: true})
  const peer = optimized ? (...args) => optimize(build(...args)) : null

  // A provider may also occur in a cross-link matrix or as an independent cast fixture.
  const copies = new Map()
  const results = new WeakSet()
  function optimize(bytes) {
    if (results.has(bytes)) return bytes
    const key = bytes.toString('base64')
    if (!copies.has(key)) {
      // Some wasm-opt launchers truncate binary stdout at a newline.
      const input = join(work, `input-${copies.size}.wasm`)
      const path = join(work, `optimized-${copies.size}.wasm`)
      writeFileSync(input, bytes, {flag: 'wx'})
      // Only enable features supported by the Node host that links the optimized modules.
      execFileSync('wasm-opt', [input, '-O3', '--enable-gc', '--enable-reference-types',
        '--enable-multivalue', '--enable-tail-call', '--enable-bulk-memory', '--enable-simd',
        '--enable-mutable-globals', '--enable-sign-ext', '--enable-nontrapping-float-to-int',
        '--enable-extended-const', '--enable-exception-handling', '-o', path])
      const output = readFileSync(path)
      copies.set(key, output)
      results.add(output)
    }
    return copies.get(key)
  }

  // Keep standalone verification independent of the bootstrap optimizer.
  function variants(bytes) {
    if (optimized) {
      const other = optimize(bytes)
      return other.equals(bytes) ? [bytes] : [bytes, other]
    }
    return [bytes]
  }

  function directions(create) {
    const own = create(build)
    if (!peer) return [[own, own]]
    const other = create(peer)
    const pairs = [[own, own], [own, other], [other, own]]
    if (optimized) pairs.push([other, other])
    return pairs
  }
  return {build, peer, variants, directions, compiler: selected}
}
