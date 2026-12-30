import assert from 'node:assert/strict'
import {readFileSync, writeFileSync} from 'node:fs'
import {moduleSnapshot} from '../tools/check-source.mjs'
import {createCompiler} from '../tools/in-memory.mjs'

const module = new WebAssembly.Module(readFileSync(process.argv[2]))
assert.deepEqual(WebAssembly.Module.imports(module), [])
const adapter = new WebAssembly.Instance(module).exports
const {memory} = adapter
assert.equal(memory.buffer.byteLength, 65536)
assert.throws(() => memory.grow(1), RangeError)
const compiler = createCompiler(module)
const entry = 'app.dx'
const empty = compiler.compile({[entry]: ''}, entry)
assert.ifError(empty.error)
assert.deepEqual(compiler.compile({[entry]: '; no exports\n'}, entry), empty)
const emptyModule = new WebAssembly.Module(empty.bytes)
assert.deepEqual(WebAssembly.Module.imports(emptyModule), [])
assert.deepEqual(WebAssembly.Module.exports(emptyModule), [])
assert.throws(() => createCompiler(emptyModule), /Rebuild compiler\/adapter\.dx/)
new WebAssembly.Instance(emptyModule)

const files = {
  [entry]: '(import helper) (export/fn answer [] i32/T (helper/value)) (export/fn twice [] i32/T (* 2 (answer)))',
  'helper.dx': '(export/fn value [] i32/T 21)',
}
const original = compiler.snapshot(files)
const checked = original.check(entry)
assert.deepEqual(checked, {ok: true})
assert.ok(Object.isFrozen(checked))
assert.equal(original.check(entry), checked)
const firstMiss = original.typeAt(entry, 99, 1)
assert.deepEqual(firstMiss, {ok: true, type: null})
for (let i = 1; i <= 62; i++) original.typeAt(entry, 100 + i, 1)
assert.equal(original.check(entry), checked)
original.definitionAt(entry, 99, 1)
assert.notEqual(original.typeAt(entry, 99, 1), firstMiss)
assert.equal(original.check(entry), checked)
assert.deepEqual(original.typeAt(entry, 0, 5), {ok: false, diagnostic: 'expected a positive line and column'})
assert.deepEqual(original.typeAt('helper.dx', 1, 12), {ok: true, type: '(-> i32/T)'})
assert.deepEqual(original.definitionAt('helper.dx', 1, 12), {ok: true, definition: 'helper.dx:1:12'})
assert.deepEqual(original.definitionAt(entry, 1, 28), {ok: true, definition: 'app.dx:1:28'})
const report = original.effects(entry, 'answer')
assert.deepEqual(report, {ok: true, effects: '(effects)'})
assert.ok(Object.isFrozen(report))
assert.equal(original.effects(entry, ['answer']), report)
assert.deepEqual(compiler.effects(files, entry, 'answer'), report)
const declaration = '(form export/fn answer)'
assert.deepEqual(compiler.selectEffects(files, entry, declaration), {
  ok: true, effects: '(reports\n  (report "answer" (effects)))',
})
assert.deepEqual(original.selectEffects(entry, '(form export/fn absent)'), {ok: true, effects: '(reports)'})
assert.deepEqual(original.effects(entry, declaration), {ok: false, diagnostic: 'unknown function ' + declaration})
assert.throws(() => original.selectEffects(entry, [declaration]), TypeError)
for (const names of [[], new Array(1), ['answer', null], 1]) assert.throws(() => original.effects(entry, names), TypeError)

