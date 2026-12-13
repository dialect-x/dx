import {fileURLToPath} from 'node:url'
import {compileStandalone} from './standalone.mjs'

/**
 * Compiles the dX reader once per editing session.
 * @returns A source range provider shared by queries, files and replacement checks.
 */
export function standaloneReader(compiler) {
  const path = fileURLToPath(new URL('../compiler/span.dx', import.meta.url))
  const bytes = compileStandalone(compiler, path, 'emit', {names: ['ranges', 'length', 'unit-at']})
  let ranges
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {
    reader: {range(start, end) { ranges.push([start, end]) }},
  }).exports
  return {
    compiler,
    form_ranges(label, source) {
      ranges = []
      const input = Buffer.from(source + label, 'utf16le')
      const extra = input.length - api.memory.buffer.byteLength
      if (extra > 0) api.memory.grow(Math.ceil(extra / 65536))
      new Uint8Array(api.memory.buffer, 0, input.length).set(input)
      const message = api.ranges(source.length, label.length)
      const size = api.length(message)
      if (size) {
        const units = Array.from({length: size}, (_, i) => String.fromCharCode(api['unit-at'](message, i)))
        throw new Error(units.join(''))
      }
      return JSON.stringify(ranges)
    },
  }
}
