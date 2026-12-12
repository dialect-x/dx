import {createHash, randomUUID} from 'node:crypto'
import {mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {basename, dirname, join, relative, resolve, sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {replaceTrapMarkers} from './trap-markers.mjs'
import {assembleWat, compileMoonBit} from './moonbit.mjs'

const [work, output] = process.argv.slice(2)
const binary = readFileSync(join(work, 'command.wasm'))
const {mapping, compiler} = JSON.parse(readFileSync(join(work, 'mapping.json')))

// Resolve the body ordinal after assembly using dX's Wasm section and local readers.
const client = readFileSync(new URL('./source-map.dx', import.meta.url), 'utf8')
function loadReader() {
  const cache = fileURLToPath(new URL('../_build/dx-map-reader.wasm', import.meta.url))
  const key = createHash('sha256').update(compiler).update(client).digest()
  try {
    const record = readFileSync(cache)
    const wasm = record.subarray(64)
    if (record.subarray(0, 32).equals(key) &&
        record.subarray(32, 64).equals(createHash('sha256').update(wasm).digest())) {
      return new WebAssembly.Module(wasm)
    }
  } catch { /* Missing or unusable cached reader. */ }
  const wasm = compileMoonBit(work, client)
  const module = new WebAssembly.Module(wasm)
  const temp = cache + '.' + randomUUID()
  try {
    writeFileSync(temp, Buffer.concat([key, createHash('sha256').update(wasm).digest(), wasm]))
    renameSync(temp, cache)
  } catch {
    rmSync(temp, {force: true})
  }
  return module
}
const api = new WebAssembly.Instance(loadReader()).exports
function input(data) {
  const bytes = api.buffer(data.length)
  data.forEach((value, index) => api.put(bytes, index, value))
  return bytes
}
const bytes = input(binary)
const bodies = api.bodies(bytes)

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
function vlq(n) {
  let value = 2 * Math.abs(n) + Number(n < 0)
  let result = ''
  do {
    const digit = value % 32
    value = Math.floor(value / 32)
    result += alphabet[digit + (value ? 32 : 0)]
  } while (value)
  return result
}
const name = basename(output)
const encoded = api['url-section'](input(Buffer.from(encodeURIComponent(name + '.map'))))
const section = Buffer.alloc(api.size(encoded))
for (let i = 0; i < section.length; i++) section[i] = api.byte(encoded, i)
const directory = dirname(resolve(output))
const sources = []
const sourceIndices = new Map()
const segments = []
let generated = 0, previousSource = 0, previousLine = 0, previousColumn = 0
// Assemble a same-width probe only when explicit traps were emitted. Each
// marked leaf changes exactly one opcode, even inside folded instructions.
const traps = []
const probeWat = replaceTrapMarkers(readFileSync(join(work, 'command.wat'), 'utf8'), (line, column) => {
  traps.push({line, column})
  return 'nop'
})
if (traps.length) {
  const probe = assembleWat(work, probeWat)
  let count = 0
  if (probe.length !== binary.length) throw new Error('Trap probe changed module size')
  for (let offset = 0; offset < binary.length; offset++) {
    if (probe[offset] === binary[offset]) continue
    if (!traps[count] || binary[offset] !== 0 || probe[offset] !== 1) throw new Error('Invalid trap probe')
    traps[count++].offset = offset
  }
  if (count !== traps.length) throw new Error('Missing trap instruction')
}
function mapped(offset, index, line, column) {
  segments.push([offset - generated, index - previousSource, line - previousLine, column - previousColumn].map(vlq).join(''))
  generated = offset
  previousSource = index
  previousLine = line
  previousColumn = column
}
let cursor = 0
for (const [ordinal, path, line, column] of mapping) {
  let index = sourceIndices.get(path)
  if (index === undefined) {
    index = sources.length
    sources.push(relative(directory, resolve(path)).split(sep).map(encodeURIComponent).join('/'))
    sourceIndices.set(path, index)
  }
  const [start, end] = api.locate(bytes, bodies, ordinal)
  while (cursor < traps.length && traps[cursor].offset < start) cursor++
  if (traps[cursor]?.offset !== start) mapped(start, index, line, column)
  while (cursor < traps.length && traps[cursor].offset < end) {
    const trap = traps[cursor++]
    mapped(trap.offset, index, trap.line, trap.column)
    if (trap.offset + 1 < end && traps[cursor]?.offset !== trap.offset + 1) {
      mapped(trap.offset + 1, index, line, column)
    }
  }
  segments.push(vlq(end - generated))
  generated = end
}
const map = {version: 3, file: name, sources, names: [], mappings: segments.join(',')}

// Stage complete files on the destination filesystem before publishing the binary.
const temp = mkdtempSync(join(directory, '.dx-map-'))
try {
  writeFileSync(join(temp, 'map'), JSON.stringify(map) + '\n')
  writeFileSync(join(temp, 'module'), Buffer.concat([binary, section]))
  renameSync(join(temp, 'map'), output + '.map')
  renameSync(join(temp, 'module'), output)
} finally {
  rmSync(temp, {recursive: true, force: true})
}