const line = '(export/fn run [] i32/T (do "🙂" (helper/value)))'
const column = [...line.slice(0, line.indexOf('helper/value'))].length + 1
const edited = {...files, [entry]: '(import helper)\r\n' + line}
assert.deepEqual(compiler.typeAt(edited, entry, 2, column), {ok: true, type: '(-> i32/T)'})
assert.deepEqual(compiler.definitionAt(edited, entry, 2, column), {ok: true, definition: 'helper.dx:1:12'})
const offset = edited[entry].indexOf('helper/value')
assert.deepEqual(compiler.typeAtOffset(edited, entry, offset), compiler.typeAt(edited, entry, 2, column))
assert.deepEqual(compiler.definitionAtOffset(edited, entry, offset), compiler.definitionAt(edited, entry, 2, column))
const hits = [offset + 1, 0, offset]
assert.deepEqual(compiler.typesAtOffsets(edited, entry, hits), {ok: true, types: ['(-> i32/T)', null, '(-> i32/T)']})
assert.deepEqual(compiler.definitionsAtOffsets(edited, entry, hits),
  {ok: true, definitions: ['helper.dx:1:12', null, 'helper.dx:1:12']})
const selector = '(atom helper/value)'
const selected = compiler.snapshot(edited)
const match = {start: offset, end: offset + 'helper/value'.length}
const types = selected.selectTypes(entry, selector)
assert.deepEqual(types, {ok: true, matches: [{...match, type: '(-> i32/T)'}]})
assert.ok(Object.isFrozen(types.matches) && Object.isFrozen(types.matches[0]))
assert.equal(selected.selectTypes(entry, selector), types)
assert.deepEqual(compiler.selectDefinitions(edited, entry, selector),
  {ok: true, matches: [{...match, definition: 'helper.dx:1:12'}]})
const detail = {type: '(-> i32/T)', definition: 'helper.dx:1:12'}
const details = selected.detailsAtOffsets(entry, hits)
assert.deepEqual(details, {ok: true, matches: [detail, {type: null, definition: null}, detail]})
assert.equal(selected.detailsAtOffsets(entry, [...hits]), details)
assert.deepEqual(compiler.detailsAtOffsets(edited, entry, hits), details)
const atom = selected.selectDetails(entry, selector)
assert.deepEqual(atom, {ok: true, matches: [{...match, ...detail}]})
assert.equal(selected.selectDetails(entry, selector), atom)
assert.deepEqual(compiler.selectDetails(edited, entry, selector), atom)
for (const result of [atom, details]) {
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.matches) && result.matches.every(Object.isFrozen))
}
assert.throws(() => selected.selectDetails(entry, hits), TypeError)
assert.throws(() => selected.detailsAtOffsets(entry, []), TypeError)
assert.throws(() => selected.detailsAtOffsets(entry, selector), TypeError)
const references = selected.selectReferences(entry, selector)
assert.deepEqual(references, compiler.selectDefinitions(edited, entry, selector))
assert.equal(selected.selectReferences(entry, selector), references)
assert.ok(Object.isFrozen(references.matches) && Object.isFrozen(references.matches[0]))
assert.deepEqual(selected.referencesAtOffset(entry, offset + 1), references)
assert.deepEqual(compiler.referencesAt(edited, entry, 2, column), references)
assert.equal(compiler.selectReferences(edited, entry, '(atom absent)').ok, false)
assert.deepEqual(compiler.selectTypes(edited, entry, '(atom i32/T)').matches.map(hit => hit.type), [null])
assert.throws(() => selected.selectTypes(entry, undefined), TypeError)
const cached = original.typesAtOffsets(entry, [4, 0])
assert.ok(Object.isFrozen(cached.types))
assert.equal(original.typesAtOffsets(entry, [4, 0]), cached)
assert.throws(() => original.typesAtOffsets(entry, []), TypeError)
// Cover complete tokens and the gaps between them in reverse source order.
for (const source of [
  '(export/memory heap 1) (export/global value i32/T 7) (export/fn size [] i32/T (+ (memory/size heap) (global/get value)))',
  '(export/struct Point [(x i32/T) (y i32/T)]) (export/fn shift [(p Point)] Point (let x 1 (with p {:x})))',
  '(export/import/fn log "env" "log" [i32/T] unit/T) (export/fn use [(n i32/T)] unit/T (let f log (f n)))',
]) {
  const snapshot = compiler.snapshot({[entry]: source})
  const positions = Array.from({length: source.length + 1}, (_, i) => source.length - i)
  const paired = snapshot.detailsAtOffsets(entry, positions)
  assert.equal(paired.ok, true, paired.diagnostic)
  for (const mode of ['type', 'definition']) {
    const batch = snapshot[mode + 'sAtOffsets'](entry, positions)
    assert.equal(batch.ok, true, batch.diagnostic)
    for (const [i, at] of positions.entries()) {
      const single = snapshot[mode + 'AtOffset'](entry, at)
      assert.equal(single.ok, true, single.diagnostic)
      assert.equal(batch[mode + 's'][i], single[mode], mode + ' at ' + at + ' in ' + source)
      assert.equal(paired.matches[i][mode], single[mode], mode + ' at ' + at + ' in ' + source)
    }
  }
}
assert.deepEqual(original.typeAtOffset(entry, 0), {ok: true, type: null})
assert.deepEqual(original.definitionAtOffset(entry, files[entry].length), {ok: true, definition: null})
for (const invalid of [-1, files[entry].length + 1, 4.5, 2 ** 32 + 4, NaN, '4', undefined]) {
  const expected = {ok: false, diagnostic: 'UTF-16 offset outside source'}
  assert.deepEqual(original.typeAtOffset(entry, invalid), expected)
  assert.deepEqual(original.definitionAtOffset(entry, invalid), expected)
  assert.deepEqual(original.typesAtOffsets(entry, [0, invalid]), expected)
  assert.deepEqual(original.detailsAtOffsets(entry, [0, invalid]), expected)
}
assert.deepEqual(original.typeAt(entry, 99, 1), {ok: true, type: null})
assert.deepEqual(original.definitionAt(entry, 1, 1), {ok: true, definition: null})
for (const invalid of [-1, 0, 1.5, 2 ** 32 + 1, NaN, '1']) {
  const expected = {ok: false, diagnostic: 'expected a positive line and column'}
  assert.deepEqual(original.typeAt(entry, invalid, 1), expected)
  assert.deepEqual(original.definitionAt(entry, 1, invalid), expected)
}
for (const [source, diagnostic] of [
  ['(fn unused [] i32/T false)', 'app.dx:1:21: function result expects i32/T, got bool/T'],
  ['(export "ghost" missing)', 'app.dx:1:17: unknown function missing'],
  ['(test "bad" 42)', 'app.dx:1:13: test expects bool/T, got i32/T'],
  ['(import helper)', 'app.dx:1:1: helper.dx: not found'],
]) {
  assert.deepEqual(compiler.check({[entry]: source}, entry), {ok: false, diagnostic})
  assert.deepEqual(original.check(entry), {ok: true})
}

