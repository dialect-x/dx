import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createCompilerSession} from '../tools/compiler-session.mjs'
import {run, sourceText} from '../tools/select.mjs'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'dx trees '))
const session = createCompilerSession(sourceText)
const cmd = (args, input) => execFileSync('./dx', args, {cwd, encoding: 'utf8', input})
try {
  const entries = []
  const rows = args => {
    entries.length = 0
    run(['--json', ...args, dir], session, line => entries.push(JSON.parse(line)))
    return entries
  }
  mkdirSync(join(dir, 'nested'))
  mkdirSync(join(dir, '.hidden'))
  writeFileSync(join(dir, 'bad.dx'), '(')
  writeFileSync(join(dir, 'nested/tool.dx'), '(import std/digraph :as g)')
  writeFileSync(join(dir, '.hidden/tool.dx'), '(')
  symlinkSync(dir, join(dir, 'nested/loop'))
  const file = join(dir, 'nested/data.json')
  const source = '{"x":1.00,"x":[false,null,"(bad)"],"nested":{"x":9007199254740993}}'
  writeFileSync(file, source)
  assert.deepEqual(rows(['(file)']).map(r => r.path),
    ['bad.dx', 'nested/data.json', 'nested/tool.dx'].map(name => join(dir, name)))
  assert.deepEqual(rows(['(inside (file "tool.dx") (form import))']).map(r => r.name), ['std/digraph'])
  assert.throws(() => rows(['--write', '(replace (form import) 1)']), /directory/)
  const fields = rows(['(inside (file "data.json") (form field "x"))'])
  assert.deepEqual(fields.map(r => r.text), ['(field "x" (number "1.00"))',
    '(field "x" (array (bool "false") (nil) "(bad)"))', '(field "x" (number "9007199254740993"))'])
  assert.ok(fields.every(r => r.path === file + '#sexp'))
  assert.throws(() => run(['--write', '(replace (form field) 1)', file], session), /read-only/)
  assert.equal(readFileSync(file, 'utf8'), source)
  const tree = cmd(['run', 'tools/json-sexp.dx'], source)
  assert.equal(cmd(['select', '(form bad)', '-'], '(bad)\n'), '-:1:1: (bad)\n')
  assert.match(cmd(['select', '(form number)', '-'], tree), /9007199254740993/)
  const invalid = spawnSync('./dx', ['run', 'tools/json-sexp.dx'], {cwd, input: '[', encoding: 'utf8'})
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /invalid JSON/)
  const imports = cmd(['select', '--json', '(form import)', 'std'])
  const help = cmd(['run', 'tools/imports.dx', '-h'])
  assert.equal(help, cmd(['run', 'tools/imports.dx', '--help']))
  assert.match(help, /-r, --reverse/)
  assert.equal(cmd(['run', 'tools/imports.dx', '--dx-complete', '--rev']), '--reverse\0')
  const affected = cmd(['run', 'tools/imports.dx', '--reverse', 'std/json'], imports).trim().split('\n')
  assert.equal(affected[0], 'std/json')
  assert.ok(affected.includes('std/jsonrpc') && affected.includes('std/sexp'))
  assert.equal(affected.length, new Set(affected).size)
  const deps = cmd(['run', 'tools/imports.dx', 'std/digraph'], imports).trim().split('\n')
  assert.ok(deps.includes('std/iter') && deps.includes('std/queue'))
  assert.equal(deps.length, new Set(deps).size)
} finally {
  rmSync(dir, {recursive: true, force: true})
}
