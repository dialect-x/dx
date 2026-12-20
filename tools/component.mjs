import {execFileSync} from 'node:child_process'
import {copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join, relative, resolve} from 'node:path'
import {componentSnapshot, definitionPath, sourceDiagnostic, sourceLayout} from './standalone.mjs'

const [compiler, workspace, entry, output, artifact, target, world, directory, ...dependencies] = process.argv.slice(2)

function tool(args, input) {
  return execFileSync('wasm-tools', args, {input, stdio: 'pipe', maxBuffer: 256 * 1024 * 1024})
}

// Give wasm-tools a private package containing only the selected local WIT files.
function snapshot(root, dir, dest) {
  const path = relative(root, dir)
  if (path === '..' || path.startsWith('../')) throw new Error('WIT directory outside the granted workspace')
  let current = root
  for (const part of path.split('/')) {
    current = join(current, part)
    if (!lstatSync(current).isDirectory()) throw new Error('Expected a local WIT directory without symlinks')
  }
  const files = []
  for (const name of readdirSync(dir)) {
    if (name === 'deps') throw new Error('Declare WIT dependencies in dx.lib instead of using ' + join(dir, name))
    if (!name.endsWith('.wit')) continue
    const file = join(dir, name)
    if (!lstatSync(file).isFile()) throw new Error('Expected a regular WIT file: ' + file)
    copyFileSync(file, join(dest, name))
    files.push(file)
  }
  if (!files.length) throw new Error('No .wit files in ' + dir)
  return files
}

// A qualified --world can also select a dependency, so first check the canonical root declaration.
function checkRoot(work) {
  const header = tool(['component', 'wit', '--no-docs', '--color', 'never', work]).toString().split('\n', 1)[0]
  const expected = world.slice(0, world.indexOf('/')) + world.slice(world.indexOf('@'))
  if (header.replaceAll('%', '') !== 'package ' + expected + ';') {
    throw new Error('Expected WIT package ' + expected + ' in ' + resolve(directory))
  }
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
  const files = snapshot(layout.root, resolve(directory), work)
  if (dependencies.length) {
    mkdirSync(join(work, 'deps'))
    for (const [index, dependency] of dependencies.entries()) {
      const dest = join(work, 'deps', String(index))
      const dir = resolve(dependency)
      mkdirSync(dest)
      for (const file of snapshot(layout.root, dir, dest)) files.push(file)
    }
    checkRoot(work)
  }
  const {bytes: core, inputs, hosts} = componentSnapshot(compiler, entry, layout)
  const embedded = tool(['component', 'embed', '--world', world, work, '-'], core)
  // A world can list compatible versions while the core uses only the older one.
  const bytes = tool(['component', 'new', '--merge-imports-based-on-semver=false', '-'], embedded)
  tool(['validate', '-'], bytes)
  if (artifact === 'deps-json' || artifact === 'deps') {
    if (!Array.isArray(hosts)) throw new Error('This compiler does not report component imports.')
    if (artifact === 'deps-json') {
      console.log(JSON.stringify({target, world, entry: layout.file, imports: hosts}))
    } else {
      const quote = JSON.stringify
      const rows = hosts.map(({module, name, path, line, column, retained}) =>
        '\n  (import ' + quote(module) + ' ' + quote(name) + ' (source ' + quote(path) + ' ' + line + ' ' + column +
        ') (retained ' + retained + '))')
      console.log('(component ' + quote(target) + ' (world ' + quote(world) + ') (entry ' + quote(layout.file) + ')' + rows.join('') + ')')
    }
  } else if (output) {
    for (const [path, digest] of inputs) {
      if (digest !== null) files.push(definitionPath(path, layout))
    }
    // A core adapter consumes the same module whose WIT boundary was just validated.
    publish(artifact === 'core' ? core : bytes, files)
  }
} catch (error) {
  let message = error.syscall === 'spawnSync wasm-tools' && error.code === 'ENOENT'
    ? 'Component targets require wasm-tools on PATH.'
    : error.stderr?.toString().trim() || error.message
  // A parse error can name a staged package directory with no trailing filename.
  // Match the whole index so dependency 1 never consumes the prefix of 10.
  const staged = new RegExp(RegExp.escape(work) + '(?:/deps/(\\d+))?', 'g')
  message = message.replaceAll('failed to parse dependency directory: ' + join(work, 'deps') + ': ', '')
    .replace(staged, (_, index) => resolve(dependencies[index] ?? directory))
  console.error(layout ? sourceDiagnostic(message, layout) : message)
  process.exitCode = 1
} finally {
  rmSync(work, {recursive: true, force: true})
}
