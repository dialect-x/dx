import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const [, , flag, seed] = process.argv
if (flag !== '--compiler' || !seed || process.argv.length !== 4) {
  throw new Error('Usage: node tests/deps.mjs --compiler FILE.wasm')
}
const launcher = fileURLToPath(new URL('../dx', import.meta.url))
const workspace = mkdtempSync(join(tmpdir(), 'dx deps '))
const app = join(workspace, 'app')
const compiler = [flag, resolve(seed)]
const granted = [...compiler, '--read-dir', workspace]
function deps(status, ...args) {
  const result = spawnSync(launcher, ['deps', ...args], {cwd: app, encoding: 'utf8'})
  assert.equal(result.status, status, result.stdout + result.stderr)
  assert.equal(status ? result.stdout : result.stderr, '')
  return status ? result.stderr : result.stdout
}
function put(dir, text) {
  writeFileSync(join(workspace, dir, 'dx.lib'), text)
}
try {
  for (const dir of ['app', 'left', 'right', 'shared']) mkdirSync(join(workspace, dir))
  put('app', '(library "sample 🙂" (source "src/") (expose z a/b))')
  assert.equal(deps(0, ...compiler), deps(0))
  symlinkSync('../left', join(app, 'external'))
  assert.match(deps(1, ...compiler, '--read-dir', '.', 'external'), /inside the granted workspace/)
  // A shell search path must never redirect an explicit directory grant.
  mkdirSync(join(app, 'left'))
  put('app/left', '(library "nested")')
  const local = spawnSync(launcher, ['deps', ...compiler, '--json', 'left'], {
    cwd: app, encoding: 'utf8', env: {...process.env, CDPATH: workspace},
  })
  assert.equal(local.status, 0, local.stderr)
  assert.equal(JSON.parse(local.stdout).root, 'nested')
  const diamond = '(library "app" (depend z (path "../right/")) (depend a (path "../left")))'
  put('app', diamond)
  put('left', '(library "left" (depend data (path "../shared")))')
  put('right', '(library "right" (depend model (path "../shared/.")))')
  put('shared', '(library "common" (source "src/") (expose z a/b))')
  assert.match(deps(1, ...compiler), /outside the granted directory/)
  assert.match(deps(1, ...compiler, '--read-dir', '../left'), /inside the granted workspace/)
  assert.equal(deps(0, ...granted, app), deps(0))
  assert.equal(deps(0, ...granted, '--json', '../app'), deps(0, '--json'))
  put('shared', '(library "common" (depend parent (path "../app")))')
  for (const args of [[], granted]) {
    assert.match(deps(1, ...args), /library dependency cycle: app -> right -> common -> app/)
  }
  for (const text of [
    '(library "std")',
    '(library "a" (source "src") (source "."))',
    '(library "a" (expose x x))',
    '(library "a" (expose x/a) (depend x (path "sub")))',
    '(library "a" (depend x (path "a")) (depend x (path "b")))',
    '; header\n(library "🙂") ]',
  ]) {
    put('app', text)
    const diagnostic = message => message.slice(message.indexOf('dx.lib:'))
    const expected = diagnostic(deps(1))
    assert.match(expected, /^dx\.lib:/)
    assert.equal(diagnostic(deps(1, ...compiler)), expected)
  }
  put('app', '(library "app" (depend x (git "repo" "commit")))')
  assert.match(deps(1, ...compiler), /Git dependencies require the default compiler/)
  writeFileSync(join(app, 'dx.lock'), '', {flag: 'wx'})
  assert.match(deps(1, ...compiler), /dx.lock requires the default compiler/)
  console.log('Standalone local library reports and diagnostics matched')
} finally {
  rmSync(workspace, {recursive: true, force: true})
}
