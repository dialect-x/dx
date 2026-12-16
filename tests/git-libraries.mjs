import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {referenceCompiler} from '../tools/standalone.mjs'
import {readFile} from '../tools/check-source.mjs'

const [, , flag, seed] = process.argv
if (flag && (flag !== '--compiler' || !seed || process.argv.length !== 4)) {
  throw new Error('Expected --compiler FILE.wasm')
}
const compiler = seed && resolve(seed)
const dx = fileURLToPath(new URL('../dx', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx pinned libraries '))
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Tests',
  '-c', 'user.email=tests@example.invalid', '-c', 'commit.gpgsign=false',
  '-c', 'core.hooksPath=/dev/null', ...args], {cwd, encoding: 'utf8'}).trim()
const session = compiler ? null : referenceCompiler().createCompilerSession(readFile)
function exercise(format) {
  const app = join(work, 'app-' + format)
  const name = 'provider ' + format
  const lib = join(work, name)
  for (const dir of [app, lib]) git(work, 'init', '-q', '--object-format=' + format, dir)
  const entry = join(app, 'main.dx')
  const manifest = join(app, 'dx.lib')
  const lock = join(app, 'dx.lock')
  const cmd = (status, ...args) => {
    if (compiler) args.splice(1, 0, flag, compiler)
    const result = spawnSync(dx, args, {cwd: app, encoding: 'utf8'})
    assert.equal(result.status, status, args.join(' ') + '\n' + result.stdout + result.stderr)
    return status ? result.stderr + result.stdout : result.stdout
  }
  const plan = commit => writeFileSync(manifest,
    '(library "app" (depend n (git "../' + name + '" "' + commit + '")))')
  const commit = () => {
    git(lib, 'add', '.')
    git(lib, 'commit', '-qm', 'Snapshot')
    return git(lib, 'rev-parse', 'HEAD')
  }
  mkdirSync(join(lib, 'src'))
  writeFileSync(join(lib, 'dx.lib'), '(library "messages" (source "src") (expose api))')
  writeFileSync(join(lib, 'src/api.dx'), '(import value) (fn message [] text/T (value/get-message))')
  const source = '(fn get-message [] text/T "pinned 🙂")\n'
  const file = join(lib, 'src/value.dx')
  writeFileSync(file, source)
  writeFileSync(join(lib, 'src/unused.dx'), '', {flag: 'wx'})
  writeFileSync(join(lib, 'README'), 'ignored')
  const first = commit()
  writeFileSync(file, '(fn get-message [] text/T "new")')
  const second = commit()
  writeFileSync(file, 'broken worktree')
  writeFileSync(entry, '(import std/cli) (import n/api) (fn main [] unit/T (cli/println (api/message)))')
  writeFileSync(join(app, 'app.test.dx'), '(import std/text) (import n/api) (test "pin" (text/= (api/message) "pinned 🙂"))')
  plan('HEAD')
  assert.match(cmd(1, 'fetch'), /full lowercase commit ID/)
  plan(first)
  assert.match(cmd(1, 'check', entry), /dx.lock/)
  assert.match(cmd(0, 'fetch'), new RegExp(first))
  const bytes = readFileSync(lock, 'utf8')
  const {roots, libraries: {messages: pin}} = JSON.parse(bytes)
  assert.equal(roots.n, 'messages')
  assert.equal(pin.commit, first)
  assert.match(pin.digest, /^[a-f0-9]{64}$/)
  assert.deepEqual(pin.files, ['dx.lib', 'src/api.dx', 'src/unused.dx', 'src/value.dx'])
  const cached = join(app, '_build/dx-deps', pin.digest)
  const cachedFile = join(cached, 'src/value.dx')
  assert.equal(readFileSync(cachedFile, 'utf8'), source)
  const altered = bytes.replace(pin.digest, '0'.repeat(64))
  writeFileSync(lock, altered)
  assert.match(cmd(1, 'fetch'), /differs from dx.lock/)
  assert.equal(readFileSync(lock, 'utf8'), altered)
  writeFileSync(lock, bytes)
  rmSync(cached, {recursive: true})
  cmd(0, 'fetch', '--locked', '.')
  assert.equal(readFileSync(lock, 'utf8'), bytes)
  renameSync(lib, lib + '.offline')
  if (session) assert.equal(session.check(entry), '')
  cmd(0, 'check', entry)
  cmd(0, 'build', entry, '-o', 'app.wasm', '--source-map')
  const map = JSON.parse(readFileSync(join(app, 'app.wasm.map')))
  assert.ok(map.sources.includes(`_build/dx-deps/${pin.digest}/src/value.dx`), JSON.stringify(map.sources))
  assert.equal(cmd(0, 'run', entry), 'pinned 🙂\n')
  assert.match(cmd(0, 'test', 'app.test.dx'), /1 passed/)
  // Lock verification covers the whole snapshot, including sources outside the import graph.
  const unused = join(cached, 'src/unused.dx')
  writeFileSync(unused, 'changed')
  if (compiler) assert.match(cmd(1, 'run', entry), /differs from dx.lock/)
  assert.match(cmd(1, 'test', 'app.test.dx'), /differs from dx.lock/)
  writeFileSync(unused, '')
  unlinkSync(lock)
  if (compiler) assert.match(cmd(1, 'run', entry), /dx\.lock/)
  assert.match(cmd(1, 'test', 'app.test.dx'), /dx\.lock/)
  writeFileSync(lock, bytes, {flag: 'wx'})
  assert.match(cmd(0, 'deps'), new RegExp(first))
  assert.deepEqual(JSON.parse(cmd(0, 'deps', '--json')).libraries[1].git,
    {repository: pin.repository, commit: first, digest: pin.digest})
  writeFileSync(cachedFile, 'broken')
  if (session) assert.match(session.check(entry), /differs from dx.lock/)
  for (const args of [['deps'], ['run', entry], ['check', entry], ['test', 'app.test.dx']]) {
    assert.match(cmd(1, ...args), /differs from dx.lock/)
  }
  unlinkSync(cachedFile)
  assert.match(cmd(1, 'run', entry), /value.dx/)
  writeFileSync(cachedFile, source)
  if (session) assert.equal(session.check(entry), '')
  plan(second)
  assert.match(cmd(1, 'run', entry), /stale Git dependency/)
  if (session) assert.match(session.check(entry), /stale Git dependency/)
  cmd(1, 'fetch')
  assert.equal(readFileSync(lock, 'utf8'), bytes)
  renameSync(lib + '.offline', lib)
  const valid = readFileSync(manifest, 'utf8')
  writeFileSync(manifest, valid.replace('"app"', '"messages"'))
  assert.match(cmd(1, 'fetch'), /conflicting library/)
  assert.equal(readFileSync(lock, 'utf8'), bytes)
  writeFileSync(manifest, valid)
  cmd(0, 'fetch')
  assert.equal(cmd(0, 'run', entry), 'new\n')
  if (session) assert.equal(session.check(entry), '')
  const updated = readFileSync(lock, 'utf8')
  writeFileSync(manifest, '(library "app")')
  assert.match(cmd(1, 'deps'), /stale dx.lock/)
  if (session) assert.match(session.check(entry), /stale dx.lock/)
  symlinkSync('value.dx', join(lib, 'src/alias.dx'))
  plan(commit())
  assert.match(cmd(1, 'fetch'), /Unsupported Git source entry/)
  assert.equal(readFileSync(lock, 'utf8'), updated)
}
try {
  for (const format of ['sha1', 'sha256']) exercise(format)
} finally {
  rmSync(work, {recursive: true, force: true})
}
