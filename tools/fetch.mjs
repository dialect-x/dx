// Git and filesystem adapter. The compiler owns both manifest parsing and
// validation of the complete proposed lock before it replaces dx.lock.
import {execFileSync} from 'node:child_process'
import {createHash, randomUUID} from 'node:crypto'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {dirname, isAbsolute, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const args = process.argv.slice(2)
const usage = 'Usage: dx fetch [DIR]'
if (args.length === 1 && ['-h', '--help'].includes(args[0])) {
  console.log(usage + '\nFetch pinned Git libraries declared by DIR/dx.lib and write dx.lock.')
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

function compiler() {
  const build = execFileSync('moon', ['run', 'src/cmd/dx', '--target', 'wasm-gc', '--build-only', '--quiet'], options)
  const binary = JSON.parse(build).artifacts_path[0]
  return (...args) => execFileSync('moonrun', [binary, '--', ...args], options)
}

function readGit(pin, work) {
  const {repository, commit} = pin
  // Use a fresh bare repository. No worktree, checkout filters, submodules,
  // Git aliases or credential helpers are needed to read committed blobs.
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
  git(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--depth=1', '--', source, commit])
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
    const {name, paths, git} = JSON.parse(driver('--fetch-plan', snapshot))
    if (paths.length || Object.keys(git).length) throw new Error('Pinned Git libraries must have no dependencies')
    if (previous?.repository === pin.repository && previous.commit === pin.commit &&
        (previous.digest !== digest || previous.name !== name)) {
      throw new Error('Pinned Git content differs from dx.lock for ' + name)
    }
    const dest = join(cache, digest)
    if (!existsSync(dest)) renameSync(snapshot, dest)
    return {...pin, name, digest, files}
  } finally {
    rmSync(work, {recursive: true, force: true})
  }
}

function fetchAll() {
  const driver = compiler()
  const {git} = JSON.parse(driver('--fetch-plan', project))
  const names = Object.keys(git).sort()
  if (!names.length) throw new Error('No direct Git dependencies in dx.lib')
  const old = existsSync(lock) ? JSON.parse(readFileSync(lock, 'utf8')) : null
  if (old && (old.version !== 1 || !old.libraries)) throw new Error('Unsupported dx.lock')
  mkdirSync(cache, {recursive: true})
  const libraries = Object.create(null)
  for (const key of names) libraries[key] = fetchLibrary(git[key], old?.libraries[key], driver)
  const candidate = join(project, '.dx.lock-' + randomUUID())
  writeFileSync(candidate, JSON.stringify({version: 1, libraries}, null, 2) + '\n', {flag: 'wx'})
  try {
    driver('--check-lock', project, candidate)
    renameSync(candidate, lock)
  } finally {
    rmSync(candidate, {force: true})
  }
  for (const key of names) console.log(key + ' ' + git[key].commit)
}

try {
  fetchAll()
} catch (error) {
  console.error(error.stderr?.toString().trim() || error.stdout?.toString().trim() || error.message)
  process.exitCode = 1
}
