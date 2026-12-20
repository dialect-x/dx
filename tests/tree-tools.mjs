import {localCompiler} from '../tools/local-compiler.mjs'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {standaloneReader} from '../tools/reader.mjs'
import {compileStandalone} from '../tools/standalone.mjs'
import {run} from '../tools/select.mjs'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'dx trees '))
const compiler = process.env.DX_COMPILER || localCompiler()
const cmd = (args, input) => execFileSync('./dx', args, {cwd, encoding: 'utf8', input})
try {
  const session = standaloneReader(compiler)
  const fixture = join(dir, 'fixture.dx')
  function compile(source) {
    writeFileSync(fixture, source)
    return new WebAssembly.Module(compileStandalone(compiler, fixture, 'module'))
  }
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
  const worlds = cmd(['select', '--forms', '(form world)', '-'], targets + targets)
  assert.equal(cmd(['run', 'tools/sexp-query.dx', 'path'], worlds), '(path "ui")\n(path "ui")\n')
  const tree = cmd(['run', 'tools/json-sexp.dx'], source)
  assert.equal(cmd(['select', '(form bad)', '-'], '(bad)\n'), '-:1:1: (bad)\n')
  assert.match(cmd(['select', '(form number)', '-'], tree), /9007199254740993/)
  assert.equal(cmd(['run', 'tools/sexp-query.dx', 'number'], tree),
    '(number "1.00")\n(number "9007199254740993")\n')
  const records = ['run', 'tools/sexp-query.dx', '--records', 'entry']
  const first = '(entry  "a\\u0062"\r\n  (entry "nested"))'
  const second = '(entry\t"🙂")'
  assert.equal(cmd(records, ' "🙂" ' + first + '\n(skip (entry)) ' + second + '\r\n'), first + '\n' + second + '\n')
  const bare = spawnSync('./dx', records, {cwd, input: '(entry) bare', encoding: 'utf8'})
  assert.equal(bare.status, 1)
  assert.equal(bare.stdout, '')
  assert.equal(bare.stderr.trim(), 'expected a tagged tree or quoted string at offset 8')
  const partial = spawnSync('./dx', records, {cwd, input: '(entry) (bad', encoding: 'utf8'})
  assert.equal(partial.status, 1)
  assert.equal(partial.stdout, '')
  assert.match(partial.stderr, /at offset 12/)
  const badTree = spawnSync('./dx', ['run', 'tools/sexp-query.dx', 'field'],
    {cwd, input: '(field "x"', encoding: 'utf8'})
  assert.equal(badTree.status, 1)
  assert.match(badTree.stderr, /expected .* at offset 10/)
  const invalid = spawnSync('./dx', ['run', 'tools/json-sexp.dx'], {cwd, input: '[', encoding: 'utf8'})
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /invalid JSON/)
  const tool = 'compiler/dependency.dx'
  const help = cmd(['run', tool, '-h'])
  assert.equal(help, cmd(['run', tool, '--help']))
  assert.match(help, /-r, --reverse/)
  assert.match(help, /-c, --component/)
  assert.equal(cmd(['run', tool, '--dx-complete', '--comp']), '--component\0')
  assert.equal(cmd(['run', tool, '--dx-complete', '--rev']), '--reverse\0')
  const wasm = join(dir, 'deps.wasm')
  cmd(['build', tool, '-o', wasm])
  const graph = (root, ...args) => spawnSync('wasmtime', ['run', '-W', 'gc=y,function-references=y,tail-call=y',
    '--dir', root + '::.', wasm, ...args], {cwd, encoding: 'utf8'})
  function report(root, ...args) {
    const result = graph(root, ...args)
    assert.equal(result.status, 0, result.stderr)
    return result.stdout.trimEnd().split('\n')
  }
  const affected = report('std', '--prefix', 'std', '--reverse', 'std/json')
  assert.equal(affected[0], 'std/json')
  assert.ok(affected.includes('std/jsonrpc') && affected.includes('std/sexp'))
  assert.equal(affected.length, new Set(affected).size)
  const deps = report('std', '--prefix', 'std', 'std/digraph')
  assert.ok(deps.includes('std/iter') && deps.includes('std/queue'))
  assert.equal(deps.length, new Set(deps).size)

  const root = join(dir, 'source')
  mkdirSync(root)
  const entry = join(root, 'app.dx')
  const valid = '(import std/text :as t) (import std/text :as t) ' +
    '(namespace view :as v (import model) (import std/json :as t)) (namespace model)'
  compile(valid + ' (fn ok [] i32/T 1)')
  writeFileSync(entry, valid)
  writeFileSync(join(root, 'alone.dx'), '(fn f [] unit/T (import ignored))')
  writeFileSync(join(root, '.hidden.dx'), '(')
  symlinkSync(join(dir, 'bad.dx'), join(root, 'link.dx'))
  assert.deepEqual(report(root, '-d', 'app'), ['std/text', 'view', 'model'])
  assert.deepEqual(report(root, '-d', 'view'), ['model', 'std/json'])
  assert.deepEqual(report(root, '-r', 'std/json'), ['std/json', 'view', 'app'])
  assert.deepEqual(report(root, 'alone'), ['alone'])
  assert.deepEqual(report(root, '-c', 'alone'), ['alone'])
  assert.deepEqual(report(root, '--prefix', 'src', '--component', 'src/alone'), ['src/alone'])
  assert.deepEqual(report(root, '--reverse', '--component', 'std/json'), ['std/json'])
  assert.deepEqual(report(root, 'view', 'app', 'view', 'alone'),
    ['view', 'app', 'alone', 'model', 'std/json', 'std/text'])
  assert.deepEqual(report(root, '--direct', 'app', 'view', 'app'), ['std/text', 'view', 'model', 'std/json'])
  assert.deepEqual(report(root, '-r', 'std/json', 'model'), ['std/json', 'model', 'view', 'app'])
  assert.deepEqual(report(root, '-r', '-d', 'std/json', 'model'), ['view', 'app'])
  for (const args of [[], ['app', 'missing', 'alone'], ['--direct', '--reverse', 'view', 'missing'],
    ['--component', 'app', 'missing']]) {
    const result = graph(root, ...args)
    assert.notEqual(result.status, 0)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, args.length ? /unknown namespace missing/ : /namespace/)
  }
  const resources = mkdtempSync(join(dir, 'data '))
  const consumer = join(resources, 'main.dx')
  writeFileSync(consumer, '(import "site.json" :as a) (import site.json :as b) (import "site.json" :as c) ' +
    '(fn main [] unit/T (if (= (a/port) (b/port)) () (trap)))', {flag: 'wx'})
  writeFileSync(join(resources, 'site.json.dx'), '(fn port [] i32/T 42)', {flag: 'wx'})
  // The report traces written imports even before the file exists.
  assert.deepEqual(report(resources, '-d', 'main'), ['"site.json"', 'site.json'])
  assert.deepEqual(report(resources, '-r', '"site.json"'), ['"site.json"', 'main'])
  assert.deepEqual(report(resources, '-r', 'site.json'), ['site.json', 'main'])
  writeFileSync(join(resources, 'site.json'), '{"port":42}', {flag: 'wx'})
  assert.equal(compileStandalone(compiler, consumer, 'check').toString(),
    'main/main (-> unit/T)\n"site.json"/port (-> i32/T)\nsite.json/port (-> i32/T)\n')
  const output = join(resources, 'out.wasm')
  cmd(['build', '--source-map', consumer, '-o', output])
  const [labels] = WebAssembly.Module.customSections(new WebAssembly.Module(readFileSync(output)), 'name')
  assert.ok(Buffer.from(labels).includes('"site.json"/port'))
  assert.ok(Buffer.from(labels).includes('site.json/port'))
  const named = '(module/name "entry") (namespace n (module/name "inner") ' +
    '(module/exports explicit) (import std/text)) (fn ok [] i32/T 1)'
  const mod = compile(named)
  {
    const [names] = WebAssembly.Module.customSections(mod, 'name')
    // The first subsection names the module and contains a length-prefixed UTF-8 string.
    assert.deepEqual(Buffer.from(names).subarray(0, 8), Buffer.from([0, 6, 5, ...Buffer.from('entry')]))
    assert.deepEqual(WebAssembly.Module.exports(mod), [{name: 'ok', kind: 'function'}])
  }
  writeFileSync(entry, named)
  assert.deepEqual(report(root, 'app'), ['app', 'n', 'std/text'])
  writeFileSync(entry, '(import sub/b)')
  mkdirSync(join(root, 'sub'))
  writeFileSync(join(root, 'sub/b.dx'), '(import app)')
  assert.deepEqual(report(root, 'app'), ['app', 'sub/b'])
  assert.deepEqual(report(root, 'sub/b', 'alone', 'app', 'sub/b'), ['sub/b', 'alone', 'app'])
  assert.deepEqual(report(root, '-r', '-d', 'sub/b', 'app', 'sub/b'), ['app', 'sub/b'])

  // The path between the two selected components must not include its one-way bridge.
  writeFileSync(entry, '(namespace a (import b) (import bridge)) (namespace b (import c)) (namespace c (import a)) ' +
    '(namespace bridge (import e)) (namespace e (import f)) (namespace f (import e))')
  assert.equal(cmd(['run', '--read-dir', root, tool, '--component', 'a']), 'a\nb\nc\n')
  assert.deepEqual(report(root, '-c', '-r', 'a'), ['a', 'c', 'b'])
  assert.deepEqual(report(root, '-c', '-d', 'a'), ['b'])
  assert.deepEqual(report(root, '-c', '-r', '-d', 'a'), ['c'])
  assert.deepEqual(report(root, '-c', 'a', 'e', 'a'), ['a', 'e', 'b', 'f', 'c'])
  assert.deepEqual(report(root, '-c', '-d', 'a', 'bridge'), ['b', 'bridge'])

  for (const [source, expected, diagnostic] of [
    ['(module/name "")', /InvalidModuleName/, 'invalid module name'],
    ['(module/name "x") (module/name 1)', /InvalidModuleName/, 'invalid module name'],
    ['(module/name "x") (module/name "x")', /DuplicateModuleName/, 'duplicate module name'],
    ['(namespace lib\n  (module/name false))', /InvalidModuleName/, '2:3: invalid module name'],
    ['(module/exports private)', /module\/exports explicit/, 'invalid module exports'],
    ['(module/exports explicit) (module/exports explicit)', /module\/exports explicit/, 'invalid module exports'],
    ['(namespace lib (module/exports))', /module\/exports explicit/, 'invalid module exports'],
    ['(import x//y)', /InvalidImport/, 'invalid import'],
    ['(import std/text :as a/b)', /InvalidImport/, 'invalid import'],
    ['(import std/text :as)', /InvalidImport/, 'invalid import'],
    ['(namespace std/x)', /InvalidImport/, 'invalid import'],
    ['(namespace a) (namespace a)', /DuplicateName/, 'duplicate name a'],
    ['(namespace a (namespace b))', /InvalidModule/, 'invalid import'],
    ['(import std/text :as t)\n(import std/json :as t)', /DuplicateName/, '2:1: duplicate name t'],
  ]) {
    assert.throws(() => compile(source + ' (fn ok [] i32/T 1)'),
      error => error.message.endsWith(diagnostic))
    writeFileSync(entry, source)
    const result = graph(root, 'app')
    assert.equal(result.status, 1, source)
    assert.equal(result.stdout, '')
    assert.ok(result.stderr.includes(diagnostic), result.stderr)
  }
  writeFileSync(entry, '(import std/text)\n(')
  const broken = graph(root, 'app')
  assert.equal(broken.status, 1)
  assert.equal(broken.stdout, '')
  assert.match(broken.stderr, /app.dx:2:1: unclosed delimiter/)
} finally {
  rmSync(dir, {recursive: true, force: true})
}