function instantiate(result) {
  assert.ifError(result.error)
  assert.ok(result.bytes instanceof Uint8Array)
  return new WebAssembly.Instance(new WebAssembly.Module(result.bytes)).exports
}
const pair = instantiate(original.compile(entry, ['twice', 'answer']))
assert.deepEqual(Object.keys(pair), ['twice', 'answer'])
assert.equal(pair.twice(), 42)
assert.equal(pair.answer(), 21)

const compile = () => compiler.compile(files, entry, 'answer')
files['helper.dx'] = '(export/fn value [] i32/T false)'
assert.match(compile().error, /helper\.dx:.*expects i32\/T, got bool\/T/)
delete files['helper.dx']
assert.match(compile().error, /helper\.dx: not found/)
files['helper.dx'] = '(export/fn value [] i32/T 43)'
assert.equal(instantiate(compile()).answer(), 43)
assert.equal(instantiate(original.compile(entry, 'answer')).answer(), 21)
assert.match(original.compile(entry, []).error, /expected at least one name/)
assert.match(original.compile(entry, ['answer', 'answer']).error, /duplicate export answer/)

// With no name selection, the module's own exports determine its host interface.
const plain = {
  [entry]: `(module/exports explicit)
(import helper)
(export/import/fn input "env" "input" [] i32/T)
(fn add [] i32/T (+ (helper/value) (input)))
(export/fn unused [] i32/T 0)
(export "renamed" add)
(export "read" helper/value)`,
  'helper.dx': '(export/fn value [] i32/T 21)',
}
const expected = compiler.compile(plain, entry)
assert.ifError(expected.error)
const plainModule = new WebAssembly.Module(expected.bytes)
assert.deepEqual(WebAssembly.Module.exports(plainModule).map(e => e.name), ['renamed', 'read'])
const app = new WebAssembly.Instance(plainModule, {env: {input: () => 22}})
assert.equal(app.exports.renamed(), 43)
assert.equal(app.exports.read(), 21)
assert.match(compiler.compile({...plain, [entry]: plain[entry] + '\n(export "read" unused)'}, entry).error,
  /duplicate export read/)
