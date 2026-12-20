import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const [, , flag, seed] = process.argv
if (flag && (flag !== '--compiler' || !seed || process.argv.length !== 4)) {
  throw new Error('Expected --compiler FILE.wasm')
}
const compiler = seed && resolve(seed)
const dx = fileURLToPath(new URL('../dx', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx git graph '))
const app = join(work, 'client')
const repos = join(work, 'repos')
const manifest = join(app, 'dx.lib')
const lock = join(app, 'dx.lock')
const entry = join(app, 'main.dx')
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Tests',
  '-c', 'user.email=tests@example.invalid', '-c', 'commit.gpgsign=false',
  '-c', 'core.hooksPath=/dev/null', ...args], {cwd, encoding: 'utf8'}).trim()
function commit(name, fields, code) {
  const dir = join(repos, name)
  git(work, 'init', '-q', dir)
  writeFileSync(join(dir, 'dx.lib'), '(library "' + name + '" (expose api) ' + fields + ')')
  writeFileSync(join(dir, 'api.dx'), code)
  git(dir, 'add', '.')
  git(dir, 'commit', '-qm', 'Snapshot')
  return git(dir, 'rev-parse', 'HEAD')
}
function command(status, ...args) {
  if (compiler) args.splice(1, 0, flag, compiler)
  const result = spawnSync(dx, args, {cwd: app, encoding: 'utf8'})
  assert.equal(result.status, status, args.join(' ') + '\n' + result.stdout + result.stderr)
  return status ? result.stderr + result.stdout : result.stdout
}
function depend(key, path, revision) {
  return '(depend ' + key + ' (git "' + path + '" "' + revision + '"))'
}
try {
  mkdirSync(app)
  mkdirSync(repos)
  const item = '(import "labels.json" :as cfg) (import "names.csv" :as labels) (struct/opaque T [(v text/T)]) ' +
    '(fn make [] T (new T (immutable-array/get (labels/title) (cfg/row)))) (fn read [(x T)] text/T (get x v))'
  mkdirSync(join(repos, 'common'))
  const labels = join(repos, 'common', 'labels.json')
  writeFileSync(labels, '{"row":0}', {flag: 'wx'})
  const table = join(repos, 'common', 'names.csv')
  writeFileSync(table, 'title\nshared\n', {flag: 'wx'})
  const shared = commit('common', '', item)
  writeFileSync(table, 'title\nchanged\n')
  const other = commit('common', '', item)
  const factory = '(import model/api :as i) (fn make [] i/T (i/make))'
  const left = commit('left', depend('model', '../common', shared), factory)
  const reader = '(import data/api :as d) (fn read [(x d/T)] text/T (d/read x))'
  const right = commit('right', depend('data', '../common/', shared), reader)
  const allow = '(allow-git "../repos/common")'
  const plan = (rev, grant = allow, producer = left) => writeFileSync(manifest, '(library "app" ' + grant +
    depend('factory', '../repos/left', producer) + depend('view', '../repos/right', rev) + ')')
  writeFileSync(entry, '(import std/cli) (import factory/api :as f) (import view/api :as v) ' +
    '(fn main [] unit/T (cli/println (v/read (f/make))))')
  plan(right, '')
  assert.match(command(1, 'fetch'), /not allowed by root: ..\/repos\/common/)
  plan(right)
  assert.match(command(1, 'fetch', '--locked'), /requires dx.lock/)
  const result = command(0, 'fetch')
  assert.equal(result.split('\n').filter(line => line.startsWith('common ')).length, 1)
  const original = readFileSync(lock, 'utf8')
  const graph = JSON.parse(original)
  assert.deepEqual(graph.roots, {factory: 'left', view: 'right'})
  assert.deepEqual(Object.keys(graph.libraries), ['common', 'left', 'right'])
  assert.deepEqual(graph.libraries.left.dependencies, {model: 'common'})
  assert.deepEqual(graph.libraries.right.dependencies, {data: 'common'})
  assert.equal(graph.libraries.common.repository, '../repos/common')
  assert.equal(graph.libraries.common.commit, shared)
  assert.deepEqual(graph.libraries.common.files, ['api.dx', 'dx.lib', 'labels.json', 'names.csv'])
  assert.deepEqual(graph.libraries.left.files, ['api.dx', 'dx.lib'])
  assert.deepEqual(graph.libraries.right.files, ['api.dx', 'dx.lib'])
  const cache = join(app, '_build/dx-deps')
  rmSync(cache, {recursive: true})
  command(0, 'fetch', '--locked')
  assert.equal(readFileSync(lock, 'utf8'), original)
  renameSync(repos, repos + '.offline')
  assert.equal(command(0, 'run', entry), 'shared\n')
  const report = JSON.parse(command(0, 'deps', '--json'))
  assert.deepEqual(report.libraries.map(lib => lib.name), ['app', 'common', 'left', 'right'])
  const snapshot = join(cache, graph.libraries.common.digest)
  renameSync(snapshot, snapshot + '.missing')
  assert.match(command(1, 'run', entry), /api.dx/)
  renameSync(snapshot + '.missing', snapshot)
  plan(right, '')
  assert.match(command(1, 'deps'), /not allowed by root/)
  plan(right)
  graph.libraries.left.dependencies.model = 'right'
  const altered = JSON.stringify(graph)
  writeFileSync(lock, altered)
  assert.match(command(1, 'deps'), /stale Git dependency/)
  renameSync(repos + '.offline', repos)
  assert.match(command(1, 'fetch', '--locked'), /Stale dx.lock/)
  assert.equal(readFileSync(lock, 'utf8'), altered)
  writeFileSync(lock, original)
  const next = commit('right', depend('data', '../common', other), reader)
  plan(next)
  const failure = command(1, 'fetch')
  assert.ok(failure.includes(shared) && failure.includes(other), failure)
  assert.match(failure, /app -> left -> common.*app -> right/)
  plan(commit('right', depend('data', '../../outside', shared), reader))
  assert.match(command(1, 'fetch'), /not allowed by root: ..\/outside/)
  plan(commit('right', '(depend data (path "../common"))', reader))
  assert.match(command(1, 'fetch'), /cannot declare editable paths/)
  assert.equal(readFileSync(lock, 'utf8'), original)
  // Move both parents to a commit that changes only the leaf's CSV table.
  plan(next, allow, commit('left', depend('model', '../common', other), factory))
  command(0, 'fetch')
  const updated = JSON.parse(readFileSync(lock, 'utf8')).libraries.common
  assert.equal(updated.commit, other)
  assert.deepEqual(updated.files, graph.libraries.common.files)
  assert.notEqual(updated.digest, graph.libraries.common.digest)
  assert.equal(command(0, 'run', entry), 'changed\n')
} finally {
  rmSync(work, {recursive: true, force: true})
}
