import {localCompiler} from '../tools/local-compiler.mjs'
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
const workspace = (process.env.DX_COMPILER || localCompiler()) ? ['--workspace', work] : []
const connect = name => writeFileSync(manifest,
  '(library "app" (depend numbers (path "../' + name + '")))')
const command = (status, ...args) => {
  if (args[1] !== '-h') args.splice(1, 0, ...workspace)
  const result = spawnSync(dx, args, {cwd: app, encoding: 'utf8'})
  assert.equal(result.status, status, result.stderr + result.stdout)
  if (status && args[0] === 'deps') assert.equal(result.stdout, '')
  return status ? result.stderr : result.stdout
}
const run = () => command(0, 'run', entry)
mkdirSync(join(app, 'numbers'), {recursive: true})
const proc = spawn(dx, ['check', ...workspace, '--stdio', entry], {cwd: app, stdio: ['pipe', 'pipe', 'inherit']})
const closed = once(proc, 'close')
const lines = createInterface({input: proc.stdout})[Symbol.asyncIterator]()
async function query(message = 'check') {
  proc.stdin.write(message + '\n')
  return JSON.parse((await lines.next()).value)
}
try {
  assert.match(command(0, 'deps', '-h'), /dx deps/)
  assert.match(command(2, 'deps', '--unknown'), /Usage/)
  assert.match(command(1, 'deps'), /dx.lib/)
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
  // Resolve the edited entry through the same sibling library as a regular check.
  const patch = '(replace (atom cli/println) cli/eprintln)'
  const deniedPatch = spawnSync(dx, ['select', '--check', '--write', patch, entry], {cwd: app, encoding: 'utf8'})
  assert.equal(deniedPatch.status, 2, deniedPatch.stderr)
  assert.match(deniedPatch.stderr, /first\/dx\.lib: outside the granted directory/)
  assert.match(command(0, 'select', '--check', patch, entry), /cli\/println => cli\/eprintln/)
  assert.equal(readFileSync(entry, 'utf8'), program)
  if (workspace.length) {
    const denied = spawnSync(dx, ['check', entry], {cwd: app, encoding: 'utf8'})
    assert.equal(denied.status, 1)
    assert.match(denied.stderr, /first\/dx\.lib: outside the granted directory/)
  }
  assert.equal(run(), 'first\n')
  assert.equal(run(), 'first\n')
  if (workspace.length) {
    // An earlier build with a wider workspace cannot authorize this invocation.
    const denied = spawnSync(dx, ['run', entry], {cwd: app, encoding: 'utf8'})
    assert.equal(denied.status, 1)
    assert.equal(denied.stdout, '')
    assert.match(denied.stderr, /first\/dx\.lib: outside the granted directory/)
    const lock = join(app, 'dx.lock')
    assert.deepEqual(await query(), {ok: true})
    const draft = '(import numbers/math :as m) (fn result [] text/T (let x (m/message) x))'
    const rename = 'check-source ' + JSON.stringify(draft) + ' rename --offset ' + draft.indexOf('x (m') + ' label'
    const preview = {ok: true, source: draft.replace('let x', 'let label').replace(') x))', ') label))')}
    const patch = 'check-source ' + JSON.stringify(draft) + ' patch (replace (atom x) label)'
    assert.deepEqual(await query(patch), preview)
    assert.deepEqual(await query(rename), preview)
    writeFileSync(lock, 'invalid', {flag: 'wx'})
    assert.match((await query(patch)).diagnostic, /dx\.lock/)
    assert.match((await query(rename)).diagnostic, /dx\.lock/)
    assert.match((await query()).diagnostic, /dx\.lock/)
    assert.match(command(1, 'run', entry), /dx\.lock/)
    unlinkSync(lock)
    assert.deepEqual(await query(patch), preview)
    assert.deepEqual(await query(rename), preview)
    assert.deepEqual(await query(), {ok: true})
    assert.equal(run(), 'first\n')
  }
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
  const suite = join(app, 'client.test.dx')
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

  // Both arms of the diamond must agree on a single opaque type.
  for (const dir of ['left', 'right', 'common', 'other']) mkdirSync(join(work, dir))
  const put = (path, source) => writeFileSync(join(work, path), source)
  const edge = (dir, nickname, target) => put(dir + '/dx.lib',
    '(library "' + dir + '" (expose api) (depend ' + nickname + ' (path "../' + target + '")))')
  const shared = '(library "common" (expose item))'
  put('common/dx.lib', shared)
  put('other/dx.lib', shared)
  const item = value => '(struct/opaque T [(s text/T)]) (fn new-item [] T (new T "' + value +
    '")) (fn read [(x T)] text/T (get x s))'
  put('common/item.dx', item('shared'))
  edge('left', 'model', 'common')
  edge('right', 'data', 'common/')
  put('left/api.dx', '(import model/item) (fn make [] item/T (item/new-item))')
  put('right/api.dx', '(import data/item :as i) (fn read [(x i/T)] text/T (i/read x))')
  const diamond = '(library "app" (depend factory (path "../left")) (depend query (path "../right")))'
  writeFileSync(manifest, diamond)
  const report = command(0, 'deps')
  assert.equal(command(0, 'deps', app), report)
  assert.equal(command(0, 'deps', '../app'), report)
  const graph = () => JSON.parse(command(0, 'deps', '--json'))
  assert.deepEqual(graph(), {root: 'app', libraries: [
    {name: 'app', manifest: 'dx.lib', source: '.', expose: [], dependencies: {factory: 'left', query: 'right'}},
    {name: 'common', manifest: '../common/dx.lib', source: '../common', expose: ['item'], dependencies: {}},
    {name: 'left', manifest: '../left/dx.lib', source: '../left', expose: ['api'], dependencies: {model: 'common'}},
    {name: 'right', manifest: '../right/dx.lib', source: '../right', expose: ['api'], dependencies: {data: 'common'}},
  ]})
  assert.equal((report.match(/\(library "common"/g) ?? []).length, 1)
  assert.ok(report.includes('(depend "data" "common")'))
  writeFileSync(entry, '(import factory/api :as f) (import query/api :as q) (import std/cli) ' +
    '(fn main [] unit/T (cli/println (q/read (f/make))))')
  assert.deepEqual(await query(), {ok: true})
  assert.equal(run(), 'shared\n')
  put('common/item.dx', item('changed'))
  assert.equal(run(), 'changed\n')
  edge('right', 'data', 'other')
  const conflict = (await query()).diagnostic
  assert.match(conflict, /app -> left -> common .*common\/dx.lib/)
  assert.match(conflict, /app -> right -> common .*other\/dx.lib/)
  assert.ok(command(1, 'run', entry).includes(conflict))
  assert.ok(command(1, 'deps').includes(conflict))
  edge('right', 'data', 'common/')
  put('common/dx.lib', '(library "common" (depend parent (path "../app")))')
  const cycle = (await query()).diagnostic
  assert.match(cycle, /cycle: app -> left -> common -> app/)
  assert.ok(command(1, 'deps', '--json').includes(cycle))
  put('common/dx.lib', shared)
  assert.deepEqual(await query(), {ok: true})
  assert.equal(run(), 'changed\n')

  // The two providers are already loaded when bridge is resolved.
  // Only the binding in bridge/dx.lib changes, never the ordered source list.
  mkdirSync(join(work, 'bridge'))
  put('left/api.dx', '(fn value [] i32/T 42)')
  put('right/api.dx', '(fn value [] bool/T true)')
  put('bridge/api.dx', '(import chosen/api :as c) (fn (unused A) [(x A)] i32/T (c/value))')
  edge('bridge', 'chosen', 'left')
  writeFileSync(manifest, diamond.slice(0, -1) + ' (depend link (path "../bridge")))')
  writeFileSync(entry, '(import factory/api :as a) (import query/api :as b) (import link/api) (fn main [] unit/T ())')
  assert.deepEqual(await query(), {ok: true})
  assert.equal(run(), '')
  const chosen = () => graph().libraries.find(lib => lib.name === 'bridge').dependencies.chosen
  assert.equal(chosen(), 'left')
  edge('bridge', 'chosen', 'right')
  assert.equal(chosen(), 'right')
  const fresh = command(1, 'check', entry).trim()
  assert.match(fresh, /bridge\/api.dx:.*expects i32\/T, got bool\/T/)
  assert.equal((await query()).diagnostic, fresh)
  assert.ok(command(1, 'run', entry).includes(fresh))
} finally {
  proc.stdin.end()
  await closed
  rmSync(work, {recursive: true, force: true})
}
