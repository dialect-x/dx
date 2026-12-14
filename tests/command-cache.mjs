// Exercise the launcher's content-based dependency cache through a real command build.
import './reference.mjs'
import {cacheDir} from '../tools/cache-dir.mjs'
import assert from 'node:assert/strict'
import {execFile, execFileSync, spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync, mkdtempSync, readFileSync, rmSync, statSync, unlinkSync, utimesSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx command cache-'))
const entry = join(work, 'main.dx')
const leaf = join(work, 'leaf.dx')
const output = join(work, 'main.wat')
const args = ['build', entry, '--format', 'wat', '-o', output]
const launcher = join(root, 'dx')
const key = createHash('sha256').update(entry).digest('hex')
const record = join(cacheDir, 'dx-commands-v1', key + '.json')
const buildRecord = join(cacheDir, 'dx-commands-v1', key + '.build.json')
const freshArgs = ['run', 'src/cmd/dx', '--', '--command-file', entry]
function fresh() {
  return execFileSync('moon', freshArgs, {cwd: root, encoding: 'utf8'})
}
function build() {
  execFileSync(launcher, args)
  return readFileSync(output, 'utf8')
}
try {
  writeFileSync(entry, '(import wrapper) (fn main [] unit/T (wrapper/show))')
  writeFileSync(join(work, 'wrapper.dx'), '(import std/cli) (import leaf) (fn show [] unit/T (cli/print (leaf/message)))')
  const leafSource = value => '(fn message [] text/T "' + value + '")'
  writeFileSync(leaf, leafSource('first'))
  const first = build()
  assert.equal(fresh(), first)
  utimesSync(record, 100, 100)
  writeFileSync(join(work, 'unused.dx'), 'unrelated')
  assert.equal(build(), first)
  assert.equal(statSync(record).mtimeMs, 100000)
  const time = statSync(leaf).mtime
  writeFileSync(leaf, leafSource('other'))
  utimesSync(leaf, time, time)
  const second = build()
  assert.notEqual(second, first)
  assert.equal(second, fresh())
  const checked = JSON.parse(JSON.parse(readFileSync(record)).snapshot)
  assert.ok(checked.some(([name, source]) => name === 'leaf' && source === leafSource('first')))
  assert.ok(checked.some(([name, source]) => name === 'std/cli' && source === ''))
  writeFileSync(leaf, '(fn message [] text/T\n  42)')
  const incrementalError = spawnSync(launcher, args, {encoding: 'utf8'})
  const freshError = spawnSync('moon', freshArgs, {cwd: root, encoding: 'utf8'})
  assert.equal(incrementalError.status, 1)
  assert.equal(freshError.status, 1)
  const diagnostic = leaf + ':2:3: function result expects text/T, got i32/T'
  assert.ok(incrementalError.stderr.trimEnd().endsWith(diagnostic))
  assert.equal(freshError.stdout, '')
  assert.ok(freshError.stderr.trimEnd().endsWith(diagnostic), freshError.stderr)
  assert.equal(readFileSync(output, 'utf8'), second)
  unlinkSync(leaf)
  assert.notEqual(spawnSync(launcher, args).status, 0)
  writeFileSync(leaf, leafSource('other'))
  writeFileSync(record, '{')
  assert.equal(build(), second)
  assert.ok(JSON.parse(readFileSync(record)).inputs[leaf])
  // Changing a generic body, bound, or recursion cycle must recheck unused declarations.
  const valid = '(enum (Box T) (Wrap T)) (trait Show (show [Self] i32/T)) ' +
    '(fn (id A) [(x A)] A x) (fn (wrap B) [(x B)] B (id x)) ' + leafSource('fixed')
  writeFileSync(leaf, valid)
  assert.equal(build(), fresh())
  for (const invalid of [
    valid.replace('[(x A)] A x', '[(x A)] A 42'),
    valid.replace('(id A)', '(id (A Show))'),
    valid + ' (fn (grow A) [(x A)] unit/T (grow (variant (Box A) Wrap x)))',
  ]) {
    writeFileSync(leaf, invalid)
    const incremental = spawnSync(launcher, args, {encoding: 'utf8'})
    const cold = spawnSync('moon', freshArgs, {cwd: root, encoding: 'utf8'})
    assert.equal(incremental.status, 1)
    assert.equal(cold.status, 1)
    assert.equal(incremental.stderr.trimEnd().split('\n').at(-1), cold.stderr.trimEnd().split('\n').at(-1))
  }
  writeFileSync(leaf, valid.replace('fixed', 'repaired'))
  const otherOutput = join(work, 'concurrent.wat')
  const run = promisify(execFile)
  await Promise.all([run(launcher, args), run(launcher, [...args.slice(0, -1), otherOutput])])
  const repaired = fresh()
  assert.equal(readFileSync(output, 'utf8'), repaired)
  assert.equal(readFileSync(otherOutput, 'utf8'), repaired)
  // An entry for a different compiler must miss both cache levels.
  const stale = JSON.parse(readFileSync(record))
  stale.compiler = 'another compiler'
  stale.wat = '(module)'
  stale.digest = createHash('sha256').update(stale.wat).digest('hex')
  writeFileSync(record, JSON.stringify(stale))
  assert.equal(build(), repaired)
  assert.notEqual(JSON.parse(readFileSync(record)).compiler, stale.compiler)
  const damaged = JSON.parse(readFileSync(record))
  damaged.snapshotDigest = 'corrupt'
  writeFileSync(record, JSON.stringify(damaged))
  writeFileSync(leaf, valid.replace('fixed', 'last'))
  assert.equal(build(), fresh())
  const regenerated = JSON.parse(JSON.parse(readFileSync(record)).snapshot)
  assert.ok(regenerated.some(([name, source]) => name === 'leaf' && source.includes('"last"')))

  // Ordinary Wasm builds must not need the assembler on either cache path.
  const binary = join(work, 'main.wasm')
  const env = {...process.env, PATH: work + ':' + process.env.PATH}
  const shim = (name, command) => writeFileSync(join(work, name), '#!/bin/sh\n' + command + '\n',
    {flag: 'wx', mode: 0o755})
  const wasm = () => {
    execFileSync(launcher, ['build', entry, '--format', 'wasm', '-o', binary], {env, cwd: work})
    return readFileSync(binary)
  }
  const reference = () => execFileSync('wasm-tools', ['strip', '-d', '^name$', '-'], {input: build()})
  writeFileSync(entry, '(import leaf) (fn main [] unit/T (leaf/go))')
  const simple = '(fn go [] unit/T ())'
  writeFileSync(leaf, simple)
  const expected = reference()
  shim('wasm-tools', 'touch attempted; exit 70')
  assert.deepEqual(wasm(), expected)
  const direct = JSON.parse(readFileSync(buildRecord))
  assert.equal(direct.kind, 'wasm')
  assert.ok(direct.inputs[leaf])
  utimesSync(buildRecord, 100, 100)
  assert.deepEqual(wasm(), expected)
  if (spawnSync('jq', ['-n', 'empty | stderr']).status === 0 &&
      spawnSync('sha256sum', ['--version']).status === 0 &&
      spawnSync('base64', ['--decode'], {input: 'AA=='}).status === 0) {
    shim('node', 'exit 72')
    assert.deepEqual(wasm(), expected)
    unlinkSync(join(work, 'node'))
  }
  shim('jq', 'exit 71')
  assert.deepEqual(wasm(), expected)
  unlinkSync(join(work, 'jq'))
  assert.equal(statSync(buildRecord).mtimeMs, 100000)
  for (const damage of [{wasm: 'AAAA'}, {kind: 'wat'}, {compiler: '0'.repeat(64)}]) {
    writeFileSync(buildRecord, JSON.stringify({...direct, ...damage}))
    assert.deepEqual(wasm(), expected)
    assert.deepEqual(JSON.parse(readFileSync(buildRecord)).wasm, direct.wasm)
  }
  assert.equal(existsSync(join(work, 'attempted')), false)
  // Change only a dependency.
  // A boolean parameter needs a host adapter.
  writeFileSync(leaf, '(fn/private choose [(b bool/T)] unit/T (if b () (let _ (i32// 1 0) ()))) ' +
    '(fn go [] unit/T (choose false))')
  const fallback = reference()
  assert.notDeepEqual(fallback, expected)
  assert.throws(wasm, error => error.status === 70)
  assert.deepEqual(readFileSync(binary), expected)
  assert.equal(JSON.parse(readFileSync(buildRecord)).kind, 'fallback')
  unlinkSync(join(work, 'attempted'))
  unlinkSync(join(work, 'wasm-tools'))
  assert.deepEqual(wasm(), fallback)
  writeFileSync(leaf, simple)
  shim('wasm-tools', 'touch attempted; exit 70')
  assert.deepEqual(wasm(), expected)
  assert.equal(existsSync(join(work, 'attempted')), false)
  assert.deepEqual(reference(), expected)
  execFileSync(launcher, ['build', entry, '--source-map', '-o', binary])
  assert.ok(statSync(binary + '.map').size > 0)
  assert.deepEqual(wasm(), expected)
} finally {
  rmSync(work, {recursive: true, force: true})
  rmSync(record, {force: true})
  rmSync(buildRecord, {force: true})
}
