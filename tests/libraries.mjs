import assert from 'node:assert/strict'
import {spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'

const dx = fileURLToPath(new URL('../dx', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx libraries '))
const app = join(work, 'app')
const entry = join(app, 'main.dx')
const manifest = join(app, 'dx.lib')
const connect = name => writeFileSync(manifest,
  '(library "app" (depend numbers (path "../' + name + '")))')
const command = (status, ...args) => {
  const result = spawnSync(dx, args, {cwd: app, encoding: 'utf8'})
  assert.equal(result.status, status, result.stderr + result.stdout)
  return status ? result.stderr : result.stdout
}
const run = () => command(0, 'run', entry)
mkdirSync(join(app, 'numbers'), {recursive: true})
const proc = spawn(dx, ['check', '--stdio', entry], {cwd: app, stdio: ['pipe', 'pipe', 'inherit']})
const closed = once(proc, 'close')
const lines = createInterface({input: proc.stdout})[Symbol.asyncIterator]()
async function query(message = 'check') {
  proc.stdin.write(message + '\n')
  return JSON.parse((await lines.next()).value)
}
try {
  const program = '(import std/cli)\n(import numbers/math :as m)\n(fn main [] unit/T (cli/println (m/message)))'
  writeFileSync(entry, program)
  writeFileSync(join(app, 'numbers/math.dx'), '(fn message [] text/T "local")')
  writeFileSync(join(app, 'detail.dx'), '(fn value [] text/T "wrong")')
  for (const name of ['first', 'second']) {
    const dir = join(work, name)
    mkdirSync(join(dir, 'src'), {recursive: true})
    writeFileSync(join(dir, 'dx.lib'), '(library "arithmetic" (source "src") (expose math))')
    writeFileSync(join(dir, 'src/math.dx'),
      '(import detail) (fn/private secret [] text/T (detail/value)) (fn message [] text/T (secret))')
    writeFileSync(join(dir, 'src/detail.dx'), '(fn value [] text/T "' + name + '")')
  }
  assert.equal(run(), 'local\n')
  assert.deepEqual(await query(), {ok: true})
  connect('first')
  assert.equal(run(), 'first\n')
  assert.equal(run(), 'first\n')
  assert.equal(command(0, 'type', entry, '3', '34'), '(-> text/T)\n')
  assert.deepEqual(await query('type 3 34'), {ok: true, type: '(-> text/T)'})
  unlinkSync(manifest)
  assert.deepEqual(await query(), {ok: true})
  assert.equal(run(), 'local\n')
  connect('first')
  assert.deepEqual(await query(), {ok: true})
  const detail = join(work, 'first/src/detail.dx')
  writeFileSync(detail, '(fn value [] text/T "edited")')
  assert.equal(run(), 'edited\n')
  writeFileSync(detail, '(fn value [] i32/T 1)')
  const diagnostic = (await query()).diagnostic
  assert.match(diagnostic, /first\/src\/math.dx:1:.*expects text\/T, got i32\/T/)
  assert.ok(command(1, 'check', entry).includes(diagnostic))
  connect('second')
  assert.deepEqual(await query(), {ok: true})
  assert.equal(run(), 'second\n')
  connect('first')
  assert.match((await query()).diagnostic, /first\/src\/math.dx/)
  assert.match(command(1, 'run', entry), /first\/src\/math.dx/)
  connect('second')
  const output = join(app, 'app.wasm')
  command(0, 'build', entry, '--source-map', '-o', output)
  assert.ok(JSON.parse(readFileSync(output + '.map')).sources.includes('../second/src/detail.dx'))
  const suite = join(app, 'client_test.dx')
  writeFileSync(suite, '(import numbers/math :as m) (test "message" (text/= (m/message) "second"))')
  command(0, 'test', suite)
  writeFileSync(entry, program.replace('m/message', 'm/secret'))
  assert.equal((await query()).ok, false)
  writeFileSync(entry, '(import numbers/detail)')
  assert.match(command(1, 'check', entry), /not exposed/)
  writeFileSync(entry, program)
  writeFileSync(join(work, 'second/dx.lib'), '(library "arithmetic" (source "src"))')
  assert.match((await query()).diagnostic, /not exposed/)
  assert.match(command(1, 'run', entry), /not exposed/)
  assert.match(command(1, 'test', suite), /not exposed/)
  unlinkSync(manifest)
  assert.equal(run(), 'local\n')
  assert.deepEqual(await query(), {ok: true})
} finally {
  proc.stdin.end()
  await closed
  rmSync(work, {recursive: true, force: true})
}
