import {mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {basename, dirname, join, relative, resolve, sep} from 'node:path'

/** Writes a paired module and source map or resolves a trapped command's frames. */
export function sourceMap(reader, binary, positions, pathFor, output, frames) {
  const api = new WebAssembly.Instance(reader, {map: {source: sourceIndex}}).exports
  function reserve(size) {
    const extra = size - api.memory.buffer.byteLength
    if (extra > 0) api.memory.grow(Math.ceil(extra / 65536))
    return Buffer.from(api.memory.buffer, 0, size)
  }
  function input(data) {
    reserve(data.length).set(data)
    return data.length
  }
  function outputBytes(data) {
    // Consume the view before the next transfer reuses scratch memory.
    const buffer = reserve(api.size(data))
    api.copy(data)
    return buffer
  }
  const directory = frames ? process.cwd() : dirname(resolve(output))
  const sources = []
  const sourceIndices = new Map()
  function sourceIndex(i) {
    // Cache compiler spellings while coalescing names that resolve to the same file.
    const name = positions[i][2]
    const known = sourceIndices.get(name)
    if (known !== undefined) return known
    const path = pathFor(name)
    let index = sourceIndices.get(path)
    if (index === undefined) {
      index = sources.length
      sources.push(relative(directory, path).split(sep).map(encodeURIComponent).join('/'))
      sourceIndices.set(path, index)
    }
    sourceIndices.set(name, index)
    return index
  }

  const rows = api.rows(positions.length)
  for (let i = 0; i < positions.length; i++) {
    const [ordinal, offset, path, line = 0, column = 0] = positions[i]
    api.put(rows, i, ordinal, offset, path === undefined, line, column)
  }
  const [ok, mappings] = api.prepare(input(binary), rows)
  if (!ok) throw new Error(outputBytes(mappings).toString())
  if (frames) {
    const index = api.index(mappings)
    const offsets = readFileSync(frames, 'utf8').trim().split('\n').map(Number)
    const lines = []
    for (const [i, offset] of offsets.entries()) {
      if (!Number.isInteger(offset) || offset < 0 || offset >= binary.length) continue
      const [source, line, column] = api.lookup(index, offset)
      if (source >= 0) lines.push(`  ${i}: ${sources[source]}:${line + 1}:${column + 1}`)
    }
    if (lines.length) console.error('dX source locations\n' + lines.join('\n'))
    return
  }

  const name = basename(output)
  const map = {version: 3, file: name, sources, names: [], mappings: outputBytes(mappings).toString('ascii')}
  const encoded = api['url-section'](input(Buffer.from(encodeURIComponent(name + '.map'))))
  const section = outputBytes(encoded)

  // Stage complete files on the destination filesystem before publishing the binary.
  const temp = mkdtempSync(join(directory, '.dx-map-'))
  try {
    writeFileSync(join(temp, 'map'), JSON.stringify(map) + '\n', {flag: 'wx'})
    writeFileSync(join(temp, 'module'), Buffer.concat([binary, section]), {flag: 'wx'})
    renameSync(join(temp, 'map'), output + '.map')
    renameSync(join(temp, 'module'), output)
  } finally {
    rmSync(temp, {recursive: true, force: true})
  }
}
