import {mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {basename, dirname, join, relative, resolve, sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {referenceCompiler, toolModule} from './standalone.mjs'

const [work, output, frames] = process.argv.slice(2)
const binary = readFileSync(join(work, 'command.wasm'))
const {mapping, compiler, positions} = JSON.parse(readFileSync(join(work, 'mapping.json')))

const reader = positions
  ? toolModule(compiler, fileURLToPath(new URL('./source-map.dx', import.meta.url)))
  : referenceCompiler().mapReader(work, compiler)
const api = new WebAssembly.Instance(reader).exports
function input(data) {
  const bytes = api.buffer(data.length)
  data.forEach((value, index) => api.put(bytes, index, value))
  return bytes
}
const bytes = input(binary)
const bodies = api.bodies(bytes)

function outputBytes(data) {
  const buffer = Buffer.alloc(api.size(data))
  for (let i = 0; i < buffer.length; i++) buffer[i] = api.byte(data, i)
  return buffer
}
const directory = frames ? process.cwd() : dirname(resolve(output))
const sources = []
const sourceIndices = new Map()
const segments = api.segments()
function mapped(offset, index, line, column) {
  if (!api.mapped(segments, offset, index, line, column)) {
    throw new Error('Invalid source position at byte ' + offset)
  }
}
function sourceIndex(path) {
  let index = sourceIndices.get(path)
  if (index === undefined) {
    index = sources.length
    sources.push(relative(directory, resolve(path)).split(sep).map(encodeURIComponent).join('/'))
    sourceIndices.set(path, index)
  }
  return index
}

// Each body starts with its fallback position.
// A two-field record restores it after a specific instruction.
// Adjacent instructions may share a boundary, where the last marker wins.
function mapInstructions() {
  let i = 0
  while (i < positions.length) {
    const fallback = positions[i]
    const ordinal = fallback[0]
    const [start, end] = api.locate(bytes, bodies, ordinal)
    while (positions[i]?.[0] === ordinal) {
      const row = positions[i++]
      const offset = start + row[1]
      if (positions[i]?.[0] === ordinal && positions[i][1] === row[1]) continue
      if (offset >= end) throw new Error('Invalid instruction offset ' + offset)
      const [, , path, line, column] = row.length === 2 ? fallback : row
      mapped(offset, sourceIndex(path), line, column)
    }
    if (!api.unmapped(segments, end)) throw new Error('Invalid function end at byte ' + end)
  }
}

if (positions) mapInstructions()
else referenceCompiler().mapTraps({work, binary, mapping, sourceIndex, api, bytes, bodies, mapped, segments})
if (frames) {
  const index = api.index(segments)
  const offsets = readFileSync(frames, 'utf8').trim().split('\n').map(Number)
  const lines = []
  for (const [i, offset] of offsets.entries()) {
    if (!Number.isInteger(offset) || offset < 0 || offset >= binary.length) continue
    const loc = api.lookup(index, offset)
    if (loc === null) continue
    const path = sources[api.source(loc)]
    lines.push(`  ${i}: ${path}:${api.line(loc) + 1}:${api.column(loc) + 1}`)
  }
  if (lines.length) console.error('dX source locations\n' + lines.join('\n'))
} else {
  writeSidecar()
}

function writeSidecar() {
  const name = basename(output)
  const encoded = api['url-section'](input(Buffer.from(encodeURIComponent(name + '.map'))))
  const section = outputBytes(encoded)
  const mappings = outputBytes(api.mappings(segments)).toString('ascii')
  const map = {version: 3, file: name, sources, names: [], mappings}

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
}