assert.deepEqual(compiler.snapshot(plain).compile(entry).bytes, expected.bytes)
assert.equal(instantiate(compiler.compile(files, entry)).twice(), 86)

const library = {'std/sample.dx': '(export/fn value [] i32/T 7)'}
const withLibrary = createCompiler(module, library)
const caller = {[entry]: '(import std/sample) (export/fn run [] i32/T (sample/value))'}
const call = caller[entry].indexOf('sample/value') + 1
assert.deepEqual(withLibrary.definitionAt(caller, entry, 1, call), {ok: true, definition: 'std/sample.dx:1:12'})
const project = withLibrary.snapshot(caller)
const unavailable = project.check(entry, false)
assert.equal(unavailable.ok, false)
assert.deepEqual(project.check(entry), {ok: true})
assert.equal(project.check(entry, false), unavailable)
assert.deepEqual(project.typeAt(entry, 1, call, false), unavailable)
assert.deepEqual(project.typeAt(entry, 1, call), {ok: true, type: '(-> i32/T)'})
assert.notEqual(project.check('missing.dx', false), unavailable)
const unsaved = {[entry]: '(import std/sample)\r\n(fn f [(x i32/T)] i32/T (do "🙂" (+ x (sample/value))))'}
const revision = withLibrary.snapshot(unsaved)
const use = unsaved[entry].indexOf('x (sample')
const chosen = '(inside (form +) (atom x))'
const replacement = {ok: true, source: unsaved[entry].replaceAll('x', 'amount')}
const preview = revision.renameAtOffset(entry, use, 'amount')
assert.deepEqual(preview, replacement)
assert.ok(Object.isFrozen(preview))
assert.equal(revision.renameAtOffset(entry, use, 'amount'), preview)
assert.deepEqual(revision.renameAt(entry, 2, 9, 'amount'), replacement)
assert.deepEqual(revision.renameSelected(entry, chosen, 'amount'), replacement)
assert.deepEqual(withLibrary.renameAt(unsaved, entry, 2, 9, 'amount'), replacement)
assert.deepEqual(withLibrary.renameAtOffset(unsaved, entry, use, 'amount'), replacement)
assert.deepEqual(withLibrary.renameSelected(unsaved, entry, chosen, 'amount'), replacement)
assert.equal(revision.renameSelected(entry, chosen, 'amount', false).ok, false)
assert.equal(revision.renameSelected(entry, chosen, 'count').source, unsaved[entry].replaceAll('x', 'count'))
assert.equal(revision.renameSelected(entry, '(atom x)', 'amount').ok, false)
assert.equal(revision.renameAtOffset(entry, use + 2 ** 32, 'n').ok, false)
assert.equal(revision.renameAt(entry, 2, 9.5, 'n').ok, false)
assert.throws(() => revision.renameSelected(entry, null, 'n'), TypeError)
assert.throws(() => revision.renameAtOffset(entry, use, undefined), TypeError)
unsaved[entry] = '('
assert.equal(withLibrary.renameAtOffset(unsaved, entry, use, 'n').ok, false)
assert.deepEqual(revision.renameAtOffset(entry, use, 'amount'), replacement)
assert.deepEqual(revision.definitionAtOffset(entry, use), {ok: true, definition: 'app.dx:2:9'})
assert.deepEqual(revision.check(entry), {ok: true})
for (const invalid of ['(export "missing" ghost)', '(test "invalid" 1)']) {
  const broken = compiler.snapshot({[entry]: '(fn f [(x i32/T)] i32/T x) ' + invalid})
  const failure = broken.check(entry)
  assert.equal(failure.ok, false)
  assert.deepEqual(broken.renameAt(entry, 1, 9, 'amount'), failure)
}
const testSource = '(test "local" (let x true x))'
assert.deepEqual(compiler.renameAtOffset({[entry]: testSource}, entry, testSource.indexOf('x'), 'flag'),
  {ok: true, source: testSource.replaceAll('x', 'flag')})
