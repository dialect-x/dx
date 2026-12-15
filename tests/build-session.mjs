import './reference.mjs'
import {standaloneSession} from '../tools/standalone-session.mjs'
import {compileStandalone, definitionPath, sourceLayout} from '../tools/standalone.mjs'
import assert from 'node:assert/strict'
import {execFileSync, spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {linkSync, symlinkSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'

const [, , flag, seed] = process.argv
if (flag && (flag !== '--compiler' || !seed)) throw new Error('Expected --compiler FILE.wasm')

const dx = fileURLToPath(new URL('../dx', import.meta.url))
const cwd = mkdtempSync(join(tmpdir(), 'dx build session-'))
// Hard links require the compiler and its output to share a filesystem.
const standalone = seed && join(cwd, 'compiler.wasm')
if (standalone) process.env.DX_COMPILER = standalone
const entry = join(cwd, 'main.dx')
const leaf = join(cwd, 'leaf.dx')
const output = join(cwd, 'session.wasm')
const env = {...process.env, PATH: cwd + ':' + process.env.PATH}
const fresh = (format, ...flags) => {
  const file = join(cwd, 'fresh.' + format)
  execFileSync(dx, ['build', ...flags, entry, '-o', file, '--format', format], {cwd})
  return readFileSync(file)
}

// Alternate command and module emission on one prepared graph, including after a failed build.
async function mixedBuilds() {
  const session = standaloneSession(standalone, entry)
  const manifest = join(cwd, 'dx.lib')
  async function verify(plain) {
    const query = plain ? 'module-inputs' : 'build-inputs'
    const {wasm, inputs} = JSON.parse(compileStandalone(standalone, entry, query))
    const layout = sourceLayout(entry)
    const sources = inputs.filter(([, digest]) => digest !== null).map(([path]) => definitionPath(path, layout))
    assert.deepEqual(await session.build(plain), {ok: true, wasm, sources})
  }
  try {
    writeFileSync(manifest, '(library "example")', {flag: 'wx'})
    writeFileSync(entry, '(import leaf) (namespace local (fn value [] i32/T 1)) (fn main [] unit/T (leaf/go))')
    writeFileSync(leaf, '(fn go [] unit/T ())')
    assert.deepEqual(await session.check(), {ok: true})
    await verify(false)
    await verify(true)
    await verify(false)
    writeFileSync(leaf, '(fn go [] unit/T false)')
    assert.equal((await session.build(false)).ok, false)
    writeFileSync(leaf, '(import std/cli) (fn go [] unit/T (cli/println "fixed"))')
    await verify(true)
    await verify(false)
    // Moving a dependency later must also move its position in the next validation pass.
    const extra = join(cwd, 'extra.dx')
    writeFileSync(extra, '(fn value [] i32/T 1)', {flag: 'wx'})
    const body = '(fn answer [] i32/T (extra/value)) (fn main [] unit/T (leaf/go))'
    writeFileSync(entry, '(import extra) (import leaf) ' + body)
    await verify(true)
    writeFileSync(entry, '(import leaf) (import extra) ' + body)
    await verify(true)
    writeFileSync(extra, '(fn value [] i32/T 2)')
    await verify(true)
    writeFileSync(leaf, '(fn go [] unit/T ())')
    writeFileSync(extra, '(fn value [] i32/T 3)')
    await verify(true)
    writeFileSync(entry, '(fn answer [] i32/T 42)')
    assert.equal((await session.build(false)).ok, false)
    await verify(true)
    writeFileSync(entry, '(fn main [] unit/T ())')
    await verify(false)
    assert.deepEqual(await session.check(), {ok: true})
    const alias = join(cwd, 'alias.wasm')
    linkSync(manifest, alias)
    const denied = execFileSync(dx, ['build', '--stdio', entry, '-o', alias], {cwd, input: 'build\n'})
    assert.match(JSON.parse(denied).diagnostic, /Invalid output path/)
    assert.equal(readFileSync(alias, 'utf8'), '(library "example")')
  } finally {
    session.close()
    unlinkSync(manifest)
  }
}

try {
  if (standalone) writeFileSync(standalone, readFileSync(seed), {flag: 'wx'})
  writeFileSync(entry, '(import leaf) (fn main [] unit/T (leaf/go))')
  const simple = '(fn go [] unit/T ())'
  writeFileSync(leaf, simple)
  const proc = spawn(dx, ['build', '--stdio', 'main.dx', '-o', 'session.wasm'],
    {cwd, env, stdio: ['pipe', 'pipe', 'inherit']})
  const closed = once(proc, 'close')
  const lines = createInterface({input: proc.stdout})[Symbol.asyncIterator]()
  async function request(line = 'build') {
    proc.stdin.write(line + '\n')
    return JSON.parse((await lines.next()).value)
  }
  try {
    assert.deepEqual(await request('check'), {ok: false, diagnostic: 'expected build'})
    const block = name => writeFileSync(join(cwd, name), '#!/bin/sh\necho blocked\nexit 1\n',
      {flag: 'wx', mode: 0o755})
    block('wasm-tools')
    if (standalone) block('moon')
    assert.deepEqual(await request(), {ok: true})
    const first = fresh('wasm')
    assert.deepEqual(readFileSync(output), first)
    writeFileSync(leaf, '(fn go [] unit/T 1)')
    const invalid = spawnSync(dx, ['build', entry], {cwd, encoding: 'utf8'})
    const reply = await request()
    assert.equal(invalid.status, 1)
    assert.equal(reply.ok, false)
    assert.ok(invalid.stderr.trimEnd().endsWith(reply.diagnostic), invalid.stderr)
    writeFileSync(leaf, Buffer.from([255]))
    const utf8 = await request()
    if (standalone) {
      assert.equal(utf8.ok, false)
      assert.match(utf8.diagnostic, /leaf\.dx.*invalid UTF-8/)
    } else assert.deepEqual(utf8, {ok: false, diagnostic: leaf + ': invalid UTF-8'})
    unlinkSync(leaf)
    assert.match((await request()).diagnostic, /leaf\.dx/)
    assert.deepEqual(readFileSync(output), first)
    writeFileSync(leaf, '(import std/cli) (fn go [] unit/T (cli/println "hello"))')
    if (!standalone) {
      assert.equal((await request()).ok, false)
      assert.deepEqual(readFileSync(output), first)
      unlinkSync(join(cwd, 'wasm-tools'))
    }
    assert.deepEqual(await request(), {ok: true})
    const second = fresh('wasm')
    assert.notDeepEqual(second, first)
    assert.deepEqual(readFileSync(output), second)
    writeFileSync(leaf, simple)
    if (standalone) {
      for (const target of [entry, leaf, standalone]) {
        unlinkSync(output)
        linkSync(target, output)
        const denied = await request()
        assert.equal(denied.ok, false)
        assert.match(denied.diagnostic, /Invalid output path/)
        assert.deepEqual(readFileSync(output), readFileSync(target))
      }
      unlinkSync(output)
      symlinkSync(leaf, output)
      assert.match((await request()).diagnostic, /Invalid output path/)
      unlinkSync(output)
    } else {
      block('moon')
      assert.deepEqual(await request(), {ok: false, diagnostic: 'blocked'})
      assert.deepEqual(readFileSync(output), second)
      unlinkSync(join(cwd, 'moon'))
    }
    proc.stdin.write('build\nbuild\n')
    for (let i = 0; i < 2; i++) assert.deepEqual(JSON.parse((await lines.next()).value), {ok: true})
    assert.deepEqual(readFileSync(output), first)
  } finally {
    proc.stdin.end()
    assert.deepEqual(await closed, [0, null])
  }
  writeFileSync(leaf, '(import std/cli) (fn go [] unit/T (cli/println "hello"))')
  const wat = join(cwd, 'main.wat')
  const reply = execFileSync(dx, ['build', '--stdio', entry, '--format', 'wat'], {cwd, input: 'build\n'})
  assert.deepEqual(JSON.parse(reply), {ok: true})
  assert.deepEqual(readFileSync(wat), fresh('wat'))
  if (standalone) {
    assert.equal(spawnSync(dx, ['build', '--stdio', entry, '-o', standalone], {cwd}).status, 2)
    execFileSync('wasm-tools', ['parse', wat, '-o', output])
    const printed = execFileSync('wasmtime', ['run', '-W', 'gc=y,function-references=y,tail-call=y', output])
    assert.equal(printed.toString(), 'hello\n')
    const failed = execFileSync(dx, ['build', '--stdio', entry, '--format', 'wat'], {cwd, env, input: 'build\n'})
    assert.equal(JSON.parse(failed).ok, false)
    assert.deepEqual(readFileSync(wat), fresh('wat'))
  }
  for (const args of [['--format', 'native'], ['--source-map'], ['-o', entry]]) {
    assert.equal(spawnSync(dx, ['build', '--stdio', entry, ...args], {cwd}).status, 2)
    assert.equal(spawnSync(dx, ['build', '--module', entry, ...args], {cwd}).status, 2)
    assert.equal(spawnSync(dx, ['build', '--module', '--stdio', entry, ...args], {cwd}).status, 2)
  }
  writeFileSync(entry, '(import leaf) (fn answer [] i32/T (leaf/value))')
  writeFileSync(leaf, '(fn value [] i32/T 42)')
  const build = ['build', '--module', entry]
  execFileSync(dx, [...build, '--format', 'wat'], {cwd})
  execFileSync('wasm-tools', ['parse', wat, '-o', output])
  const answer = () => new WebAssembly.Instance(new WebAssembly.Module(readFileSync(output))).exports.answer()
  assert.equal(answer(), 42)
  writeFileSync(leaf, '(fn value [] i32/T 43)')
  execFileSync(dx, [...build, '-o', output], {cwd})
  assert.equal(answer(), 43)
  writeFileSync(leaf, '(fn value [] i32/T false)')
  assert.equal(spawnSync(dx, [...build, '-o', output], {cwd}).status, 1)
  assert.equal(answer(), 43)

  const resident = ['build', '--module', '--stdio', entry]
  const worker = spawn(dx, [...resident, '-o', output], {cwd, stdio: ['pipe', 'pipe', 'inherit']})
  const exit = once(worker, 'close')
  const results = createInterface({input: worker.stdout})[Symbol.asyncIterator]()
  async function rebuild() {
    worker.stdin.write('build\n')
    return JSON.parse((await results.next()).value)
  }
  async function verify(value) {
    assert.deepEqual(await rebuild(), {ok: true})
    assert.deepEqual(readFileSync(output), fresh('wasm', '--module'))
    assert.equal(answer(), value)
  }
  try {
    assert.equal((await rebuild()).ok, false)
    assert.equal(answer(), 43)
    writeFileSync(leaf, '(fn value [] i32/T 44)')
    await verify(44)
    writeFileSync(entry, '(import leaf) (fn answer [] i32/T (+ 1 (leaf/value)))')
    await verify(45)
    const good = readFileSync(output)
    unlinkSync(leaf)
    assert.equal((await rebuild()).ok, false)
    assert.deepEqual(readFileSync(output), good)
    writeFileSync(leaf, '(fn value [] i32/T 45)')
    await verify(46)
    unlinkSync(output)
    linkSync(leaf, output)
    assert.match((await rebuild()).diagnostic, /Invalid output path/)
    assert.equal(readFileSync(output, 'utf8'), '(fn value [] i32/T 45)')
    unlinkSync(output)
    await verify(46)
  } finally {
    worker.stdin.end()
    assert.deepEqual(await exit, [0, null])
  }
  const library = execFileSync(dx, [...resident, '--format', 'wat'], {cwd, input: 'build\n'})
  assert.deepEqual(JSON.parse(library), {ok: true})
  assert.deepEqual(readFileSync(wat), fresh('wat', '--module'))
  if (standalone) await mixedBuilds()
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
