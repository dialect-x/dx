// Git and filesystem adapter.
// The compiler owns both manifest parsing and validation of the complete proposed lock before it replaces dx.lock.
import {execFileSync} from 'node:child_process'
import {createHash, randomUUID} from 'node:crypto'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {dirname, isAbsolute, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import {sourceLayout} from './standalone.mjs'

const args = process.argv.slice(2)
const usage = 'Usage: dx fetch [--compiler FILE.wasm [--workspace DIR]] [--locked] [DIR]'
function takePath() {
  if (!args[1]) {
    console.error(usage)
    process.exit(2)
  }
  return resolve(args.splice(0, 2)[1])
}
const standalone = args[0] === '--compiler' ? takePath() : null
const workspace = standalone && args[0] === '--workspace' ? takePath() : null
const locked = args[0] === '--locked'
if (locked) args.shift()
if (args.length === 1 && ['-h', '--help'].includes(args[0])) {
  console.log(usage + '\nFetch pinned Git libraries declared by DIR/dx.lib and write dx.lock.\nUse --locked to reproduce an existing lock without changing it.')
  process.exit(0)
}
if (args.length > 1 || args[0]?.startsWith('-')) {
  console.error(usage)
  process.exit(2)
}
const project = resolve(args[0] ?? '.')
const repo = fileURLToPath(new URL('../', import.meta.url))
const cache = join(project, '_build', 'dx-deps')
const lock = join(project, 'dx.lock')
const hash = value => createHash('sha256').update(value).digest('hex')
const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})
const options = {cwd: repo, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 128 * 1024 * 1024}

// Pass the repository origin or candidate contents as data, outside the CLI option grammar.
function standaloneDriver(mode, directory, value) {
  const {root, file} = sourceLayout(join(directory, 'dx.lib'), directory === project ? workspace : null)
  if (root.includes('::')) throw new Error('Unsupported WASI directory name containing ::')
  const input = mode === '--fetch-plan' ? value : readFileSync(value)
  return execFileSync('wasmtime', ['run', '-W', 'gc=y,function-references=y,tail-call=y,exceptions=y',
    '--dir', root + '::.', standalone, '--entry', dirname(file), mode.slice(2)], {...options, input})
}

function compiler() {
  if (standalone) return standaloneDriver
  const build = execFileSync('moon', ['run', 'src/cmd/dx', '--target', 'wasm-gc', '--release', '--build-only', '--quiet'], options)
  const binary = JSON.parse(build).artifacts_path[0]
  return (...args) => execFileSync('moonrun', [binary, '--', ...args], options)
}

function readGit(pin, work) {
  const {repository, commit} = pin
  // Use a fresh bare repository.
  // No worktree, checkout filters, submodules, Git aliases or credential helpers are needed to read committed blobs.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))
  Object.assign(env, {GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: 'file:https'})
  let source
  if (repository.startsWith('https://')) {
    const url = new URL(repository)
    if (url.username || url.password || url.search || url.hash) throw new Error('Expected a public HTTPS repository URL')
    source = url.href
  } else {
    if (isAbsolute(repository) || /[:\\\r\n]/.test(repository)) throw new Error('Expected a relative repository path or HTTPS URL')
    source = resolve(project, repository)
  }
  const git = (args, input) => execFileSync('git', args, {...options, encoding: null, cwd: work, env, input})
  git(['init', '--quiet', '--bare', '--template=', '--object-format=' + (commit.length === 40 ? 'sha1' : 'sha256')])
  git(['-c', 'http.followRedirects=false', 'fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--depth=1', '--', source, commit])
  if (git(['cat-file', '-t', commit]).toString().trim() !== 'commit') throw new Error('Expected a Git commit ID')
  const blobs = new Map()
  for (const row of decoder.decode(git(['ls-tree', '-rz', commit])).split('\0')) {
    if (!row) continue
    const tab = row.indexOf('\t')
    const name = row.slice(tab + 1)
    if (name !== 'dx.lib' && !name.endsWith('.dx')) continue
    const [mode, type, id] = row.slice(0, tab).split(' ')
    if (!['100644', '100755'].includes(mode) || type !== 'blob' ||
        /[:\\\r\n]/.test(name) || name.split('/').some(part => ['', '.', '..', '.git'].includes(part.toLowerCase()))) {
      throw new Error('Unsupported Git source entry ' + JSON.stringify(name))
    }
    blobs.set(name, id)
  }
  if (!blobs.has('dx.lib')) throw new Error('Pinned repository has no root dx.lib')
  const files = [...blobs.keys()].sort()
  const data = git(['cat-file', '--batch'], files.map(name => blobs.get(name) + '\n').join(''))
  const snapshot = join(work, 'snapshot')
  let pos = 0, index = ''
  for (const file of files) {
    const end = data.indexOf(10, pos)
    const [id, type, size] = data.toString('ascii', pos, end).split(' ')
    const next = end + 1 + Number(size)
    if (end < pos || id !== blobs.get(file) || type !== 'blob' || data[next] !== 10) throw new Error('Invalid Git blob stream')
    const bytes = data.subarray(end + 1, next)
    decoder.decode(bytes)
    index += hash(bytes) + '  ' + file + '\n'
    const path = join(snapshot, file)
    mkdirSync(dirname(path), {recursive: true})
    writeFileSync(path, bytes, {flag: 'wx'})
    pos = next + 1
  }
  return {files, digest: hash(index), snapshot}
}

