// Git and filesystem adapter.
// The compiler owns both manifest parsing and validation of the complete proposed lock before it replaces dx.lock.
import {execFileSync} from 'node:child_process'
import {createHash, randomUUID} from 'node:crypto'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {dirname, isAbsolute, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import {compilerFeatures, incompatibleCompiler, projectHeap, sourceLayout, takeCommandCompiler} from './standalone.mjs'

const args = process.argv.slice(2)
const usage = 'Usage: dx fetch [--compiler FILE.wasm [--workspace DIR]] [--locked] [DIR]'
function invalid() {
  console.error(usage)
  process.exit(2)
}
if (args[0] === '--compiler' && !args[1]) invalid()
const standalone = await takeCommandCompiler(args)
let workspace
if (standalone && args[0] === '--workspace') {
  if (!args[1]) invalid()
  workspace = resolve(args.splice(0, 2)[1])
}
const locked = args[0] === '--locked'
if (locked) args.shift()
if (args.length === 1 && ['-h', '--help'].includes(args[0])) {
  console.log(usage + '\nFetch pinned Git libraries declared by DIR/dx.lib and write dx.lock.\nUse --locked to reproduce an existing lock without changing it.')
  process.exit(0)
}
if (args.length > 1 || args[0]?.startsWith('-')) invalid()
const project = resolve(args[0] ?? '.')
const repo = fileURLToPath(new URL('../', import.meta.url))
const cache = join(project, '_build', 'dx-deps')
const lock = join(project, 'dx.lock')
const hash = value => createHash('sha256').update(value).digest('hex')
const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})
const options = {cwd: repo, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 128 * 1024 * 1024}

// Pass the repository origin or candidate contents as data, outside the CLI option grammar.
function driver(mode, directory, value) {
  const {root, file} = sourceLayout(join(directory, 'dx.lib'), directory === project ? workspace : null)
  if (root.includes('::')) throw new Error('Unsupported WASI directory name containing ::')
  const input = mode === '--fetch-plan' ? value : readFileSync(value)
  return execFileSync('wasmtime', ['run', '-W', compilerFeatures, '-O', projectHeap,
    '--dir', root + '::.', standalone, '--entry', dirname(file), mode.slice(2)], {...options, input})
}

function fetchPlan(directory, origin) {
  const plan = JSON.parse(driver('--fetch-plan', directory, origin))
  // An omitted field could silently leave imported data out of the snapshot.
  if (!Array.isArray(plan?.dataFiles)) throw incompatibleCompiler('fetch plan')
  return plan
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
  const sources = []
  for (const row of decoder.decode(git(['ls-tree', '-rz', commit])).split('\0')) {
    if (!row) continue
    const tab = row.indexOf('\t')
    const name = row.slice(tab + 1)
    if (name === 'dx.lib' || name.endsWith('.dx')) sources.push(name)
    else if (!name.endsWith('.json') && !name.endsWith('.csv')) continue
    blobs.set(name, row.slice(0, tab).split(' '))
  }
  if (!blobs.has('dx.lib')) throw new Error('Pinned repository has no root dx.lib')
  const snapshot = join(work, 'snapshot')
  const hashes = new Map()
  function stage(names) {
    const ids = names.map(name => {
      if (!blobs.has(name)) throw new Error('Missing Git source entry ' + JSON.stringify(name))
      const [mode, type, id] = blobs.get(name)
      if (!['100644', '100755'].includes(mode) || type !== 'blob' ||
          /[:\\\r\n]/.test(name) || name.split('/').some(part => ['', '.', '..', '.git'].includes(part.toLowerCase()))) {
        throw new Error('Unsupported Git source entry ' + JSON.stringify(name))
      }
      return id
    })
    const data = git(['cat-file', '--batch'], ids.join('\n') + '\n')
    let pos = 0
    for (const [i, file] of names.entries()) {
      const end = data.indexOf(10, pos)
      const [id, type, size] = data.toString('ascii', pos, end).split(' ')
      const next = end + 1 + Number(size)
      if (end < pos || id !== ids[i] || type !== 'blob' || data[next] !== 10) throw new Error('Invalid Git blob stream')
      const bytes = data.subarray(end + 1, next)
      decoder.decode(bytes)
      hashes.set(file, hash(bytes))
      const path = join(snapshot, file)
      mkdirSync(dirname(path), {recursive: true})
      writeFileSync(path, bytes, {flag: 'wx'})
      pos = next + 1
    }
  }
  stage(sources)
  const plan = fetchPlan(snapshot, pin.repository)
  if (plan.paths.length || plan.allowed.length) throw new Error('Pinned libraries cannot declare editable paths or grant repository access')
  if (plan.dataFiles.length) stage(plan.dataFiles)
  const files = [...hashes.keys()].sort()
  const index = files.map(file => hashes.get(file) + '  ' + file + '\n').join('')
  return {files, digest: hash(index), snapshot, name: plan.name, git: plan.git}
}

function fetchLibrary(pin, previous) {
  const work = mkdtempSync(join(cache, '.fetch-'))
  try {
    const {files, digest, snapshot, name, git} = readGit(pin, work)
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
  // Only staged providers have a repository origin and need import discovery.
  const root = fetchPlan(project, '')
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
        const result = fetchLibrary(pin, previous)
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
