import {execFileSync} from 'node:child_process'
import {copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join, relative, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {componentSnapshot, definitionPath, sourceDiagnostic, sourceLayout, toolModule} from './standalone.mjs'
import {hash} from './artifact.mjs'
import {transfer} from './transfer.mjs'

const [compiler, workspace, entry, output, requested, target, ...args] = process.argv.slice(2)
const bundle = requested === 'bundle'
const artifact = bundle ? 'deps-json' : requested
const boundary = args.indexOf('--')
const world = args[boundary + 1]
const [rootPackage, ...dependencies] = args.slice(boundary + 2).map(value => {
  const [path, ...pairs] = value.startsWith(':pin:') ? value.slice(5).split(':') : [value]
  const locked = pairs.length ? new Map() : undefined
  for (let i = 0; i < pairs.length; i += 2) locked.set(pairs[i + 1], pairs[i])
  return {dir: resolve(path), locked}
})

function tool(args, input) {
  return execFileSync('wasm-tools', args, {input, stdio: 'pipe', maxBuffer: 256 * 1024 * 1024})
}

// Give wasm-tools a private package containing only the selected local WIT files.
function snapshot(root, {dir, locked}, dest) {
  const path = relative(root, dir)
  if (path === '..' || path.startsWith('../')) throw new Error('WIT directory outside the granted workspace')
  let current = root
  for (const part of path.split('/')) {
    current = join(current, part)
    if (!lstatSync(current).isDirectory()) throw new Error('Expected a local WIT directory without symlinks')
  }
  const files = []
  for (const name of locked ? locked.keys() : readdirSync(dir)) {
    if (name === 'deps') throw new Error('Declare WIT dependencies in lib.dx instead of using ' + join(dir, name))
    if (!name.endsWith('.wit')) continue
    const file = join(dir, name)
    if (!lstatSync(file).isFile()) throw new Error('Expected a regular WIT file: ' + file)
    const staged = join(dest, name)
    copyFileSync(file, staged)
    if (locked && hash(readFileSync(staged)) !== locked.get(name)) {
      throw new Error('Git dependency content differs from dx.lock: ' + file)
    }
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
    throw new Error('Expected WIT package ' + expected + ' in ' + rootPackage.dir)
  }
}

// Pass only explicit files and the validated component's public WIT to a pure dX module.
function checkImports(bytes, imports) {
  const [platform, abi] = args
  const features = []
  const grants = []
  const choices = []
  const files = []
  for (let i = 2; i < boundary; i += 2) {
    const value = args[i + 1]
    if (args[i] === '--feature') features.push(value)
    else if (args[i] === '--grant') grants.push(value)
    else if (args[i] === '--select-provider') choices.push(value)
    else if (args[i] === '--provider') {
      if (!lstatSync(value).isFile()) throw new Error('Expected a regular provider file: ' + value)
      files.push({path: value, source: new TextDecoder('utf-8', {fatal: true}).decode(readFileSync(value))})
    } else throw new Error('Unknown provider option: ' + args[i])
  }
  const graph = JSON.parse(tool(['component', 'wit', '--json'], bytes))
  const source = fileURLToPath(new URL('./provider-report.dx', import.meta.url))
  const api = new WebAssembly.Instance(toolModule(compiler, source)).exports
  const {inputText, readText} = transfer(api)
  const target = boundary ? {platform, abi, features, grants, choices} : null
  const request = {target, files, imports, graph}
  const plan = JSON.parse(readText(api.resolve(inputText(JSON.stringify(request)), artifact === 'deps-json')))
  if (plan?.error) throw new Error(plan.error)
  if (plan && !plan.ready) process.exitCode = 1
  return plan ?? undefined
}

function checkOutput(destination, files) {
  const previous = lstatSync(destination, {bigint: true, throwIfNoEntry: false})
  if (previous && (!previous.isFile() || files.some(file => {
    const input = statSync(file, {bigint: true})
    return previous.dev === input.dev && previous.ino === input.ino
  }))) throw new Error('Invalid output path: ' + destination)
}

function publish(bytes) {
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
  layout = sourceLayout(entry, workspace, process.env.DX_TARGET_LIBRARY)
  const files = snapshot(layout.root, rootPackage, work)
  if (dependencies.length) {
    mkdirSync(join(work, 'deps'))
    for (const [index, dependency] of dependencies.entries()) {
      const dest = join(work, 'deps', String(index))
      mkdirSync(dest)
      for (const file of snapshot(layout.root, dependency, dest)) files.push(file)
    }
    checkRoot(work)
  }
  const {bytes: core, inputs, hosts} = componentSnapshot(compiler, entry, layout)
  const embedded = tool(['component', 'embed', '--world', world, work, '-'], core)
  // A world can list compatible versions while the core uses only the older one.
  const bytes = tool(['component', 'new', '--merge-imports-based-on-semver=false', '-'], embedded)
  tool(['validate', '-'], bytes)
  if (!Array.isArray(hosts)) throw new Error('This compiler does not report component imports.')
  const check = boundary > 0 || hosts.some(item => item.retained && item.module.includes('@'))
  const resolution = check ? checkImports(bytes, hosts) : undefined
  if (output) {
    for (const [path, digest] of inputs) {
      if (digest !== null) files.push(definitionPath(path, layout))
    }
    checkOutput(bundle ? join(output, '..', 'artifacts.json') : output, files)
    if (bundle) {
      writeFileSync(join(output, 'core'), core, {flag: 'wx'})
      writeFileSync(join(output, 'component'), bytes, {flag: 'wx'})
    }
  }
  if (artifact === 'deps-json' || artifact === 'deps') {
    if (artifact === 'deps-json') {
      console.log(JSON.stringify({target, world, entry: layout.file, imports: hosts, resolution}))
    } else {
      const quote = JSON.stringify
      const rows = hosts.map(({module, name, path, line, column, retained}) =>
        '\n  (import ' + quote(module) + ' ' + quote(name) + ' (source ' + quote(path) + ' ' + line + ' ' + column +
        ') (retained ' + retained + '))')
      if (resolution) rows.push(resolution.description)
      console.log('(component ' + quote(target) + ' (world ' + quote(world) + ') (entry ' + quote(layout.file) + ')' + rows.join('') + ')')
    }
  } else if (output) {
    // A core adapter consumes the same module whose WIT boundary was just validated.
    publish(artifact === 'core' ? core : bytes)
  }
} catch (error) {
  let message = error.syscall === 'spawnSync wasm-tools' && error.code === 'ENOENT'
    ? 'Component targets require wasm-tools on PATH.'
    : error.stderr?.toString().trim() || error.message
  // A parse error can name a staged package directory with no trailing filename.
  // Match the whole index so dependency 1 never consumes the prefix of 10.
  const staged = new RegExp(RegExp.escape(work) + '(?:/deps/(\\d+))?', 'g')
  message = message.replaceAll('failed to parse dependency directory: ' + join(work, 'deps') + ': ', '')
    .replace(staged, (_, index) => (dependencies[index] ?? rootPackage).dir)
  console.error(layout ? sourceDiagnostic(message, layout) : message)
  process.exitCode = 1
} finally {
  rmSync(work, {recursive: true, force: true})
}
