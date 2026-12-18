import assert from 'node:assert/strict'
import {existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test} from 'node:test'
import {copyForEdits} from './editable-copy.mjs'

test('source edits stay private across directory links, file links and read-only inputs', t => {
  const work = mkdtempSync(join(tmpdir(), 'dx editable copy '))
  t.after(() => rmSync(work, {recursive: true, force: true}))
  const source = join(work, 'source')
  const link = join(work, 'compiler')
  const copy = join(work, 'copy')
  mkdirSync(source)
  symlinkSync('source', link, 'dir')
  writeFileSync(join(work, 'outside.dx'), 'linked', {flag: 'wx'})
  symlinkSync('../outside.dx', join(source, 'body.dx'))
  writeFileSync(join(source, 'adapter.dx'), 'read-only', {flag: 'wx', mode: 0o400})
  writeFileSync(join(source, 'entry.dx'), 'unchanged', {flag: 'wx'})
  writeFileSync(join(source, 'skip'), 'unused', {flag: 'wx'})
  symlinkSync('.', join(source, 'loop'), 'dir')

  copyForEdits(link, copy, ['adapter.dx', 'body.dx'], path => !path.endsWith('skip'))
  assert.ok(lstatSync(copy).isDirectory())
  assert.ok(lstatSync(join(copy, 'loop')).isSymbolicLink())
  assert.equal(existsSync(join(copy, 'skip')), false)
  assert.equal(readFileSync(join(copy, 'entry.dx'), 'utf8'), 'unchanged')
  for (const [name, original] of [['body.dx', 'linked'], ['adapter.dx', 'read-only']]) {
    const file = join(copy, name)
    assert.ok(lstatSync(file).isFile())
    assert.equal(readFileSync(file, 'utf8'), original)
    writeFileSync(file, '(')
    assert.equal(readFileSync(join(source, name), 'utf8'), original)
  }
  assert.throws(() => copyForEdits(source, link, ['adapter.dx']), {code: 'EEXIST'})
  for (const name of ['', '.', '..', 'loop/adapter.dx']) {
    assert.throws(() => copyForEdits(source, join(work, 'other'), [name]), /direct child/)
  }
})
