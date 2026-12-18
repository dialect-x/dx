import {mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {basename, dirname, join, relative, sep} from 'node:path'
import {transfer} from './transfer.mjs'

/** Writes a paired module and source map or resolves a trapped command's frames. */
export function sourceMap(reader, binary, positions, pathFor, output, frames) {
  const sources = []
  const mapImports = {source: sourceIndex, path: i => sources[sourceIndex(i)]}
  const api = new WebAssembly.Instance(reader, {map: mapImports}).exports
  const {input, readText, readBytes} = transfer(api)
  // Resolve the output directory under the same physical paths as the compiler's source grants.
  const directory = frames ? process.cwd() : realpathSync.native(dirname(output))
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
      const url = relative(directory, path).split(sep).map(encodeURIComponent).join('/')
      // A trace can reuse the same dX text for every frame in this file.
      sources.push(frames ? api['decode-path'](input(Buffer.from(url))) : url)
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
  const data = input(binary)
  const [ok, result] = frames ? api.trace(data, rows, input(readFileSync(frames))) : api.prepare(data, rows)
  const text = readText(result)
  if (!ok) throw new Error(text)
  if (frames) {
    if (text) console.error(text)
    return
  }

  const name = basename(output)
  const map = {version: 3, file: name, sources, names: [], mappings: text}
  const encoded = api['url-section'](input(Buffer.from(encodeURIComponent(name + '.map'))))
  const section = readBytes(encoded)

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
