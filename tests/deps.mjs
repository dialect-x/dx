import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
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
  const sample = deps(0, ...compiler)
  assert.equal(sample, `(dependencies "sample 🙂"
  (library "sample 🙂"
    (manifest "dx.lib")
    (source "src")
    (expose "a/b" "z")))
`)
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
  const report = deps(0, ...granted, app)
  const json = deps(0, ...granted, '--json', '../app')
  assert.deepEqual(JSON.parse(json), {root: 'app', libraries: [
    {name: 'app', manifest: 'dx.lib', source: '.', expose: [], dependencies: {a: 'left', z: 'right'}},
    {name: 'common', manifest: '../shared/dx.lib', source: '../shared/src', expose: ['a/b', 'z'], dependencies: {}},
    {name: 'left', manifest: '../left/dx.lib', source: '../left', expose: [], dependencies: {data: 'common'}},
    {name: 'right', manifest: '../right/dx.lib', source: '../right', expose: [], dependencies: {model: 'common'}},
  ]})
  assert.deepEqual([...report.matchAll(/\(library "([^"]+)"/g)].map(m => m[1]), ['app', 'common', 'left', 'right'])
  assert.deepEqual([...report.matchAll(/\(depend "([^"]+)" "common"\)/g)].map(m => m[1]), ['data', 'model'])
  // Each arm imports the same opaque type through a different local nickname.
  put('left', '(library "left" (expose api) (depend data (path "../shared")))')
  put('right', '(library "right" (expose api) (depend model (path "../shared")))')
  put('shared', '(library "common" (source "src") (expose item))')
  mkdirSync(join(workspace, 'shared/src'))
  function write(file, source) {
    writeFileSync(join(workspace, file), source, {flag: 'wx'})
  }
  // A namespace cycle within the shared library must preserve one opaque identity on both arms.
  write('shared/src/item.dx', '(import helper) (struct/opaque T [(s text/T)]) (fn make [(s text/T)] T (new T (helper/id s))) (fn read [(x T)] text/T (get x s))')
  write('shared/src/helper.dx', '(import item) (fn id [(s text/T)] text/T s)')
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
  // Following the link before its parent grants both arms of the diamond.
  const through = [...compiler, '--workspace', 'external/..']
  assert.match(invoke(0, 'test', ...through, 'use.test.dx'), /1 passed/)
  assert.match(invoke(1, 'fetch', ...through, '--locked', '../left'), /No direct Git dependencies in dx\.lib/)
  // The two directories named left belong to different libraries.
  const sibling = [...compiler, '--workspace', 'external/../left']
  write('app/left/local.test.dx', '(test "local" true)')
  assert.match(invoke(1, 'test', ...sibling, '--list', 'left/local.test.dx'), /inside the granted workspace/)
  assert.match(invoke(1, 'fetch', ...sibling, '--locked', 'left'), /inside the granted workspace/)
  put('shared', '(library "common" (source "src"))')
  assert.match(invoke(1, 'test', ...granted, 'guide.md'), /not exposed by library 'common'/)
  put('shared', '(library "common" (source "src") (expose item))')
  write('app/dx.lock', '{}')
  assert.match(invoke(1, 'test', ...granted, 'use.test.dx'), /stale dx.lock/)
  rmSync(join(app, 'dx.lock'))
  for (const mode of ['type', 'definition']) {
    const args = ['main.dx', '2', String(call.indexOf('q/read') + 1)]
    const answer = invoke(0, mode, ...granted, ...args)
    assert.equal(answer, mode === 'type' ? '(-> common/item/T text/T)\n' : join(workspace, 'right/api.dx') + ':1:65\n')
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
  assert.match(deps(1, ...granted), /library dependency cycle: app -> right -> common -> app/)
  const repeated = 'invalid or repeated library field (expected source, expose, depend or allow-git)'
  const diagnostic = message => message.slice(message.indexOf('dx.lib:'))
  for (const [text, reason] of [
    ['(library "std")', 'expected (library "name" ...)'],
    ['(library "a" (source "src") (source "."))', repeated],
    ['(library "a" (expose x x))', 'expected unique namespace paths in expose'],
    ['(library "a" (expose x/a) (depend x (path "sub")))', "exposed namespace 'x/a' overlaps a dependency prefix"],
    ['(library "a" (depend x (path "a")) (depend x (path "b")))', repeated],
    ['; header\n(library "🙂") ]', 'manifest:2:15: unexpected closing delimiter ]'],
  ]) {
    put('app', text)
    const actual = diagnostic(deps(1, ...compiler))
    assert.equal(actual, 'dx.lib: ' + reason + '\n')
  }
  put('app', '(library "app" (depend x (git "repo" "commit")))')
  assert.match(deps(1, ...compiler), /full lowercase commit ID/)
  put('app', '(library "app" (depend x (git "repo" "' + 'a'.repeat(40) + '")))')
  assert.match(deps(1, ...compiler), /missing dx.lock/)
  put('shared', '(library "common" (source "src") (expose item))')
  put('app', diamond.slice(0, -1) + ' (target share (command "main.dx")))')
  assert.match(invoke(1, 'check', ...compiler, '--target', 'share'), /outside the granted directory/)
  assert.equal(invoke(0, 'run', ...granted, '--target', 'share'), 'shared!\n')

  // Discovery works before the command sources exist and keeps names local to each library.
  put('app', '(library "app" (depend lib (path "../shared")) (target z (command "late.dx")) (target a (command "first file.dx")))')
  put('shared', '(library "common" (source "src") (expose item) (target a (command "other🙂.dx")))')
  const targets = JSON.parse(deps(0, ...granted, '--json')).libraries
  assert.deepEqual(targets.map(lib => [lib.name, lib.targets]), [
    ['app', [{name: 'a', command: 'first file.dx'}, {name: 'z', command: 'late.dx'}]],
    ['common', [{name: 'a', command: '../shared/other🙂.dx'}]],
  ])
  assert.equal(deps(0, ...granted), `(dependencies "app"
  (library "app"
    (manifest "dx.lib")
    (source ".")
    (target "a" (command "first file.dx"))
    (target "z" (command "late.dx"))
    (depend "lib" "common"))
  (library "common"
    (manifest "../shared/dx.lib")
    (source "../shared/src")
    (expose "item")
    (target "a" (command "../shared/other🙂.dx"))))
`)
  assert.match(invoke(1, 'check', ...granted, '--target', 'z'), /regular command entry/)

  // Targets use the same library resolver and output path checks as direct files.
  const named = [...compiler, '--target', 'greet']
  const target = file => '(library "app"\n  (target greet (command "' + file + '")))'
  const greeting = value => '(import std/cli) (fn main [] unit/T (cli/println "' + value + '"))'
  write('app/first.dx', greeting('one'))
  write('app/other name.dx', '(import std/cli) (fn main [] unit/T (match (cli/args) ((:array x) (cli/println x)) (_ ())))')
  put('app', target('first.dx'))
  invoke(0, 'check', ...named)
  const output = join(app, 'target.wasm')
  function parity(file) {
    invoke(0, 'build', ...compiler, file, '-o', 'direct.wasm')
    invoke(0, 'build', ...named, '-o', 'target.wasm')
    assert.deepEqual(readFileSync(output), readFileSync(join(app, 'direct.wasm')))
  }
  parity('first.dx')
  assert.equal(invoke(0, 'run', ...named), 'one\n')
  writeFileSync(join(app, 'first.dx'), greeting('two'))
  parity('first.dx')
  assert.equal(invoke(0, 'run', ...named), 'two\n')
  put('app', target('other name.dx'))
  parity('other name.dx')
  assert.equal(invoke(0, 'run', ...named, '--target'), '--target\n')
  const good = readFileSync(output)
  assert.match(invoke(1, 'check', ...compiler, '--target', 'unknown'), /dx.lib:1:1: unknown target/)
  assert.match(invoke(2, 'build', ...compiler, '--module', '--target', 'greet'), /Usage/)
  assert.match(invoke(2, 'check', ...compiler, '--stdio', '--target', 'greet'), /Usage/)
  put('app', '(library "app" (target greet (command "first.dx"))\n  (target greet (command "other name.dx")))')
  assert.match(invoke(1, 'check', ...named), /dx.lib:2:11: duplicate target/)
  put('app', target('../left/api.dx'))
  assert.match(invoke(1, 'build', ...named, '-o', output), /dx.lib:2:26: expected a .dx file/)
  symlinkSync('../left/api.dx', join(app, 'link.dx'))
  put('app', target('link.dx'))
  assert.match(invoke(1, 'build', ...named, '-o', output), /regular command entry/)
  assert.deepEqual(readFileSync(output), good)
  put('app', '(library "app")')
  writeFileSync(join(app, 'dx.lock'), '', {flag: 'wx'})
  assert.match(deps(1, ...compiler), /stale dx.lock/)
  assert.match(invoke(1, 'check', ...granted, 'main.dx'), /stale dx.lock/)
  console.log('Standalone local library reports, imports and diagnostics matched')
} finally {
  rmSync(workspace, {recursive: true, force: true})
}