function fetchLibrary(pin, previous, driver) {
  const work = mkdtempSync(join(cache, '.fetch-'))
  try {
    const {files, digest, snapshot} = readGit(pin, work)
    const {name, paths, git, allowed} = JSON.parse(driver('--fetch-plan', snapshot, pin.repository))
    if (paths.length || allowed.length) throw new Error('Pinned libraries cannot declare editable paths or grant repository access')
    if (previous?.repository === pin.repository && previous.commit === pin.commit &&
        (previous.digest !== digest || previous.name !== name)) {
      throw new Error('Pinned Git content differs from dx.lock for ' + name)
    }
    const dest = join(cache, digest)
    if (!existsSync(dest)) renameSync(snapshot, dest)
    return {name, git, entry: {...pin, digest, files, dependencies: Object.create(null)}}
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}

// Keep a parent link for diagnostics without storing a path per edge.
function chain(node) {
  const names = []
  for (; node; node = node.parent) names.push(node.name)
  return names.reverse().join(' -> ')
}

function fetchAll() {
  const driver = compiler()
  const root = JSON.parse(driver('--fetch-plan', project, '.'))
  const permitted = new Set([...root.allowed, ...Object.values(root.git).map(pin => pin.repository)])
  if (!Object.keys(root.git).length) throw new Error('No direct Git dependencies in dx.lib')
  const old = existsSync(lock) ? JSON.parse(readFileSync(lock, 'utf8')) : null
  if (locked && !old) throw new Error('--locked requires dx.lock')
  if (old && (old.version !== 2 || !old.libraries || !old.roots)) throw new Error('Unsupported dx.lock')
  const prior = new Map()
  for (const [name, entry] of Object.entries(old?.libraries ?? {})) {
    prior.set(entry.repository, {...entry, name})
  }
  mkdirSync(cache, {recursive: true})
  const roots = Object.create(null)
  const libraries = Object.create(null)
  const byRepo = new Map()
  const byName = new Map()
  const queue = [{...root, edges: roots, expected: old?.roots}]
  for (const owner of queue) {
    for (const key of Object.keys(owner.git).sort()) {
      const pin = owner.git[key]
      if (!permitted.has(pin.repository)) {
        throw new Error(chain(owner) + ': Git repository not allowed by root: ' + pin.repository)
      }
      const previous = prior.get(pin.repository)
      if (locked && (!previous || previous.commit !== pin.commit || owner.expected?.[key] !== previous.name)) {
        throw new Error('Stale dx.lock for ' + chain(owner) + ' -> ' + key)
      }
      let node = byRepo.get(pin.repository)
      if (node && node.entry.commit !== pin.commit) {
        throw new Error('Conflicting revisions for ' + pin.repository + ': ' +
          chain(node) + ' at ' + node.entry.commit + ' and ' + chain(owner) + ' -> ' + key + ' at ' + pin.commit)
      }
      if (!node) {
        const result = fetchLibrary(pin, previous, driver)
        node = {...result, parent: owner, edges: result.entry.dependencies, expected: previous?.dependencies}
        const other = byName.get(node.name)
        if (other) throw new Error('Conflicting library ' + node.name + ': ' + chain(other) + ' and ' + chain(node))
        byRepo.set(pin.repository, node)
        byName.set(node.name, node)
        queue.push(node)
      }
      owner.edges[key] = node.name
    }
  }
  for (const name of [...byName.keys()].sort()) libraries[name] = byName.get(name).entry
  const bytes = JSON.stringify({version: 2, roots, libraries}, null, 2) + '\n'
  if (locked && !isDeepStrictEqual(old, JSON.parse(bytes))) throw new Error('Resolved graph differs from dx.lock')
  const candidate = join(project, '.dx.lock-' + randomUUID())
  writeFileSync(candidate, bytes, {flag: 'wx'})
  try {
    driver('--check-lock', project, candidate)
    if (!locked) renameSync(candidate, lock)
  } finally {
    rmSync(candidate, {force: true})
  }
  for (const [name, entry] of Object.entries(libraries)) console.log(name + ' ' + entry.commit)
}

try {
  fetchAll()
} catch (error) {
  console.error(error.stderr?.toString().trim() || error.stdout?.toString().trim() || error.message)
  process.exitCode = 1
}
