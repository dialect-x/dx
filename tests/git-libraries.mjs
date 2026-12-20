import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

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
  const settings = 'src/labels 🌱.json'
  const data = '{"message":"pinned 🙂"}'
  const source = '(import "labels 🌱.json" :as cfg) (fn get-message [] text/T (cfg/message))\n'
  writeFileSync(join(lib, settings), data, {flag: 'wx'})
  writeFileSync(join(lib, 'src/example.json'), Buffer.from([0xff]), {flag: 'wx'})
  const file = join(lib, 'src/value.dx')
  writeFileSync(file, source)
  const unusedCode = '(import "example.json" :as example)'
  writeFileSync(join(lib, 'src/unused.dx'), unusedCode, {flag: 'wx'})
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
  const plain = ['dx.lib', 'src/api.dx', 'src/unused.dx', 'src/value.dx']
  assert.deepEqual(pin.files, [...plain, settings].sort())
  const cached = join(app, '_build/dx-deps', pin.digest)
  const cachedFile = join(cached, 'src/value.dx')
  assert.equal(readFileSync(cachedFile, 'utf8'), source)
  const cachedSettings = join(cached, settings)
  assert.equal(readFileSync(cachedSettings, 'utf8'), data)
  const altered = bytes.replace(pin.digest, '0'.repeat(64))
  writeFileSync(lock, altered)
  assert.match(cmd(1, 'fetch'), /differs from dx.lock/)
  assert.equal(readFileSync(lock, 'utf8'), altered)
  writeFileSync(lock, bytes)
  rmSync(cached, {recursive: true})
  cmd(0, 'fetch', '--locked', '.')
  assert.equal(readFileSync(lock, 'utf8'), bytes)
  renameSync(lib, lib + '.offline')
  cmd(0, 'check', entry)
  cmd(0, 'build', entry, '-o', 'app.wasm', '--source-map')
  const map = JSON.parse(readFileSync(join(app, 'app.wasm.map')))
  assert.ok(map.sources.includes(`_build/dx-deps/${pin.digest}/src/value.dx`), JSON.stringify(map.sources))
  assert.ok(map.sources.map(decodeURI).includes(`_build/dx-deps/${pin.digest}/${settings}`), JSON.stringify(map.sources))
  assert.equal(cmd(0, 'run', entry), 'pinned 🙂\n')
  assert.match(cmd(0, 'test', 'app.test.dx'), /1 passed/)
  // Lock verification covers the whole snapshot, including sources outside the import graph.
  const unused = join(cached, 'src/unused.dx')
  writeFileSync(unused, 'changed')
  if (compiler) assert.match(cmd(1, 'run', entry), /differs from dx.lock/)
  assert.match(cmd(1, 'test', 'app.test.dx'), /differs from dx.lock/)
  writeFileSync(unused, unusedCode)
  writeFileSync(cachedSettings, data.replace('🙂', '😀'))
  assert.match(cmd(1, 'test', 'app.test.dx'), /differs from dx.lock/)
  writeFileSync(cachedSettings, data)
  unlinkSync(lock)
  if (compiler) assert.match(cmd(1, 'run', entry), /dx\.lock/)
  assert.match(cmd(1, 'test', 'app.test.dx'), /dx\.lock/)
  writeFileSync(lock, bytes, {flag: 'wx'})
  assert.match(cmd(0, 'deps'), new RegExp(first))
  assert.deepEqual(JSON.parse(cmd(0, 'deps', '--json')).libraries[1].git,
    {repository: pin.repository, commit: first, digest: pin.digest})
  writeFileSync(cachedFile, 'broken')
  for (const args of [['deps'], ['run', entry], ['check', entry], ['test', 'app.test.dx']]) {
    assert.match(cmd(1, ...args), /differs from dx.lock/)
  }
  unlinkSync(cachedFile)
  assert.match(cmd(1, 'run', entry), /value.dx/)
  writeFileSync(cachedFile, source)
  plan(second)
  assert.match(cmd(1, 'run', entry), /stale Git dependency/)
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
  const updated = readFileSync(lock, 'utf8')
  assert.deepEqual(JSON.parse(updated).libraries.messages.files, plain)
  writeFileSync(manifest, '(library "app")')
  assert.match(cmd(1, 'deps'), /stale dx.lock/)
  writeFileSync(file, source)
  unlinkSync(join(lib, settings))
  plan(commit())
  assert.match(cmd(1, 'fetch'), /Missing Git source entry.*labels 🌱\.json/)
  assert.equal(readFileSync(lock, 'utf8'), updated)
  symlinkSync('value.dx', join(lib, settings))
  plan(commit())
  assert.match(cmd(1, 'fetch'), /Unsupported Git source entry.*labels 🌱\.json/)
  unlinkSync(join(lib, settings))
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
