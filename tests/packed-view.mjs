import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const [flag, compiler] = process.argv.slice(2)
if (flag !== '--compiler' || !compiler) throw new Error('Expected --compiler FILE.wasm')
const launcher = fileURLToPath(new URL('../dx', import.meta.url))
const fixture = fileURLToPath(new URL('./fixtures/packed-view.dx', import.meta.url))
const suite = spawnSync(launcher, ['test', '--compiler', compiler, fixture], {encoding: 'utf8'})
assert.equal(suite.status, 0, suite.stderr)
assert.match(suite.stdout, /4 passed, 0 failed/)

const cwd = mkdtempSync(join(tmpdir(), 'dx packed view '))
try {
  writeFileSync(join(cwd, 'api.dx'), `(trait Step (step [Self] Self))
(trait Read :extends Step (type Item) (read [Self] Item))
(trait/view (Cursor A) :of (Read (Item A)) :pack cursor)`, {flag: 'wx'})
  const client = join(cwd, 'main.dx')
  writeFileSync(client, `(import api :as c)
(fn increment [(n i32/T)] i32/T (+ n 1))
(fn identity [(n i32/T)] i32/T n)
(impl c/Step i32/T (step increment))
(impl c/Read i32/T (type Item i32/T) (read identity))
(test "imported child"
  (let next (method c/Step step (c/cursor 41))
    (= (method c/Read read next) 42)))`, {flag: 'wx'})
  function query(mode, ...args) {
    const result = spawnSync(launcher, [mode, '--compiler', compiler, client, ...args], {encoding: 'utf8'})
    assert.equal(result.status, 0, result.stderr)
    return result.stdout.trimEnd()
  }
  assert.match(query('test'), /1 passed, 0 failed/)
  assert.equal(query('type', '7', '8'), '(c/Cursor i32/T)')
  assert.equal(query('type', '7', '29'), '(-> (c/Cursor i32/T) (c/Cursor i32/T))')
  assert.equal(query('definition', '7', '29'), join(cwd, 'api.dx') + ':1:14')

  function reject(name, source, diagnostic) {
    const file = join(cwd, name + '.dx')
    writeFileSync(file, source, {flag: 'wx'})
    const result = spawnSync(launcher, ['check', '--compiler', compiler, file], {encoding: 'utf8'})
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, diagnostic)
  }
  reject('hidden', `(trait/object Step :type Cursor :pack cursor (step [Self] Self))
(fn increment [(n i32/T)] i32/T (+ n 1))
(impl Step i32/T (step increment))
(fn leak [] i32/T (step (cursor 0)))`, /function result expects i32\/T, got Cursor/)
  for (const [name, method] of [
    ['argument', '(combine [Self Self] Self)'],
    ['nested', '(copies [Self] (array/T Self))'],
  ]) {
    reject(name, `(trait Base ${method})
(trait Child :extends Base)
(trait/view Packed :of Child :pack pack)`, /Self is only allowed as the first object method parameter or the entire result/)
  }
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
