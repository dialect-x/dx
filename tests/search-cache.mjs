// Exercise real Moon builds without mutating the working compiler or its cache.
import assert from 'node:assert/strict'
import {execFile, execFileSync, spawnSync} from 'node:child_process'
import {cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'dx search cache '))
const dx = join(work, 'dx')
const cache = join(work, '_build/dx-search')
const args = ['search', 'needle', 'tree']
const options = {cwd: work, encoding: 'utf8'}
const expected = 'tree/file:1:needle\n'
const run = () => execFileSync(dx, args, options)
function edit(file, before, after, check) {
  const path = join(work, file)
  const original = readFileSync(path, 'utf8')
  assert.ok(original.includes(before))
  writeFileSync(path, original.replace(before, after))
  check()
  writeFileSync(path, original)
  assert.equal(run(), expected)
}
try {
  for (const name of ['dx', 'moon.mod', 'src', 'std', 'tools', 'tests']) {
    cpSync(join(root, name), join(work, name), {recursive: true})
  }
  if (existsSync(join(root, '.mooncakes'))) cpSync(join(root, '.mooncakes'), join(work, '.mooncakes'), {recursive: true})
  mkdirSync(join(work, 'tree'))
  for (const name of ['file', '.hidden', '_build']) writeFileSync(join(work, 'tree', name), 'needle')
  assert.equal(run(), expected)
  edit('tools/search.dx', 'start start 1 0', 'start start 2 0', () => {
    assert.equal(run(), 'tree/file:2:needle\n')
  })
  edit('tools/repository.dx', '"_build"', '"_other"', () => {
    assert.equal(run(), 'tree/_build:1:needle\n' + expected)
  })
  edit('std/text.dx', '(matches-units source 0 prefix 0)', 'false', () => {
    assert.equal(run(), 'tree/.hidden:1:needle\n' + expected)
  })
  edit('src/cmd/check_session/check.mbt', '    source,\n    "<input>"', '    source + fail("compiler changed"),\n    "<input>"', () => {
    const result = spawnSync(dx, args, options)
    assert.equal(result.status, 2, result.stderr)
    assert.match(result.stderr, /compiler changed/)
  })
  edit('src/cmd/check_session/check.mbt', 'pub fn compile(', 'pub fn compile(???', () => {
    const result = spawnSync(dx, args, options)
    assert.ok(result.status > 0)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /check.mbt/)
  })
  rmSync(join(work, '_build'), {recursive: true})
  const launches = await Promise.all(Array.from({length: 3}, () => promisify(execFile)(dx, args, options)))
  for (const {stdout} of launches) assert.equal(stdout, expected)
  const files = readdirSync(cache)
  assert.equal(files.length, 1)
  writeFileSync(join(cache, files[0]), 'broken')
  assert.equal(run(), expected)
} finally {
  rmSync(work, {recursive: true, force: true})
}
