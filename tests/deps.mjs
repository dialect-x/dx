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
const granted = [...compiler, '--workspace', workspace]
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
  assert.match(deps(1, ...compiler, '--workspace', '.', 'external'), /inside the granted workspace/)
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
  assert.match(deps(1, ...compiler, '--workspace', '../left'), /inside the granted workspace/)
  assert.equal(deps(0, ...granted, app), deps(0))
  assert.equal(deps(0, ...granted, '--json', '../app'), deps(0, '--json'))
  // Each arm imports the same opaque type through a different local nickname.
  put('left', '(library "left" (expose api) (depend data (path "../shared")))')
  put('right', '(library "right" (expose api) (depend model (path "../shared")))')
  put('shared', '(library "common" (source "src") (expose item))')
  mkdirSync(join(workspace, 'shared/src'))
  function write(file, source) {
    writeFileSync(join(workspace, file), source, {flag: 'wx'})
  }
  write('shared/src/item.dx', '(struct/opaque T [(s text/T)]) (fn make [(s text/T)] T (new T s)) (fn read [(x T)] text/T (get x s))')
  write('left/detail.dx', '(fn label [] text/T "shared")')
  write('left/api.dx', '(import data/item) (import detail) (fn make [] item/T (item/make (detail/label)))')
  write('right/detail.dx', '(fn suffix [] text/T "!")')
  write('right/api.dx', '(import std/text) (import model/item :as i) (import detail) (fn read [(x i/T)] text/T (text/format (i/read x) (detail/suffix)))')
  const imports = '(import std/text) (import a/api :as f) (import z/api :as q)'
  const call = '(fn message [] text/T (q/read (f/make)))'
  write('app/main.dx', [imports, call, '(import std/cli)', '(fn main [] unit/T (cli/println (message)))'].join('\n'))
  write('app/use.test.dx', imports + ' (test "shared type" (text/= (q/read (f/make)) "shared!"))')
  write('app/guide.md', ['```dx', imports, '(test "docs" (text/= (q/read (f/make)) "shared!"))', '```'].join('\n'))
  function invoke(status, mode, ...args) {
    const result = spawnSync(launcher, [mode, ...args], {cwd: app, encoding: 'utf8'})
    assert.equal(result.status, status, result.stdout + result.stderr)
    if (status) assert.equal(result.stdout, '')
    return status ? result.stderr : result.stdout
  }
  assert.match(invoke(1, 'check', ...compiler, 'main.dx'), /outside the granted directory/)
  invoke(0, 'check', ...granted, 'main.dx')
  assert.equal(invoke(0, 'run', ...granted, 'main.dx'), 'shared!\n')
  invoke(0, 'build', ...granted, 'main.dx', '-o', 'main.wasm')
  const built = spawnSync('wasmtime', ['main.wasm'], {cwd: app, encoding: 'utf8'})
  assert.equal(built.status, 0, built.stderr)
  assert.equal(built.stdout, 'shared!\n')
  assert.match(invoke(0, 'test', ...granted, 'use.test.dx', 'guide.md'), /2 passed/)
  assert.match(invoke(1, 'test', ...compiler, 'use.test.dx'), /outside the granted directory/)
  put('shared', '(library "common" (source "src"))')
  assert.match(invoke(1, 'test', ...granted, 'guide.md'), /not exposed by library 'common'/)
  put('shared', '(library "common" (source "src") (expose item))')
  write('app/dx.lock', '{}')
  assert.match(invoke(1, 'test', ...granted, 'use.test.dx'), /stale dx.lock/)
  rmSync(join(app, 'dx.lock'))
  for (const mode of ['type', 'definition']) {
    const args = ['main.dx', '2', String(call.indexOf('q/read') + 1)]
    assert.equal(invoke(0, mode, ...granted, ...args), invoke(0, mode, ...args))
  }
  write('app/grant.dx', [
    '(import std/cli)',
    '(fn main [] unit/T',
    '  (match (cli/read-file-text "left/dx.lib")',
    '    ((Ok _) (cli/println "readable"))',
    '    ((Err _) (cli/println "unavailable"))))',
  ].join('\n'))
  assert.equal(invoke(0, 'run', ...granted, 'grant.dx'), 'unavailable\n')
  assert.equal(invoke(0, 'run', ...granted, '--read-dir', workspace, 'grant.dx'), 'readable\n')
  assert.match(invoke(1, 'check', ...compiler, '--workspace', '../left', 'main.dx'), /inside the granted workspace/)
  write('app/hidden.dx', '(import a/api) (import indirect)')
  write('app/indirect.dx', '(import a/detail)')
  write('app/inline.dx', '(namespace a/api (fn f [] i32/T 0))')
  for (const file of ['hidden.dx', 'inline.dx']) {
    assert.match(invoke(1, 'check', ...granted, file), /not exposed by library 'left'/)
  }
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
  assert.match(deps(1, ...compiler), /full lowercase commit ID/)
  put('app', '(library "app" (depend x (git "repo" "' + 'a'.repeat(40) + '")))')
  assert.match(deps(1, ...compiler), /missing dx.lock/)
  put('app', '(library "app")')
  writeFileSync(join(app, 'dx.lock'), '', {flag: 'wx'})
  assert.match(deps(1, ...compiler), /stale dx.lock/)
  assert.match(invoke(1, 'check', ...granted, 'main.dx'), /stale dx.lock/)
  console.log('Standalone local library reports, imports and diagnostics matched')
} finally {
  rmSync(workspace, {recursive: true, force: true})
}