const badExport = compiler.snapshot({[entry]: '(export/fn answer [] i32/T 42) (export "answer" answer)'})
assert.deepEqual(badExport.typeAt(entry, 1, 12), {ok: true, type: '(-> i32/T)'})
assert.deepEqual(badExport.definitionAt(entry, 1, 12), {ok: true, definition: 'app.dx:1:12'})
assert.deepEqual(badExport.check(entry), {ok: false, diagnostic: 'app.dx:1:40: duplicate export answer'})
assert.equal(instantiate(withLibrary.compile(caller, entry, 'run')).run(), 7)

// Each trusted adapter starts from the sealed library, even if the host changes its source object.
library['std/sample.dx'] = '(export/fn value [] i32/T 9)'
const other = createCompiler(module, library)
const fresh = withLibrary.withAdapter(module)
assert.equal(instantiate(other.withAdapter(module).compile(caller, entry)).run(), 9)
assert.equal(instantiate(fresh.compile(caller, entry)).run(), 7)
assert.deepEqual(fresh.check(caller, entry, false), unavailable)
assert.deepEqual(compiler.withAdapter(module).check(caller, entry), unavailable)
assert.throws(() => fresh.withAdapter(emptyModule), /Rebuild compiler\/adapter\.dx/)
assert.match(compiler.compile(caller, entry, 'run').error, /std\/sample/)
assert.equal(compiler.unpack(compiler.pack('a🙂λ')), 'a🙂λ')

// Inputs validate complete strings even when a surrogate pair straddles a transfer boundary.
// Foreign text can contain an unpaired code unit that unpack must preserve verbatim.
const raw = instantiate(compiler.compile({[entry]: `(export/fn raw [(n i32/T)] text/T
  (let units (u16-array/repeat 65 n)
    (do (u16-array/set units (- n 1) 55296)
      (ref/cast text/T units))))`}, entry)).raw
const words = memory.buffer.byteLength / 4
for (const end of [8192, words, 2 * words, 4 * words]) {
  assert.equal(compiler.unpack(raw(end)), 'A'.repeat(end - 1) + '\uD800')
  const prefix = '\uFEFF'.padEnd(end - 1, 'λ')
  for (const invalid of ['\uD800', '\uDC00', '\uD800A', '\uD800\uD800']) {
    assert.throws(() => compiler.pack(prefix + invalid), WebAssembly.RuntimeError)
  }
  const text = prefix + '🙂\0\uFEFF'
  assert.equal(compiler.unpack(compiler.pack(text)), text)
}

// A host cannot overwrite a packed source through its former input handle or the text reference.
{
  const source = '(export/fn value [] i32/T 42)'
  const input = adapter.units(source.length)
  const page = new DataView(memory.buffer)
  for (let i = 0; i < source.length; i++) page.setUint16(i * 2, source.charCodeAt(i), true)
  adapter['copy-units'](input, 0, source.length)
  const packed = adapter.pack(input)
  const path = compiler.pack(entry)
  const files = adapter.files()
  adapter.put(files, path, packed)
  page.setUint16(0, 0, true)
  assert.throws(() => adapter['copy-units'](input, 0, 1), WebAssembly.RuntimeError)
  assert.throws(() => adapter['copy-units'](packed, 0, 1), TypeError)
  assert.equal(compiler.unpack(packed), source)
  // Failed validation seals the input as well.
  const invalid = adapter.units(1)
  page.setUint16(0, 0xdfff, true)
  adapter['copy-units'](invalid, 0, 1)
  assert.throws(() => adapter.pack(invalid), WebAssembly.RuntimeError)
  assert.throws(() => adapter['copy-units'](invalid, 0, 1), WebAssembly.RuntimeError)
  const checked = adapter.check(adapter.open(path, adapter.loader(files, adapter.files()), 0))
  assert.equal(compiler.unpack(adapter.diagnostic(checked)), '')
}

