import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const cwd = mkdtempSync(join(tmpdir(), 'dx test host '))
const compiler = process.env.DX_COMPILER
const cache = join(cwd, 'cache')
const env = {...process.env, DX_CACHE_DIR: cache}
delete env.DX_COMPILER
const bin = join(cwd, 'bin')
const blocked = {...env, PATH: bin + ':' + env.PATH}
const file = 'value.test.dx'
const entry = join(cwd, file)
const dependency = join(cwd, 'leaf.dx')
const launcher = join(cwd, 'dx')

// Compare the entire public response with the general runner on the same sources.
function compare(status, ...options) {
  const args = [...options, file]
  const expected = spawnSync(process.execPath, [join(root, 'tools/test.mjs'), '--compiler', compiler, ...args],
    {cwd, env, encoding: 'utf8'})
  assert.equal(expected.status, status, expected.stdout + expected.stderr)
  for (const flags of [[], ['--compiler', compiler]]) {
    const got = spawnSync(launcher, ['test', ...flags, ...args], {cwd, env: blocked, encoding: 'utf8'})
    assert.equal(got.status, status, got.stdout + got.stderr)
    assert.equal(got.stdout, expected.stdout)
    assert.equal(got.stderr, expected.stderr)
  }
}

try {
  for (const path of ['std', 'compiler', 'tools', 'dx']) {
    cpSync(join(root, path), join(cwd, path), {recursive: true, force: false, errorOnExist: true})
  }
  mkdirSync(join(cwd, 'lib'))
  mkdirSync(bin)
  cpSync(compiler, join(cwd, 'lib/dx.wasm'), {force: false, errorOnExist: true})
  writeFileSync(join(bin, 'node'), '#!/bin/sh\nexit 45\n', {flag: 'wx', mode: 0o755})
  execFileSync(join(cwd, 'tools/test-host.sh'), [], {cwd, env: blocked})
  writeFileSync(dependency, '(fn value [] i32/T 42)', {flag: 'wx'})
  const source = `(import leaf)
(import std/text)
(global (mut n) i32/T 0)
(test "fresh" [seed] (let old (global/get n) (do (global/set n seed) (= old 0))))
(test "value" (= (leaf/value) 42))
(test "emoji" (text/= "abc🙂" "abc🙃"))
(test "wide" (i64/= (i64/literal "9007199254740993") (i64/literal "-1")))
(test "trap" (trap))
(test "wrap" [seed] (= seed 2147483647))`
  writeFileSync(entry, source, {flag: 'wx'})
  compare(1, '--cases', '3', '--seed', '2147483647')
  compare(0, '--filter', 'fresh')
  compare(1, '--filter', 'missing λ')
  compare(0, '--filter', 'value')
  const dir = join(cache, 'dx-test-v1')
  const records = readdirSync(dir).filter(name => name.endsWith('.wasm')).map(name => join(dir, name))
  assert.equal(records.length, 4)
  for (const path of records) utimesSync(path, 1, 1)
  compare(0, '--filter', 'value')
  assert.ok(records.every(path => statSync(path).mtimeMs === 1000))
  for (const path of records) writeFileSync(path, readFileSync(path).subarray(0, 8))
  compare(0, '--filter', 'value')
  assert.equal(records.filter(path => statSync(path).size > 8).length, 2)
  writeFileSync(dependency, '(fn value [] i32/T 41)')
  utimesSync(dependency, 1, 1)
  compare(1, '--filter', 'value')
  writeFileSync(entry, source + '\n(test "broken" absent)')
  utimesSync(entry, 1, 1)
  compare(1, '--filter', 'value')
  writeFileSync(entry, '')
  compare(1)
  // A filtered suite can eliminate a host requirement.
  writeFileSync(entry, '(import/fn read "extra" "read" [] bool/T) (test "pure" true) (test "foreign" (read))')
  compare(0, '--filter', 'pure')
  const fallback = spawnSync(launcher, ['test', file], {cwd, env, encoding: 'utf8'})
  assert.equal(fallback.status, 1)
  assert.match(fallback.stderr, /Missing test host function "extra" "read"/)
  console.log('Native focused tests matched the general runner')
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
