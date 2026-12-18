import assert from 'node:assert/strict'
import {createCompiler} from '../tools/in-memory.mjs'

const entry = 'compiler/adapter.dx'

/**
 * Rebuilds the compiler twice and checks that both modules are identical.
 * @returns A shared compiler instance wrapped for isolated source snapshots.
 */
export function rebuild({seed, sources, standardLibrary}) {
  let instance = loadAdapter({seed, sources, standardLibrary})
  for (let generation = 2; generation <= 3; generation++) {
    // Both generations need the declared memory export alongside the functions.
    const {bytes, error} = instance.compiler.compile(entry)
    assert.ifError(error)
    assert.equal(Buffer.compare(bytes, seed), 0, `compiler generation ${generation} changed the module bytes`)
    instance = loadAdapter({seed: bytes, sources, standardLibrary})
  }
  return instance
}

/** Opens a separate compiler instance against a fixed checkout for an emission worker. */
export function loadAdapter({seed, sources, standardLibrary}) {
  const module = new WebAssembly.Module(seed)
  assert.deepEqual(WebAssembly.Module.imports(module), [])
  const host = createCompiler(module, standardLibrary)
  const snapshot = host.snapshot(sources)
  return {
    compiler: snapshot,
    pack: host.pack,
    unpack: host.unpack,
    compile(files, path, name, standard = false) {
      return host.compile(files, path, name, standard)
    },
    compileCompilerFile(path, name, standard = false) {
      return snapshot.compile(path, name, standard)
    },
  }
}