// Retain offsets wider than 16 bits and a signed invalid coordinate on the next page.
const wide = ';'.padEnd(65536) + '\n(export/fn run [] i32/T 1)'
const batch = compiler.snapshot({[entry]: wide})
const atRun = wide.indexOf('run')
const positions = Array.from({length: words + 1}, (_, i) => i % 2 ? 0 : atRun)
assert.deepEqual(batch.typesAtOffsets(entry, positions),
  {ok: true, types: positions.map(at => at ? '(-> i32/T)' : null)})
positions[words] = -1
assert.deepEqual(batch.typesAtOffsets(entry, positions), {ok: false, diagnostic: 'UTF-16 offset outside source'})

const missing = 'x'.repeat(2 * words + 1)
assert.deepEqual(compiler.check({[entry]: `(fn run [] i32/T ${missing})`}, entry),
  {ok: false, diagnostic: `app.dx:1:18: unbound name '${missing}'`})

// Compare declared and selected exports across several full pages and a partial final page.
const payload = 'λ🙂'.repeat(2 * words)
const large = compiler.snapshot({[entry]: `(export/fn content [] text/T "${payload}") (export/fn count [] i32/T 42)`})
const emitted = large.compile(entry)
assert.ifError(emitted.error)
assert.equal(emitted.bytes.constructor, Uint8Array)
assert.ok(emitted.bytes.length > 2 * memory.buffer.byteLength)
assert.deepEqual(large.compile(entry, ['content', 'count']), emitted)
assert.equal(compiler.unpack(instantiate(emitted).content()), payload)

// A command starts from main and explicit exports, while a plain module retains all public functions.
const script = {
  [entry]: `(export/import/fn unused "host" "side-effect" [] unit/T)
(export/fn unreachable [] unit/T (unused))
(export/fn answer [] i32/T 42)
(export "value" answer)
(fn main [] unit/T ())`,
}
const saved = compiler.snapshot(script)
const portable = saved.buildCommand(entry)
assert.ifError(portable.error)
const command = new WebAssembly.Module(portable.bytes)
assert.deepEqual(WebAssembly.Module.imports(command), [])
const api = new WebAssembly.Instance(command).exports
assert.deepEqual(Object.keys(api).sort(), ['_start', 'value'])
assert.equal(api._start(), undefined)
assert.equal(api.value(), 42)
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(saved.compile(entry).bytes)),
  [{module: 'host', name: 'side-effect', kind: 'function'}])
for (const [source, diagnostic] of [
  ['(export/fn other [] unit/T ())', /unknown function main/],
  ['(namespace inner (fn main [] unit/T ()))', /unknown function main/],
  ['(export/fn main [] i32/T 0)', /a command requires/],
  ['(export/fn main [(x i32/T)] unit/T ())', /a command requires/],
  ['(fn main [] unit/T ()) (export "_start" main)', /duplicate export _start/],
]) {
  script[entry] = source
  assert.match(compiler.buildCommand(script, entry).error, diagnostic)
}
assert.deepEqual(saved.buildCommand(entry), portable)
script[entry] = '(fn main [] unit/T ())'
assert.equal(instantiate(compiler.buildCommand(script, entry))._start(), undefined)
assert.deepEqual(Object.keys(instantiate(compiler.compile(script, entry))), [])
script[entry] = '(export/fn main [] unit/T ())'
assert.equal(instantiate(compiler.buildCommand(script, entry))._start(), undefined)
assert.deepEqual(Object.keys(instantiate(compiler.compile(script, entry))), ['main'])

if (process.argv[3]) {
  const standard = moduleSnapshot('std')
  const hello = 'support/app/hello.dx'
  const result = createCompiler(module, standard).buildCommand({[hello]: readFileSync(hello, 'utf8')}, hello)
  assert.ifError(result.error)
  writeFileSync(process.argv[3], result.bytes, {flag: 'wx'})
}
console.log('In-memory dX compiler passed snapshot, recovery, library and command checks')
