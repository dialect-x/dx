import assert from 'node:assert/strict'
import {createCompiler} from '../tools/in-memory.mjs'

const entry = 'compiler/adapter.dx'

/**
 * Rebuilds the compiler twice and checks that both modules are identical.
 * @returns A shared compiler instance wrapped for isolated source snapshots.
 */
export function rebuild({seed, sources, standardLibrary}) {
  function instantiate(bytes) {
    const module = new WebAssembly.Module(bytes)
    assert.deepEqual(WebAssembly.Module.imports(module), [])
    const host = createCompiler(module, standardLibrary)
    const snapshot = host.snapshot(sources)
    const names = WebAssembly.Module.exports(module).map(item => item.name)
    return {host, snapshot, names}
  }

  let instance = instantiate(seed)
  for (let generation = 2; generation <= 3; generation++) {
    // Verify both the declared module interface and the named-function route.
    const {bytes, error} = instance.snapshot.compile(entry, generation === 2 ? undefined : instance.names)
    assert.ifError(error)
    assert.equal(Buffer.compare(bytes, seed), 0, `compiler generation ${generation} changed the module bytes`)
    instance = instantiate(bytes)
  }
  const {host, snapshot} = instance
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
