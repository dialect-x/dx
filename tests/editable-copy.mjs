import {cpSync, mkdirSync, readFileSync, realpathSync, writeFileSync} from 'node:fs'
import {basename, join} from 'node:path'

/** Makes writable copies of named files directly in a new directory and filters the remaining inputs. */
export function copyForEdits(source, destination, names = [], filter = () => true) {
  // The root may be a link, but nested directory links remain links in a recursive copy.
  const root = realpathSync(source)
  const edited = new Set(names.map(name => {
    if (!name || name === '.' || name === '..' || basename(name) !== name) {
      throw new Error('Expected a direct child file: ' + name)
    }
    return join(root, name)
  }))
  mkdirSync(destination)
  cpSync(root, destination, {
    recursive: true, force: false,
    filter: file => !edited.has(file) && filter(file),
  })
  // Recursive copies preserve links and read-only file modes.
  for (const file of edited) {
    writeFileSync(join(destination, basename(file)), readFileSync(file), {flag: 'wx'})
  }
}
