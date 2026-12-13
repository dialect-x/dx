import assert from 'node:assert/strict'
import {execFileSync, spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'

const dx = fileURLToPath(new URL('../dx', import.meta.url))
const cwd = mkdtempSync(join(tmpdir(), 'dx build session-'))
const entry = join(cwd, 'main.dx')
const leaf = join(cwd, 'leaf.dx')
const output = join(cwd, 'session.wasm')
const env = {...process.env, PATH: cwd + ':' + process.env.PATH}
const fresh = format => {
  const file = join(cwd, 'fresh.' + format)
  execFileSync(dx, ['build', entry, '-o', file, '--format', format], {cwd})
  return readFileSync(file)
}

try {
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
    assert.deepEqual(await request(), {ok: false, diagnostic: leaf + ': invalid UTF-8'})
    unlinkSync(leaf)
    assert.match((await request()).diagnostic, /leaf\.dx/)
    writeFileSync(leaf, '(import std/cli) (fn go [] unit/T (cli/println "hello"))')
    assert.equal((await request()).ok, false)
    assert.deepEqual(readFileSync(output), first)
    unlinkSync(join(cwd, 'wasm-tools'))
    assert.deepEqual(await request(), {ok: true})
    const second = fresh('wasm')
    assert.notDeepEqual(second, first)
    assert.deepEqual(readFileSync(output), second)
    writeFileSync(leaf, simple)
    block('moon')
    assert.deepEqual(await request(), {ok: false, diagnostic: 'blocked'})
    assert.deepEqual(readFileSync(output), second)
    unlinkSync(join(cwd, 'moon'))
    proc.stdin.write('build\nbuild\n')
    for (let i = 0; i < 2; i++) assert.deepEqual(JSON.parse((await lines.next()).value), {ok: true})
    assert.deepEqual(readFileSync(output), first)
  } finally {
    proc.stdin.end()
    assert.deepEqual(await closed, [0, null])
  }
  const reply = execFileSync(dx, ['build', '--stdio', entry, '--format', 'wat'], {cwd, input: 'build\n'})
  assert.deepEqual(JSON.parse(reply), {ok: true})
  assert.deepEqual(readFileSync(join(cwd, 'main.wat')), fresh('wat'))
  for (const args of [['--format', 'native'], ['--source-map'], ['-o', entry]]) {
    assert.equal(spawnSync(dx, ['build', '--stdio', entry, ...args], {cwd}).status, 2)
  }
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
