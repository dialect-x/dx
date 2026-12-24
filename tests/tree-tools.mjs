import {localCompiler} from '../tools/local-compiler.mjs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {standaloneReader} from '../tools/reader.mjs'
import {run} from '../tools/select.mjs'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'dx trees '))
const compiler = process.env.DX_COMPILER || localCompiler()
const cmd = (args, input) => execFileSync('./dx', args, {cwd, encoding: 'utf8', input})
try {
  const session = standaloneReader(compiler)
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
  const manifest = join(dir, 'nested/dx.lib')
  const target = '(target widget\n  (component "widget.dx") (world "demo:ui/widget@1.0.0" (path "ui")))'
  writeFileSync(manifest, '(library "ui" ' + target + ')', {flag: 'wx'})
  const targets = cmd(['select', '--forms', '(inside (file "dx.lib") (form target))', dir])
  assert.equal(targets, target + '\n')
  assert.equal(cmd(['select', '--forms', '(inside (file "dx.lib") (enclosing (form target) (form world)))', dir]), targets)
  assert.equal(cmd(['select', '--forms', '(form component)', '-'], targets), '(component "widget.dx")\n')
  assert.equal(cmd(['select', '--forms', '(form target)', join(dir, 'nested')]), targets)
  assert.equal(cmd(['select', '--forms', '(file "dx.lib")', dir]), JSON.stringify(manifest) + '\n')
  assert.equal(cmd(['select', '--forms', '(form field "x")', file]), fields.map(f => f.text + '\n').join(''))
  assert.throws(() => rows(['--forms', '(file)']), /--json/)
  assert.throws(() => run(['--write', '--forms', '(replace (form target) x)', manifest], session), /read-only/)
  assert.equal(readFileSync(manifest, 'utf8'), '(library "ui" ' + target + ')')
} finally {
  rmSync(dir, {recursive: true, force: true})
}
