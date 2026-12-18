import {existsSync, readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {toolModule} from './standalone.mjs'

/** Lists the dX documentation entry points shared by the checkout and the bundle. */
export const catalogExports = ['catalog', 'format-examples', 'examples', 'example-source', 'length', 'copy-text']

/** Opens the bundled reader or builds the checkout reader when a compiler is available. */
export function catalogReader(compiler) {
  const path = new URL('../lib/catalog.wasm', import.meta.url)
  const module = existsSync(path) ? new WebAssembly.Module(readFileSync(path))
    : compiler && toolModule(compiler, fileURLToPath(new URL('../pkg/catalog.dx', import.meta.url)), catalogExports)
  if (!module) return
  const api = new WebAssembly.Instance(module).exports
  function reserve(units) {
    const bytes = units * 2
    const extra = bytes - api.memory.buffer.byteLength
    if (extra > 0) api.memory.grow(Math.ceil(extra / 65536))
    return Buffer.from(api.memory.buffer, 0, bytes)
  }
  function read(source, operation, term = '') {
    reserve(source.length + term.length).write(source + term, 'utf16le')
    const result = operation(source.length, term.length)
    const buffer = reserve(api.length(result))
    api['copy-text'](result)
    return buffer.toString('utf16le')
  }
  return {
    catalog: source => JSON.parse(read(source, api.catalog)),
    formatExamples: source => read(source, api['format-examples']) || source,
    examples: (source, term) => JSON.parse(read(source, api.examples, term)),
    exampleSource: source => read(source, api['example-source']) || undefined,
  }
}
