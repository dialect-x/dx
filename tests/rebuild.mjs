import assert from 'node:assert/strict'

function instantiate(bytes) {
  const module = new WebAssembly.Module(bytes)
  assert.deepEqual(WebAssembly.Module.imports(module), [])
  return new WebAssembly.Instance(module).exports
}

const entry = 'compiler/lookup.dx'

/**
 * Use to exercise the self-built compiler with isolated source snapshots.
 * Rebuild twice, verify identical modules and share the last instance across requests.
 */
export function rebuild({seed, host: adapter, arrays: accessors, sources, standardLibrary}) {
  const host = instantiate(adapter)
  const arrays = instantiate(accessors)

  function pack(s) {
    const text = arrays.make(s.length)
    for (let i = 0; i < s.length; i++) arrays.put(text, i, s.charCodeAt(i))
    return text
  }

  function message(result) {
    const text = host.message(result)
    return Array.from({length: arrays.length(text)}, (_, i) => String.fromCharCode(arrays.get(text, i))).join('')
  }

  function table(sources) {
    const files = host.files()
    for (const [path, source] of Object.entries(sources)) host.put(files, pack(path), pack(source))
    return files
  }

  const library = table(standardLibrary)
  const empty = host.files()
  function run(instance, path, name, files, standard) {
    const loader = host.loader(files, standard ? library : empty)
    const result = instance.compile(pack(path), loader, pack(name), Number(standard))
    const error = message(result)
    if (error) return {error}
    const data = host.bytes(result)
    const bytes = Buffer.alloc(arrays.size(data))
    for (let i = 0; i < bytes.length; i++) bytes[i] = arrays.byte(data, i)
    return {bytes}
  }

  const compilerFiles = table(sources)
  let instance = instantiate(seed)
  for (let generation = 2; generation <= 3; generation++) {
    const {bytes, error} = run(instance, entry, 'compile', compilerFiles, true)
    assert.ifError(error)
    assert.equal(bytes.compare(seed), 0, `compiler generation ${generation} changed the module bytes`)
    instance = instantiate(bytes)
  }
  return {
    compile(files, path, name, standard = false) {
      return run(instance, path, name, table(files), standard)
    },
    compileCompilerFile(path, name, standard) {
      return run(instance, path, name, compilerFiles, standard)
    },
  }
}
