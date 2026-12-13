import assert from 'node:assert/strict'

function instantiate(bytes) {
  const module = new WebAssembly.Module(bytes)
  assert.deepEqual(WebAssembly.Module.imports(module), [])
  return new WebAssembly.Instance(module).exports
}

const entry = 'compiler/adapter.dx'

/**
 * Use to exercise the self-built compiler with isolated source snapshots.
 * Rebuild twice, verify identical modules and share the last instance across requests.
 */
export function rebuild({seed, sources, standardLibrary}) {
  let host = instantiate(seed)

  function pack(s) {
    const text = host.units(s.length)
    for (let i = 0; i < s.length; i++) host.write(text, i, s.charCodeAt(i))
    return host.pack(text)
  }

  function unpack(text) {
    return Array.from({length: host.length(text)}, (_, i) => String.fromCharCode(host.read(text, i))).join('')
  }

  function table(sources) {
    const files = host.files()
    for (const [path, source] of Object.entries(sources)) host.put(files, pack(path), pack(source))
    return files
  }

  const library = table(standardLibrary)
  const empty = host.files()
  function run(path, name, files, standard) {
    const loader = host.loader(files, standard ? library : empty)
    const requested = [name].flat()
    const names = host.names(requested.length)
    requested.forEach((value, i) => host.name(names, i, pack(value)))
    const result = host['lookup/compile'](pack(path), loader, names, Number(standard))
    const error = unpack(host.message(result))
    if (error) return {error}
    const data = host.bytes(result)
    const bytes = Buffer.alloc(host.size(data))
    for (let i = 0; i < bytes.length; i++) bytes[i] = host.byte(data, i)
    return {bytes}
  }

  const compilerFiles = table(sources)
  for (let generation = 2; generation <= 3; generation++) {
    const {bytes, error} = run(entry, Object.keys(host), compilerFiles, true)
    assert.ifError(error)
    assert.equal(bytes.compare(seed), 0, `compiler generation ${generation} changed the module bytes`)
    host = instantiate(bytes)
  }
  return {
    pack,
    unpack,
    compile(files, path, name, standard = false) {
      return run(path, name, table(files), standard)
    },
    compileCompilerFile(path, name, standard) {
      return run(path, name, compilerFiles, standard)
    },
  }
}
