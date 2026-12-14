/**
 * Instantiates the dX compiler with source files supplied by its host.
 * Omit the export names when compiling to use the source module’s own exports.
 * Call buildCommand to emit a WASI command without instantiating the program.
 * A snapshot keeps the same operations with its source files fixed at creation.
 * @param {WebAssembly.Module} module Built from compiler/adapter.dx.
 * @param {Record<string, string>} [standardLibrary] Library sources keyed by std/...dx paths.
 * @returns A compiler that returns {bytes} on success or {error} for a source diagnostic.
 */
export function createCompiler(module, standardLibrary) {
  const host = new WebAssembly.Instance(module).exports

  function pack(s) {
    if (typeof s !== 'string') throw new TypeError('Expected a string')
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

  const library = table(standardLibrary ?? {})
  const empty = host.files()
  function select(path, name, loader, standard) {
    const requested = Array.isArray(name) ? name : [name]
    const names = host.names(requested.length)
    requested.forEach((value, i) => host.name(names, i, pack(value)))
    return host.compile(path, loader, names, standard)
  }

  function output(result) {
    const error = unpack(host.message(result))
    if (error) return {error}
    const data = host.bytes(result)
    const bytes = new Uint8Array(host.size(data))
    for (let i = 0; i < bytes.length; i++) bytes[i] = host.byte(data, i)
    return {bytes}
  }

  // Retain a single copy of the source text for repeated requests against a fixed graph.
  function snapshot(sources) {
    const files = table(sources)
    const loader = standard => host.loader(files, standard ? library : empty)
    return {
      compile(path, names, standard = standardLibrary !== undefined) {
        return output(names === undefined
          ? host['compile-module'](pack(path), loader(standard), Number(standard))
          : select(pack(path), names, loader(standard), Number(standard)))
      },
      buildCommand(path, standard = standardLibrary !== undefined) {
        return output(host['build-command'](pack(path), loader(standard), Number(standard)))
      },
    }
  }

  return {
    pack,
    unpack,
    snapshot,
    compile(sources, path, names, standard) {
      return snapshot(sources).compile(path, names, standard)
    },
    buildCommand(sources, path, standard) {
      return snapshot(sources).buildCommand(path, standard)
    },
  }
}
