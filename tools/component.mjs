import {execFileSync} from 'node:child_process'
import {copyFileSync, lstatSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join, relative, resolve} from 'node:path'
import {compileStandalone, definitionPath, sourceDiagnostic, sourceLayout} from './standalone.mjs'

const [compiler, workspace, entry, world, directory, output] = process.argv.slice(2)

function tool(args, input) {
  return execFileSync('wasm-tools', args, {input, stdio: 'pipe', maxBuffer: 256 * 1024 * 1024})
}

// Give wasm-tools a private package containing only the selected local WIT files.
function snapshot(root, work) {
  const dir = resolve(directory)
  const path = relative(root, dir)
  if (path === '..' || path.startsWith('../')) throw new Error('WIT directory outside the granted workspace')
  let current = root
  for (const part of path.split('/')) {
    current = join(current, part)
    if (!lstatSync(current).isDirectory()) throw new Error('Expected a local WIT directory without symlinks')
  }
  const files = []
  for (const name of readdirSync(dir)) {
    if (name === 'deps') throw new Error('WIT package dependencies are not supported yet')
    if (!name.endsWith('.wit')) continue
    const file = join(dir, name)
    if (!lstatSync(file).isFile()) throw new Error('Expected a regular WIT file: ' + file)
    copyFileSync(file, join(work, name))
    files.push(file)
  }
  if (!files.length) throw new Error('No .wit files in ' + dir)
  return files
}

function publish(bytes, files) {
  const previous = lstatSync(output, {bigint: true, throwIfNoEntry: false})
  if (previous && (!previous.isFile() || files.some(file => {
    const input = statSync(file, {bigint: true})
    return previous.dev === input.dev && previous.ino === input.ino
  }))) throw new Error('Invalid output path: ' + output)
  const work = mkdtempSync(join(dirname(output), '.dx-component-'))
  try {
    const file = join(work, 'component.wasm')
    writeFileSync(file, bytes, {flag: 'wx'})
    renameSync(file, output)
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}

const work = mkdtempSync(join(tmpdir(), 'dx-wit-'))
let layout
try {
  layout = sourceLayout(entry, workspace)
  const files = snapshot(layout.root, work)
  const {wasm, inputs} = JSON.parse(compileStandalone(compiler, entry, 'component-inputs', {layout}))
  const embedded = tool(['component', 'embed', '--world', world, work, '-'], Buffer.from(wasm, 'base64'))
  const bytes = tool(['component', 'new', '-'], embedded)
  tool(['validate', '-'], bytes)
  if (output) {
    for (const [path, digest] of inputs) {
      if (digest !== null) files.push(definitionPath(path, layout))
    }
    publish(bytes, files)
  }
} catch (error) {
  const message = error.syscall === 'spawnSync wasm-tools' && error.code === 'ENOENT'
    ? 'Component targets require wasm-tools on PATH.'
    : (error.stderr?.toString().trim() || error.message).replaceAll(work, resolve(directory))
  console.error(layout ? sourceDiagnostic(message, layout) : message)
  process.exitCode = 1
} finally {
  rmSync(work, {recursive: true, force: true})
}
