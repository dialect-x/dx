import assert from 'node:assert/strict'
import {spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {protocolLines} from '../tools/standalone-session.mjs'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import {createCompiler} from '../tools/in-memory.mjs'
import {compileStandalone} from '../tools/standalone.mjs'
import {checkCallbackEdits} from './session-edits.mjs'

const [, , adapter, command] = process.argv
if (!adapter || !command) throw new Error('Usage: node tests/editor.mjs ADAPTER.wasm COMMAND.wasm')
const compiler = createCompiler(new WebAssembly.Module(readFileSync(adapter)))
const root = realpathSync(mkdtempSync(join(tmpdir(), 'dx editor ')))
const entry = 'app.dx'
const file = join(root, entry)
const dep = join(root, 'dep.dx')
const dx = fileURLToPath(new URL('../dx', import.meta.url))
const child = spawn(dx, ['check', '--compiler', resolve(command), '--stdio', entry],
  {cwd: root, stdio: ['pipe', 'pipe', 'inherit']})
const closed = once(child, 'close')
const lines = protocolLines(child.stdout)
let compared = 0
let previous, project
async function request(line = 'check') {
  const files = {[entry]: readFileSync(file, 'utf8')}
  if (existsSync(dep)) files['dep.dx'] = readFileSync(dep, 'utf8')
  const [mode, row, col] = line.split(' ')
  if (!isDeepStrictEqual(previous, files)) {
    project = compiler.snapshot(files)
    previous = files
  }
  const query = snapshot => {
    if (mode === 'check') return snapshot.check(entry)
    if (mode === 'effects') return row === '--select'
      ? snapshot.selectEffects(entry, line.slice('effects --select '.length))
      : snapshot.effects(entry, line.split(' ').slice(1))
    if (row === '--with-definition') {
      if (col === '--select') return snapshot.selectDetails(entry, line.slice('type --with-definition --select '.length))
      assert.equal(col, '--offsets')
      return snapshot.detailsAtOffsets(entry, line.split(' ').slice(3).map(Number))
    }
    if (row === '--select') {
      const method = {type: 'selectTypes', definition: 'selectDefinitions', references: 'selectReferences'}[mode]
      return snapshot[method](entry, line.slice((mode + ' --select ').length))
    }
    if (row === '--offsets') return snapshot[mode + 'sAtOffsets'](entry, line.split(' ').slice(2).map(Number))
    if (row === '--offset') return snapshot[mode + 'AtOffset'](entry, Number(col))
    return snapshot[mode + 'At'](entry, Number(row), Number(col))
  }
  const result = query(project)
  child.stdin.write(line + '\n')
  const {value, done} = await lines.next()
  assert.equal(done, false, 'CLI checker stopped before replying')
  const expected = JSON.parse(value)
  for (const hit of expected.matches ?? []) {
    if (hit.definition?.startsWith(root + '/')) hit.definition = hit.definition.slice(root.length + 1)
  }
  if (expected.definitions) {
    expected.definitions = expected.definitions.map(path => path?.startsWith(root + '/') ? path.slice(root.length + 1) : path)
  }
  for (const key of ['diagnostic', 'definition']) {
    if (expected[key]?.startsWith(root + '/')) expected[key] = expected[key].slice(root.length + 1)
  }
  assert.deepEqual(result, expected, line + ' for ' + files[entry])
  assert.deepEqual(result, query(compiler.snapshot(files)), line + ' on a new snapshot')
  if (row === '--offsets' && result.ok) {
    const independent = line.split(' ').slice(2).map(at => project[mode + 'AtOffset'](entry, Number(at))[mode])
    assert.deepEqual(result[mode + 's'], independent)
  }
  compared++
  return result
}

function compareRename(files, anchor, name, expected) {
  const snapshot = compiler.snapshot(files)
  const args = anchor.map(String)
  const result = anchor[0] === '--select' ? snapshot.renameSelected(entry, anchor[1], name)
    : anchor[0] === '--offset' ? snapshot.renameAtOffset(entry, anchor[1], name)
      : snapshot.renameAt(entry, ...anchor, name)
  assert.equal(result.ok, expected, JSON.stringify(result))
  // Write the same revision only after the in-memory request has finished.
  writeFileSync(file, files[entry])
  if ('dep.dx' in files) writeFileSync(dep, files['dep.dx'])
  else rmSync(dep, {force: true})
  const cli = spawnSync(dx, ['rename', '--compiler', resolve(command), entry, ...args, name], {cwd: root, encoding: 'utf8'})
  assert.equal(cli.status, expected ? 0 : 1, cli.stderr)
  assert.equal(cli.stdout, expected ? result.source : '')
  assert.equal(cli.stderr.trimEnd().replaceAll(root + '/', ''), expected ? '' : result.diagnostic)
  assert.equal(readFileSync(file, 'utf8'), files[entry])
  compared++
}

async function checkSimdSignatures() {
  const code = `(fn read [(v v128/T) (n i32/T)] i32/T
  (|> v (i32x4/replace-lane 1 n) (i32x4/extract-lane 1)))
(fn make [(n i32/T)] v128/T
  (i32x4/< (i32x4/splat n) (i32x4/splat 3)))
(fn mix [(a v128/T) (b v128/T)] v128/T
  (i8x16/shuffle a b [0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 31]))`
  writeFileSync(file, code)
  const probes = [
    ['i32x4/splat', '(-> i32/T v128/T)'],
    ['i32x4/<', '(-> v128/T v128/T v128/T)'],
    ['i32x4/replace-lane', '(-> v128/T i32/T v128/T)'],
    ['i32x4/extract-lane', '(-> v128/T i32/T)'],
    ['i8x16/shuffle', '(-> v128/T v128/T v128/T)'],
    ['1 n)', null], ['31]', null], ['n) (i32x4/extract', 'i32/T', 'app.dx:1:23'],
  ]
  const offsets = probes.map(([token]) => {
    const at = code.indexOf(token)
    assert.notEqual(at, -1)
    return at
  })
  assert.deepEqual(await request('type --with-definition --offsets ' + offsets.join(' ')), {
    ok: true, matches: probes.map(([, type, definition = null]) => ({type, definition})),
  })
}

async function checkArraySignatures() {
  for (const item of ['bool/T', 'text/T', 'bool/T']) {
    const code = `(fn read [(xs (array/T ${item}))] ${item} (array/get xs 0))
(fn size [(xs (array/T (array/T ${item})))] i32/T (|> xs (array/get 0) array/length))`
    writeFileSync(file, code)
    const first = code.indexOf('array/get')
    const second = code.lastIndexOf('array/get')
    const length = code.indexOf('array/length')
    const get = {type: `(-> (array/T ${item}) i32/T ${item})`, definition: null}
    const nested = {type: `(-> (array/T (array/T ${item})) i32/T (array/T ${item}))`, definition: null}
    const size = {type: `(-> (array/T ${item}) i32/T)`, definition: null}
    const pipe = code.indexOf('|>')
    assert.deepEqual(await request('type --with-definition --select (atom |>)'), {
      ok: true, matches: [{start: pipe, end: pipe + 2, type: 'i32/T', definition: null}],
    })
    assert.deepEqual(await request('type --with-definition --offsets ' + [length, second + 6, first, length].join(' ')),
      {ok: true, matches: [size, nested, get, size]})
    assert.deepEqual(await request('type --with-definition --select (atom array/get)'), {
      ok: true, matches: [{start: first, end: first + 9, ...get}, {start: second, end: second + 9, ...nested}],
    })
  }
}

async function checkShadowedCallback() {
  for (const [param, problem] of [
    ['x'],
    ['(x i32/T)', "14: argument 1 of 'run' expects (-> bool/T bool/T), got (-> i32/T i32/T)"],
    ['(x bool/T)', "24: argument 1 of 'flag' expects (-> i32/T i32/T), got (-> bool/T bool/T)"],
    ['x'],
  ]) {
    const code = `(fn flag [(f (-> bool/T bool/T))] bool/T (f true))
(fn number [(f (-> i32/T i32/T))] i32/T (f 42))
(export/fn answer [] i32/T
  (let/* [
    (id (lambda [${param}] x))
    (run flag)
    (flag number)]
    (if (run id) (flag id) 0)))`
    writeFileSync(file, code)
    if (problem) {
      for (const query of ['check', 'type 5 6', 'definition 8 14']) {
        assert.deepEqual(await request(query), {ok: false, diagnostic: 'app.dx:8:' + problem})
      }
      continue
    }
    const baseline = compiler.snapshot({[entry]: code}).compile(entry, 'answer')
    assert.ifError(baseline.error)
    await compare(true)
    assert.deepEqual(await request('definition 6 10'), {ok: true, definition: 'app.dx:1:5'})
    assert.deepEqual(await request('definition 8 19'), {ok: true, definition: 'app.dx:7:6'})
    assert.deepEqual(await request('type 8 14'), {ok: true, type: '(-> bool/T bool/T)'})
    assert.deepEqual(await request('type 8 24'), {ok: true, type: '(-> i32/T i32/T)'})
    assert.deepEqual(await request('type 5 6'), {ok: true, type: '(-> T0 T0)'})
    const result = project.compile(entry, 'answer')
    assert.ifError(result.error)
    assert.deepEqual(result.bytes, baseline.bytes)
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(result.bytes)).exports.answer(), 42)
  }
}

async function checkProjectionEdits() {
  const program = body => `(fn run [] i32/T
  (let f (lambda [x] x)
    ${body}))`
  const missing = "app.dx:2:19: cannot infer the type of lambda parameter 'x'. Add an annotation such as '(x i32/T)'"
  for (const call of ['f', 'apply f']) {
    for (const [local, argument, problem] of [
      ['f', 'false'], ['f', '42', true], ['g', '42'], ['f', 'false'],
    ]) {
      const body = `(do (f 1) (let ${local} (lambda [(y bool/T)] 2) (${call} ${argument})))`
      writeFileSync(file, program(body))
      const use = 5 + body.lastIndexOf('f ')
      if (problem) {
        const name = call.split(' ')[0]
        const diagnostic = `app.dx:3:${use + 2}: argument 1 of '${name}' expects bool/T, got i32/T`
        for (const query of ['check', 'type 2 8', 'definition 3 ' + use]) {
          assert.deepEqual(await request(query), {ok: false, diagnostic})
        }
        continue
      }
      const shadow = local === 'f'
      await compare(true)
      assert.deepEqual(await request('type 2 8'), {ok: true, type: shadow ? '(-> i32/T i32/T)' : '(-> T0 T0)'})
      assert.deepEqual(await request('definition 3 10'), {ok: true, definition: 'app.dx:2:8'})
      assert.deepEqual(await request('definition 3 ' + use), {ok: true, definition: shadow ? 'app.dx:3:20' : 'app.dx:2:8'})
      assert.deepEqual(await request('type 3 ' + use), {ok: true, type: shadow ? '(-> bool/T i32/T)' : '(-> i32/T i32/T)'})
    }
    for (const value of ['(trap)', '(do (return 7) 41)', '(if true (trap) (return 7))', 'f']) {
      writeFileSync(file, program(`(do (${call} ${value}) 0)`))
      assert.deepEqual(await request(), {ok: false, diagnostic: missing})
    }
  }
  const code = program('(let g f (do (g 42) (f false) 0))')
  writeFileSync(file, code)
  await compare(true)
  assert.deepEqual(await request('type 3 12'), {ok: true, type: '(-> T0 T0)'})
  for (const [token, site] of [['f', '2 8'], ['x', '2 19'], ['g', '3 10']]) {
    const definition = 'app.dx:' + site.replace(' ', ':')
    const matches = [...code.matchAll(new RegExp('\\b' + token + '\\b', 'g'))]
      .map(({index}) => ({start: index, end: index + 1, definition}))
    assert.deepEqual(await request('references ' + site), {ok: true, matches})
  }
  compareRename({[entry]: code}, [2, 8], 'keep', true)
  compareRename({[entry]: code}, [3, 10], 'f', false)
}

async function checkSetterEdits() {
  for (const [kind, field, call, problem] of [
    ['struct', 'mut ', '(save n 42)'],
    ['struct', 'mut ', '(apply save n false)', "6:36: field 'value' expects i32/T, got bool/T"],
    ['struct', 'mut ', '(save bad 42)', "6:28: argument 1 of 'save' expects (dep/T i32/T bool/T), got (dep/T i32/T i32/T)"],
    ['struct', 'mut ', '(save n 42)'],
    ['struct', '', '(save n 42)', "4:58: field 'value' of record '(dep/T bool/T bool/T)' is immutable"],
    ['struct/opaque', 'mut ', '(save n 42)', "4:58: opaque record '(dep/T bool/T bool/T)'"],
    ['struct', 'mut ', '(save n 42)'],
  ]) {
    const library = `(export/${kind} (T A B) [(${field}value A) (tag B)])
(export/type (Box X Y) (T X Y))`
    const code = `(import dep)
(export/fn run [(n (dep/T i32/T bool/T)) (b (dep/T bool/T bool/T)) (bad (dep/T i32/T i32/T))] unit/T
  (let/* [
    (put (lambda [(item (dep/Box _ bool/T)) x] (set item value x)))
    (save put)]
    (do (put b true) ${call})))`
    writeFileSync(file, code)
    writeFileSync(dep, library)
    if (problem) {
      for (const query of ['check', 'type 4 6', 'definition 4 58']) {
        assert.deepEqual(await request(query), {ok: false, diagnostic: 'app.dx:' + problem})
      }
      continue
    }
    const baseline = compiler.snapshot({[entry]: code, 'dep.dx': library}).compile(entry, 'run')
    assert.ifError(baseline.error)
    await compare(true)
    assert.deepEqual(await request('type 4 6'), {ok: true, type: '(-> (dep/T T0 bool/T) T0 unit/T)'})
    assert.deepEqual(await request('type 6 23'), {ok: true, type: '(-> (dep/T i32/T bool/T) i32/T unit/T)'})
    assert.deepEqual(await request('definition 4 58'), {ok: true, definition: 'dep.dx:1:30'})
    const result = project.compile(entry, 'run')
    assert.ifError(result.error)
    assert.deepEqual(result.bytes, baseline.bytes)
  }
}

// A copy may widen elements without making mutable arrays covariant.
// Exercise unused generic bodies because no emitted call can catch an unchecked specialization.
async function checkArrayCopies() {
  for (const [dst, src, valid] of [
    ['i32/T', 'bool/T', false],
    ['eq/T', '(Nullable i31/T)', false],
    ['i31/T', 'eq/T', false],
    ['(array/T eq/T)', '(array/T i31/T)', false],
    ['T', 'bool/T', false],
    ['eq/T', 'i31/T', true],
    ['T', 'T', true],
  ]) {
    for (const call of ['(copy dst src)', '(apply copy dst src)', '(invoke copy dst src)', '(reverse src dst)']) {
      const reverse = call.startsWith('(reverse') ? '\n    (reverse (lambda [x y] (copy y x)))' : ''
      const source = `(fn (invoke A B) [(f (-> (array/T A) (array/T B) unit/T))
  (a (array/T A)) (b (array/T B))] unit/T (f a b))
(fn (run T) [(xs (array/T T)) (dst (array/T ${dst})) (src (array/T ${src}))] unit/T
  (let/* [
    (copy (lambda [(d (array/T _)) s] (array/copy d 0 s 0 0)))${reverse}]
    (do (copy xs xs) ${call})))`
      writeFileSync(file, source)
      const result = await request()
      if (valid) assert.deepEqual(result, {ok: true}, source)
      else {
        // A higher-order use supplies only a signature to the callback.
        const lines = source.split('\n')
        const indirect = call.startsWith('(invoke')
        const row = indirect ? 5 : lines.length
        const column = lines[row - 1].indexOf(indirect ? 's 0 0' : 'src') + 1
        assert.deepEqual(result, {ok: false, diagnostic:
          `app.dx:${row}:${column}: destination of 'array/copy' expects ${dst}, got ${src}`}, source)
      }
    }
  }
}

// Renaming the view parameter moves the pack definition without changing either specialization.
async function checkImportedViews() {
  const code = `(import dep :as v)
(fn (wrap E (T (v/Source (Item E)))) [(x T)] (v/T E) (v/of x))
(export/fn answer [] i32/T
  (let/* [
    (x (wrap (array/literal _ 42)))
    (y (v/of (array/literal _ true)))]
    (if (method v/Source read y) (method v/Source read x) 0)))`
  writeFileSync(file, code)
  for (const name of ['E', 'Element', 'E']) {
    const library = `(export/trait Source (type Item) (read [Self] Item))
(export/trait/view (T ${name}) :of (Source (Item ${name})) :pack of)
(export/fn (head A) [(xs (array/T A))] A (array/get xs 0))
(impl Source array/T :params [A] (type Item A) (read head))`
    writeFileSync(dep, library)
    const baseline = compiler.snapshot({[entry]: code, 'dep.dx': library}).compile(entry, 'answer')
    assert.ifError(baseline.error)
    await compare(true)
    const pack = 'dep.dx:2:' + (library.split('\n')[1].lastIndexOf('of') + 1)
    for (const [at, type, definition] of [
      ['2 55', '(-> T (v/T E))', pack],
      ['5 9', '(-> (array/T i32/T) (v/T i32/T))', 'app.dx:2:6'],
      ['6 9', '(-> (array/T bool/T) (v/T bool/T))', pack],
      ['7 26', '(-> (v/T bool/T) bool/T)', 'dep.dx:1:35'],
      ['7 51', '(-> (v/T i32/T) i32/T)', 'dep.dx:1:35'],
    ]) {
      assert.deepEqual(await request('type ' + at), {ok: true, type})
      assert.deepEqual(await request('definition ' + at), {ok: true, definition})
    }
    const result = project.compile(entry, 'answer')
    assert.ifError(result.error)
    assert.deepEqual(result.bytes, baseline.bytes)
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(result.bytes)).exports.answer(), 42)
  }
}

// Follow each written receiver parameter to its binder as the pattern changes.
async function checkReceiverPatterns() {
  const library = '(export/struct (T A B) [])'
  writeFileSync(dep, library)
  for (const [pattern, params, display = pattern] of [
    ['(p/T text/T V)', 'V'],
    ['(p/T V V)', 'V'],
    ['(array/T (p/T K V))', 'K V'],
    ['(array/T (array/T V))', 'V'],
    ['(Row V)', 'V', '(Nullable (array/T V))'],
  ]) {
    const concrete = shape => shape.replaceAll('K', 'i32/T').replaceAll('V', 'bool/T')
    const code = `(import dep :as p)
(export/type (Row A) (Nullable (array/T A)))
(trait Read (type Item) (read [Self] Item))
(fn (load ${params}) [(x ${pattern})] V (trap))
(impl Read ${pattern} :params [${params}] (type Item V) (read load))
(export/fn use [(x ${concrete(pattern)})] bool/T (method Read read x))`
    writeFileSync(file, code)
    const baseline = compiler.snapshot({[entry]: code, 'dep.dx': library}).compile(entry, 'use')
    assert.ifError(baseline.error)
    await compare(true)
    for (const [token, type] of [
      ['read [', '(-> Self (type/of Read Item Self))'],
      ['Item V', 'V'],
      ['read load', `(-> ${display} V)`],
      ['read x', `(-> ${concrete(display)} bool/T)`],
    ]) {
      assert.deepEqual(await request('type --offset ' + code.indexOf(token)), {ok: true, type})
    }
    const line = code.split('\n')[4]
    for (const match of pattern.matchAll(/[KV]/g)) {
      const column = line.indexOf(pattern) + match.index + 1
      const binder = line.indexOf('[' + params + ']') + params.indexOf(match[0]) + 2
      assert.deepEqual(await request('definition 5 ' + column), {ok: true, definition: 'app.dx:5:' + binder})
    }
    const result = project.compile(entry, 'use')
    assert.ifError(result.error)
    assert.deepEqual(result.bytes, baseline.bytes)
  }
}

// Preserve the written continuation alias in errors and recover when the result is supplied.
async function checkCallableResults() {
  for (const kind of ['->', 'FnRef', 'cont/T', 'k/T']) {
    const source = result => `(import std/cont :as k)
(fn use [(x (${kind}${result}))] unit/T ())`
    writeFileSync(file, source(''))
    const expected = kind === '->' ? 'a result type' : 'a result type or []'
    const diagnostic = `app.dx:2:14: expected ${expected} after ${kind}`
    for (const query of ['check', 'type 2 5']) assert.deepEqual(await request(query), {ok: false, diagnostic})
    writeFileSync(file, source(kind === '->' ? ' unit/T' : ' []'))
    await compare(true)
  }
}

// The dispatch rule can change without touching the calling file.
async function checkFactoryDispatch() {
  writeFileSync(file, `(import dep :as m)
(fn call [] m/Box
  (method/static m/Make make m/Box 42))`)
  for (const factory of [true, false, true]) {
    const method = factory ? '(make [i32/T] Self :static)' : '(make [Self] Self)'
    const body = factory ? '[(n i32/T)] Box (new Box n)' : '[(box Box)] Box box'
    writeFileSync(dep, `(export/trait Make ${method})
(export/struct Box [(value i32/T)])
(export/fn make ${body})
(impl Make Box (make make))`)
    if (factory) {
      await compare(true)
      assert.deepEqual(await request('type 3 25'), {ok: true, type: '(-> i32/T m/Box)'})
      assert.deepEqual(await request('definition 3 25'), {ok: true, definition: 'dep.dx:1:21'})
      assert.deepEqual(await request('definition 3 30'), {ok: true, definition: 'dep.dx:2:16'})
    } else {
      const diagnostic = "app.dx:3:25: use method to call 'make'"
      for (const query of ['check', 'type 3 25']) assert.deepEqual(await request(query), {ok: false, diagnostic})
    }
  }
}

// A renamed declaration binder must replace the previous name in a cached failure.
async function checkMethodBounds() {
  writeFileSync(file, `(import dep :as m)
(fn (target (B m/Mark)) [(n m/Box) (a B)] B a)
(impl m/Use m/Box (use target))`)
  for (const [name, bounded] of [['A', true], ['A', false], ['Value', false], ['Value', true]]) {
    const parameter = bounded ? `(${name} Mark)` : name
    writeFileSync(dep, `(export/trait Mark (mark [Self] bool/T))
(export/trait Use ((use ${parameter}) [Self ${name}] ${name}))
(export/struct Box [])`)
    if (bounded) await compare(true)
    else {
      const diagnostic = "app.dx:3:24: 'target' cannot implement 'use' of trait 'm/Use': " +
        `implementation requires '${name}' to implement 'm/Mark' but the method does not require that bound`
      for (const query of ['check', 'type 3 24']) assert.deepEqual(await request(query), {ok: false, diagnostic})
    }
  }
}

// Only the imported method binder changes across revisions.
async function checkMethodNames() {
  const code = `(import dep :as d)
(struct (Box X) [(value X)])
(fn (run-box X Y) [(box (Box X)) (f (-> X Y))] Y (f (get box value)))
(fn (build-box X Y) [(n Y) (x X)] (Box X) (new Box x))
(impl d/Task Box :params [A]
  (type Output A)
  (run run-box)
  (build build-box))
(export/fn answer [] i32/T
  (method d/Task run (new Box true) (lambda [ok] (if ok 42 0))))`
  writeFileSync(file, code)
  for (const [name, display] of [['A', "A'"], ['B', 'B'], ['A', "A'"]]) {
    const trait = `(export/trait Task
  (type Output)
  ((run ${name}) [Self (-> Output ${name})] ${name})
  ((build ${name}) [${name} Output] Self :static))`
    writeFileSync(dep, trait)
    const baseline = compiler.snapshot({[entry]: code, 'dep.dx': trait}).compile(entry, 'answer')
    assert.ifError(baseline.error)
    await compare(true)
    assert.deepEqual(await request('type 7 4'), {ok: true, type: `(-> (Box A) (-> A ${display}) ${display})`})
    assert.deepEqual(await request('type 8 4'), {ok: true, type: `(-> ${display} A (Box A))`})
    assert.deepEqual(await request('definition 7 4'), {ok: true, definition: 'dep.dx:3:5'})
    assert.deepEqual(await request('definition 8 4'), {ok: true, definition: 'dep.dx:4:5'})
    const result = project.compile(entry, 'answer')
    assert.ifError(result.error)
    assert.deepEqual(result.bytes, baseline.bytes)
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(result.bytes)).exports.answer(), 42)
  }
}

async function checkConstructorVisibility() {
  for (const [kind, fields, construct, diagnostic] of [
    ['struct', '[(value A)]', type => `(lambda [x] (new ${type} x))`, "30: opaque record 'dep/T'"],
    ['enum', '(Put A)', type => `(lambda [x] (variant ${type} Put x))`, "34: opaque enum 'dep/T'"],
    ['enum', '(Put A)', type => `(variant/fn ${type} Put)`, "25: opaque enum 'dep/T'"],
  ]) {
    const make = (name, prefix, type) => `(export/fn ${name} [] (${prefix}T i32/T)
  (let wrap ${construct(prefix + type)}
    (let _ (wrap true) (wrap 42))))`
    for (const type of ['T', 'Box']) {
      const code = '(import dep)\n' + make('run', 'dep/', type)
      writeFileSync(file, code)
      for (const visibility of ['', '/opaque', '']) {
        const library = `(export/${kind}${visibility} (T A) ${fields})
(export/type (Box A) (T A))
${make('make', '', type)}`
        writeFileSync(dep, library)
        if (visibility) {
          for (const query of ['check', 'type 3 8', 'type 4 25']) {
            assert.deepEqual(await request(query), {ok: false, diagnostic: 'app.dx:3:' + diagnostic})
          }
          continue
        }
        const baseline = compiler.snapshot({[entry]: code, 'dep.dx': library}).compile(entry, 'run')
        assert.ifError(baseline.error)
        await compare(true)
        assert.deepEqual(await request('type 3 8'), {ok: true, type: '(-> A (dep/T A))'})
        assert.deepEqual(await request('type 4 25'), {ok: true, type: '(-> i32/T (dep/T i32/T))'})
        const result = project.compile(entry, 'run')
        assert.ifError(result.error)
        assert.deepEqual(result.bytes, baseline.bytes)
      }
    }
  }
}

// Changing only the visibility of an imported item invalidates the projected result.
async function checkItemVisibility() {
  writeFileSync(file, '(import dep)\n(fn read [] (type/of dep/Source Item i32/T) (trap))')
  for (const visibility of ['export/struct', 'struct', 'export/struct/opaque']) {
    writeFileSync(dep, `(${visibility} Data [])
(export/trait Source (type Item))
(impl Source i32/T (type Item Data))`)
    if (visibility === 'struct') {
      const diagnostic = 'dep.dx:3:31: private type in public signature: Data'
      for (const query of ['check', 'type 2 5']) assert.deepEqual(await request(query), {ok: false, diagnostic})
    } else {
      await compare(true)
      assert.deepEqual(await request('type 2 5'), {ok: true, type: '(-> dep/Data)'})
    }
  }
}

// An imported item changes the expected type inside an unchanged earlier argument.
async function checkProjectedOperands() {
  for (const [kind, operand, error] of [
    ['array/T', '(array/literal _ value)', '26: in array element 1, expected bool/T, got Box'],
    ['->', '(lambda [] value)', '20: lambda result expects bool/T, got Box'],
  ]) {
    writeFileSync(file, `(import dep :as d)
(struct Box [(n i32/T)])
(fn (take (T d/Read)) [(x (${kind} (type/of d/Read Item T))) (r T)] unit/T ())
(fn run [(value Box)] unit/T
  (take ${operand} 0))`)
    for (const item of ['structref', 'bool/T', 'structref']) {
      writeFileSync(dep, `(export/trait Read (type Item))\n(impl Read i32/T (type Item ${item}))`)
      if (item === 'bool/T') {
        const diagnostic = 'app.dx:5:' + error
        for (const query of ['check', 'type 5 4']) assert.deepEqual(await request(query), {ok: false, diagnostic})
      } else {
        await compare(true)
        const row = kind === '->' ? ' :effects []' : ''
        assert.deepEqual(await request('type 5 4'), {ok: true, type: `(-> (${kind} structref) i32/T unit/T${row})`})
        if (kind === 'array/T') assert.deepEqual(await request('type 5 24'), {ok: true, type: 'structref'})
      }
    }
  }
}

// A written child trait owns the bound while the parent owns the inherited members.
async function checkInheritedItems() {
  writeFileSync(dep, `(export/trait Read (type Item) (get [Self] Item))
(export/trait First :extends Read)
(export/fn (read E) [(xs (array/T E))] E (array/get xs 0))
(impl Read array/T :params [E] (type Item E) (get read))
(impl First array/T)`)
  writeFileSync(file, `(import dep :as r)
(fn (head (T r/First)) [(xs T)] (type/of r/First Item T)
  (method r/First get xs))
(trait Child :extends r/First (copy [Self Item] Item))
(fn (pick (T r/First)) [(xs T)] _ (head xs))
(fn (wrap (T r/First)) [(xs T)] _ (lambda [] (array/literal _ (pick xs))))
(export/fn run [] bool/T (array/get (apply (wrap (array/literal _ true))) 0))
(fn main [] unit/T (if (run) () (trap)))`)
  await compare(true)
  const before = project.compile(entry, 'run')
  const command = project.buildCommand(entry)
  assert.ok(before.bytes, before.error)
  assert.ok(command.bytes, command.error)
  for (const [use, target] of [
    ['2 14', '2:15'], ['2 42', '2:15'], ['2 50', '1:26'],
    ['3 11', '2:15'], ['3 19', '1:33'],
    ['4 23', '2:15'], ['4 43', '1:26'], ['4 49', '1:26'],
  ]) {
    assert.deepEqual(await request('definition ' + use), {ok: true, definition: 'dep.dx:' + target})
  }
  const item = '(type/of r/Read Item T)'
  for (const [use, type] of [
    ['2 6', `(-> T ${item})`], ['2 34', item], ['2 50', item], ['5 33', item],
    ['6 33', `(-> (array/T ${item}))`], ['7 45', '(-> (array/T bool/T) (-> (array/T bool/T) :effects []) :effects [])'],
  ]) {
    assert.deepEqual(await request('type ' + use), {ok: true, type})
  }
  assert.deepEqual(project.compile(entry, 'run'), before)
  assert.deepEqual(project.buildCommand(entry), command)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(before.bytes)).exports.run(), 1)

  writeFileSync(dep, `(export/trait Fold
  ((fold A) [Self A (-> A Item A)] A)
  (type Item)
  (size [Self] i32/T :default count))
(export/fn (count (T Fold)) [(xs T)] i32/T
  (method Fold fold xs 0 (lambda [n _] (+ n 1))))
(export/fn (reduce-pair E A) [(xs (array/T E)) (acc A) (step (-> A E A))] A
  (step (step acc (array/get xs 0)) (array/get xs 1)))
(impl Fold array/T :params [E] (type Item E) (fold reduce-pair))`)
  writeFileSync(file, `(import dep :as seq)
(trait Count :extends seq/Fold)
(impl Count array/T)
(export/fn run [] i32/T
  (let xs (array/literal _ 20 22)
    (+ (method Count size xs)
      (method Count fold xs 0 (lambda [s n] (+ s n))))))`)
  await compare(true)
  assert.deepEqual(await request('type 6 22'), {ok: true, type: '(-> (array/T i32/T) i32/T)'})
  assert.deepEqual(await request('type 7 21'), {ok: true, type: '(-> (array/T i32/T) i32/T (-> i32/T i32/T i32/T) i32/T)'})
  const result = project.compile(entry, 'run')
  assert.ok(result.bytes, result.error)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(result.bytes)).exports.run(), 44)
}

// A result hint guides the callback while a generic wrapper keeps its projection.
async function checkItemHints() {
  writeFileSync(dep, `(export/trait Source (type Item) (read [Self] Item))
(export/fn (first A) [(xs (array/T A))] A (array/get xs 0))
(impl Source array/T :params [A] (type Item A) (read first))
(export/fn (read-value E (T (Source (Item E)))) [(x T)] E (method Source read x))
(export/fn (accept E (T (Source (Item E)))) [(xs T) (v E)] unit/T ())`)
  for (const type of ['i32/T', 'bool/T', 'i32/T']) {
    const build = `(fn build [] (array/T ${type}) (factory (lambda [x] x)))`
    writeFileSync(file, `(import dep :as d)
(fn (factory E (T (d/Source (Item E)))) [(f (-> E E))] T (trap))
${build}
(fn (wrap (T d/Source)) [(xs T)] _ (d/read-value xs))
(fn run [] bool/T (wrap (array/literal _ true)))`)
    await compare(true)
    assert.deepEqual(await request('type 3 ' + (build.indexOf('factory') + 1)),
      {ok: true, type: `(-> (-> ${type} ${type}) (array/T ${type}) :effects [])`})
    assert.deepEqual(await request('type 3 ' + (build.indexOf('[x]') + 2)), {ok: true, type})
    assert.deepEqual(await request('type 4 34'), {ok: true, type: '(type/of d/Source Item T)'})
    assert.deepEqual(await request('type 5 20'), {ok: true, type: '(-> (array/T bool/T) bool/T)'})
  }
  for (const value of ['true', '1', 'false']) {
    const call = `(d/accept (array/literal _ ${value}) 1)`
    for (const body of [call, `(do ${call} ())`]) {
      writeFileSync(file, `(import dep :as d)\n(fn run [] unit/T\n  ${body})`)
      if (value === '1') await compare(true)
      else assert.deepEqual(await request(), {ok: false, diagnostic:
        `app.dx:3:${body.indexOf(' 1)') + 4}: argument 2 of 'd/accept' expects bool/T, got i32/T`})
    }
  }
}

// Change one exit while keeping both owner holes and the other exit unchanged.
async function checkConstructorHoles() {
  for (const [value, type] of [['false', 'bool/T'], ['42', 'i32/T'], ['false', 'bool/T']]) {
    const code = `(enum (R A E) (Ok A) (Err E))
(fn (read A) [(x A)] unit/T
  (let f (lambda [(ok bool/T)] (R _ _)
    (if ok (return (variant _ Ok x)) (variant _ Err ${value})))
    (do (f true) ())))`
    writeFileSync(file, code)
    await compare(true)
    const owner = `(R A ${type})`
    const types = ['A', type, owner, owner]
    const offsets = [...code.matchAll(/_/g)].map(match => match.index)
    assert.deepEqual(await request('type --select (atom _)'), {ok: true, matches:
      offsets.map((start, i) => ({start, end: start + 1, type: types[i]}))})
    assert.deepEqual(await request('type --offsets ' + offsets.join(' ')), {ok: true, types})
    const holes = await request('type --with-definition --select (atom _)')
    assert.deepEqual(holes.matches.map(hit => hit.type), types)
    assert.equal(holes.matches[0].definition, null)
    assert.deepEqual(await request('definition 4 29'), {ok: true, definition: null})
    assert.deepEqual(await request('definition 4 31'), {ok: true, definition: 'app.dx:1:16'})
  }
}

// Switch the same field from a scalar to a callback and back without changing the use.
async function checkDelayedFields() {
  for (const body of ['(f (new Box {:f}))', '(let g f (let h g (h (new Box {:f}))))']) {
    for (const type of ['i32/T', '(-> Box Box)', '(-> bool/T bool/T)', 'text/T', '(-> Box Box)']) {
      const code = `(struct Box [(f ${type})])
(fn run [] Box
  (let f (lambda [x] x)
    ${body}))`
      writeFileSync(file, code)
      if (type === '(-> Box Box)') {
        await compare(true)
        assert.deepEqual(await request('type 3 19'), {ok: true, type: 'Box'})
      } else if (type === '(-> bool/T bool/T)') {
        const binding = body.startsWith('(let') ? '4:19' : '3:8'
        assert.deepEqual(await request(), {ok: false, diagnostic: `app.dx:${binding}: a stored callback must have one signature`})
      } else {
        const diagnostic = `app.dx:4:${body.indexOf(':f') + 5}: field 'f' of record 'Box' expects ${type}, got (-> T0 T0)`
        for (const query of ['check', 'type 3 19']) assert.deepEqual(await request(query), {ok: false, diagnostic})
      }
    }
  }
}

async function compare(ok) {
  const reply = await request()
  assert.equal(reply.ok, ok, reply.diagnostic)
}

function checkWorkspaceChanges() {
  const app = '(import left) (import right) (import stable)\n(export/fn run [] i32/T (+ (left/a) (right/b)))'
  const files = {
    [entry]: app,
    'stable.dx': '(export/fn keep [] i32/T 7)',
    'left.dx': '(namespace local (export/fn x [] i32/T 1)) (export/fn a [] i32/T (local/x))',
    'right.dx': '(export/fn b [] i32/T 2)',
  }
  const root = compiler.snapshot(files)
  assert.deepEqual(root.check(entry), {ok: true})
  assert.ifError(root.compile(entry).error)
  const offsets = ['left/a', 'right/b'].map(name => app.indexOf(name))
  for (const [x, b, expected] of [['(+ 1 2)', '42', 45], ['123', 'false', null], ['7', '8', 15]]) {
    const left = files['left.dx'].replace('1', x)
    const right = files['right.dx'].replace('2)', b + ')')
    const edited = root.withChanges('left.dx', [{text: left}]).withChanges('right.dx', [{text: right}])
    const fresh = compiler.snapshot({...files, 'left.dx': left, 'right.dx': right})
    assert.deepEqual(edited.detailsAtOffsets(entry, offsets), fresh.detailsAtOffsets(entry, offsets))
    assert.deepEqual(edited.check(entry), fresh.check(entry))
    assert.equal(edited.check(entry).ok, expected !== null)
    assert.deepEqual(edited.compile(entry, 'run'), fresh.compile(entry, 'run'))
    const built = edited.compile(entry)
    assert.deepEqual(built, fresh.compile(entry))
    if (expected !== null) assert.equal(new WebAssembly.Instance(new WebAssembly.Module(built.bytes)).exports.run(), expected)
    else assert.equal(built.error, edited.check(entry).diagnostic)
  }
}

function checkBodyChanges() {
  const deps = {
    'dep.dx': '(export/fn value [] i32/T 42)',
    'other.dx': '(export/trait/object Score :type T :pack pack (score [Self] i32/T)) (export/fn id [(x i32/T)] i32/T x)',
  }
  const source = (body, type = 'i32/T') =>
    `(import dep) (import other)\n(export/fn read [] ${type} ${body})`
  const root = compiler.snapshot({...deps, [entry]: source('(dep/value)')})
  assert.deepEqual(root.check(entry), {ok: true})
  assert.ifError(root.compile(entry).error)
  function compare(parent, text, ok) {
    const revision = parent.withChanges(entry, [{text}])
    const fresh = compiler.snapshot({...deps, [entry]: text})
    const offsets = ['read', 'dep/value', 'other/id'].map(name => text.indexOf(name)).filter(at => at >= 0)
    assert.deepEqual(revision.detailsAtOffsets(entry, offsets), fresh.detailsAtOffsets(entry, offsets))
    assert.deepEqual(revision.check(entry), fresh.check(entry))
    assert.equal(revision.check(entry).ok, ok)
    assert.deepEqual(revision.referencesAtOffset(entry, offsets[0]), fresh.referencesAtOffset(entry, offsets[0]))
    assert.deepEqual(revision.compile(entry), fresh.compile(entry))
    return revision
  }
  const broken = compare(root, source('(other/id false)'), false)
  const repaired = compare(broken, source('(other/id (dep/value))'), true)
  const sibling = compare(root, source('(+ (dep/value) 1)'), true)
  const changed = compare(sibling, source('(= (dep/value) 42)', 'bool/T'), true)
  compare(changed, source('(dep/value)', 'bool/T'), false)
  for (const [snapshot, type] of [[root, 'i32/T'], [changed, 'bool/T'], [repaired, 'i32/T'], [sibling, 'i32/T']]) {
    assert.deepEqual(snapshot.typeAt(entry, 2, 12), {ok: true, type: `(-> ${type})`})
  }
}

function checkDocumentChanges() {
  const app = '(import dep)\n(export/fn read [] i32/T (dep/value))'
  const value = '(export/fn value [] i32/T 42)'
  const original = compiler.snapshot({[entry]: app, 'dep.dx': value})
  const at = app.indexOf('dep/value')
  const before = original.definitionAtOffset(entry, at)
  assert.deepEqual(before, {ok: true, definition: 'dep.dx:1:12'})
  const edit = (line, a, b, text) => ({
    range: {start: {line, character: a}, end: {line, character: b}}, text,
  })
  const prefix = edit(0, 0, 0, ';🙂\r\n')
  for (const column of [2, 4, 0.5, -1, 2 ** 32]) {
    assert.throws(() => original.withChanges('dep.dx', [prefix, edit(0, column, column, '')]),
      /invalid range at change 1/)
  }
  assert.throws(() => original.withChanges('missing.dx', [{text: value}]), /unknown document/)
  assert.throws(() => original.withChanges(entry, [{text: '\ud800'}]), TypeError)
  const next = original.withChanges('dep.dx', [prefix, edit(0, 1, 3, 'ok'), edit(1, 26, 28, '43')])
  const fresh = compiler.snapshot({[entry]: app, 'dep.dx': ';ok\r\n(export/fn value [] i32/T 43)'})
  assert.deepEqual(next.definitionAtOffset(entry, at), {ok: true, definition: 'dep.dx:2:12'})
  assert.deepEqual(next.detailsAtOffsets(entry, [at]), fresh.detailsAtOffsets(entry, [at]))
  const built = next.compile(entry, 'read')
  assert.ifError(built.error)
  assert.deepEqual(built.bytes, fresh.compile(entry, 'read').bytes)
  const broken = next.withChanges('dep.dx', [{text: '('}])
  const diagnostic = broken.check(entry)
  assert.equal(diagnostic.ok, false)
  assert.deepEqual(diagnostic, compiler.check({[entry]: app, 'dep.dx': '('}, entry))
  const restored = broken.withChanges('dep.dx', [{text: ';ok\r\n(export/fn value [] i32/T 43)'}])
  assert.deepEqual(restored.detailsAtOffsets(entry, [at]), fresh.detailsAtOffsets(entry, [at]))
  assert.deepEqual(restored.compile(entry, 'read').bytes, built.bytes)
  const sibling = original.withChanges(entry, [prefix])
  const independent = compiler.snapshot({[entry]: prefix.text + app, 'dep.dx': value})
  assert.deepEqual(sibling.detailsAtOffsets(entry, [at + prefix.text.length]),
    independent.detailsAtOffsets(entry, [at + prefix.text.length]))
  assert.deepEqual(sibling.compile(entry, 'read').bytes, independent.compile(entry, 'read').bytes)
  assert.deepEqual(next.compile(entry, 'read').bytes, built.bytes)
  const invalid = next.withChanges(entry, [{text: '('}])
  assert.equal(invalid.check(entry).ok, false)
  assert.deepEqual(invalid.withChanges(entry, [{text: app}, prefix]).check(entry), {ok: true})
  assert.deepEqual(original.definitionAtOffset(entry, at), before)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(original.compile(entry, 'read').bytes)).exports.read(), 42)
}

try {
  checkDocumentChanges()
  checkBodyChanges()
  checkWorkspaceChanges()
  // The rebuilt adapter and command must agree on the module's own exports.
  const plain = `(module/exports explicit)
(import/fn value "host" "value" [] i32/T)
(fn sum [] i32/T (+ (value) 2))
(export "answer" sum)`
  writeFileSync(file, plain, {flag: 'wx'})
  const result = compiler.compile({[entry]: plain}, entry)
  assert.ifError(result.error)
  assert.deepEqual(Buffer.from(result.bytes), compileStandalone(command, file, 'module'))
  const instance = new WebAssembly.Instance(new WebAssembly.Module(result.bytes), {host: {value: () => 40}})
  assert.equal(instance.exports.answer(), 42)

  writeFileSync(dep, '(export/fn value [] i32/T 42)', {flag: 'wx'})
  for (const source of [
    '(fn unused [] i32/T false)',
    '(export/fn answer [] i32/T 42) (export "answer" answer)',
    '(export "ghost" missing)',
    '(test "broken" 42)',
  ]) {
    writeFileSync(file, source)
    await compare(false)
  }
  const source = '(import dep)\r\n(fn run [] i32/T (do "🙂" (dep/value)))'
  writeFileSync(file, source)
  const offset = source.indexOf('dep/value')
  const batch = 'definition --offsets ' + [offset + 2, 0, offset, offset].join(' ')
  const select = 'definition --select (inside (form fn run) (atom dep/value))'
  await compare(true)
  assert.deepEqual((await request(select)).matches, [{start: offset, end: offset + 9, definition: 'dep.dx:1:12'}])
  assert.deepEqual((await request('type --select (atom dep/value)')).matches,
    [{start: offset, end: offset + 9, type: '(-> i32/T)'}])
  assert.equal((await request('type --select (atom')).ok, false)
  assert.equal((await request('type --select (enclosing (form fn) (atom run))')).ok, false)
  assert.deepEqual(await request('type --select (atom absent)'), {ok: true, matches: []})
  const paired = batch.replace('definition', 'type --with-definition')
  const selected = select.replace('definition', 'type --with-definition')
  assert.deepEqual(await request('type --with-definition --offsets ' + offset + ' ' + (source.indexOf('🙂') + 1)),
    {ok: false, diagnostic: 'UTF-16 offset splits a surrogate pair'})
  const hit = {type: '(-> i32/T)', definition: 'dep.dx:1:12'}
  assert.deepEqual(await request(paired), {ok: true, matches: [hit, {type: null, definition: null}, hit, hit]})
  assert.deepEqual(await request(selected), {ok: true, matches: [{start: offset, end: offset + 9, ...hit}]})
  const refs = 'references --select (atom dep/value)'
  assert.deepEqual(await request(refs), await request(select))
  assert.deepEqual(await request('references 2 27'), await request('references --offset ' + offset))
  assert.deepEqual(await request('references --offset ' + (source.indexOf('🙂') + 1)),
    {ok: false, diagnostic: 'UTF-16 offset splits a surrogate pair'})
  await request(batch)
  for (const mode of ['type', 'definition']) {
    assert.deepEqual(await request(mode + ' --offsets ' + offset + ' ' + (source.indexOf('🙂') + 1)),
      {ok: false, diagnostic: 'UTF-16 offset splits a surrogate pair'})
    assert.deepEqual(await request(mode + ' --offset ' + offset), await request(mode + ' 2 27'))
    assert.deepEqual(await request(mode + ' --offset ' + (source.indexOf('🙂') + 1)),
      {ok: false, diagnostic: 'UTF-16 offset splits a surrogate pair'})
    assert.deepEqual(await request(mode + ' --offset ' + source.length), {ok: true, [mode]: null})
    assert.deepEqual(await request(mode + ' --offset ' + (source.length + 1)),
      {ok: false, diagnostic: 'UTF-16 offset outside source'})
  }
  await request('definition 1 1')
  rmSync(dep)
  assert.equal((await request(refs)).ok, false)
  await compare(false)
  assert.equal((await request(select)).ok, false)
  assert.equal((await request(batch)).ok, false)
  assert.equal((await request(paired)).ok, false)
  assert.equal((await request(selected)).ok, false)
  assert.equal((await request('type --offset ' + offset)).ok, false)
  await request('type 2 27')
  await request('definition 2 27')
  writeFileSync(dep, '\n(export/fn value [] i32/T 43)', {flag: 'wx'})
  await compare(true)
  assert.deepEqual((await request(batch)).definitions, ['dep.dx:2:12', null, 'dep.dx:2:12', 'dep.dx:2:12'])
  assert.equal((await request(select)).matches[0].definition, 'dep.dx:2:12')
  assert.equal((await request(selected)).matches[0].definition, 'dep.dx:2:12')
  assert.equal((await request(paired)).matches[0].definition, 'dep.dx:2:12')
  assert.deepEqual(await request('definition 2 27'), {ok: true, definition: 'dep.dx:2:12'})
  assert.deepEqual(await request('definition --offset ' + offset), {ok: true, definition: 'dep.dx:2:12'})
  assert.deepEqual(await request('definition 2 5'), {ok: true, definition: 'app.dx:2:5'})
  writeFileSync(file, '; shifted\n' + source)
  assert.deepEqual(await request('definition 3 5'), {ok: true, definition: 'app.dx:3:5'})
  assert.equal((await request(refs)).matches[0].definition, 'dep.dx:2:12')
  assert.equal((await request(select)).matches[0].start, offset + '; shifted\n'.length)
  await request(batch)
  assert.deepEqual(await request('definition --offset ' + offset), {ok: true, definition: null})
  writeFileSync(file, '(test "two  spaces" (let answer true answer))')
  assert.equal((await request('type --select (inside (form test "two  spaces") (atom answer))')).matches.length, 2)
  assert.equal((await request('type --select (inside (form test "two spaces") (atom answer))')).matches.length, 0)
  writeFileSync(file, `(import dep :as d)
(fn run [] i32/T (try 1 (catch d/bad [_] 0)))
(export "request" (tag d/ask))`)
  for (const name of ['Row', 'Entry']) {
    writeFileSync(dep, `(export/struct ${name} [(value i32/T)])
(export/tag bad [${name}])
(export/import/tag ask "host" "ask" [(array/T ${name})] [i32/T ${name}])`)
    await compare(true)
    assert.deepEqual(await request('type 2 33'), {ok: true, type: `(tag [d/${name}])`})
    assert.deepEqual(await request('definition 2 33'), {ok: true, definition: 'dep.dx:2:13'})
    assert.deepEqual(await request('type 3 25'), {ok: true, type: `(tag [(array/T d/${name})] [i32/T d/${name}])`})
    assert.deepEqual(await request('definition 3 25'), {ok: true, definition: 'dep.dx:3:20'})
  }
  writeFileSync(file, `(import dep :as d)
(fn run [] i32/T (+ (global/get d/slots) (table/size d/slots)))
(export "count" (global d/slots))
(export "items" (table d/slots))`)
  for (const mutable of [false, true]) {
    const max = mutable ? ' 12' : ''
    writeFileSync(dep, `(export/import/global ${mutable ? '(mut slots)' : 'slots'} "host" "n" i32/T)
(export/table slots funcref 2${max})`)
    await compare(true)
    for (const site of ['2 33', '3 25']) {
      const type = mutable ? '(global (mut i32/T))' : '(global i32/T)'
      assert.deepEqual(await request('type ' + site), {ok: true, type})
      assert.deepEqual(await request('definition ' + site), {ok: true, definition: mutable ? 'dep.dx:1:28' : 'dep.dx:1:23'})
    }
    for (const site of ['2 54', '4 24']) {
      assert.deepEqual(await request('type ' + site), {ok: true, type: `(table funcref 2${max})`})
      assert.deepEqual(await request('definition ' + site), {ok: true, definition: 'dep.dx:2:15'})
    }
  }
  writeFileSync(file, `(import dep :as d)
(data d/heap (global/get d/base) [42])
(fn run [] unit/T (do (memory/size d/heap) ()))
(export "heap" (memory d/heap))`)
  for (const [prefix, width, limits, type, definition] of [
    ['', 'i32/T', '1', '(memory i32/T 1)', 'dep.dx:1:23'],
    ['\n', 'i64/T', 'i64/T 2 8 :shared :page-size 1', '(memory i64/T 2 8 :page-size 1 :shared)', 'dep.dx:2:23'],
  ]) {
    writeFileSync(dep, `${prefix}(export/import/memory heap "host" "bytes" ${limits})
(export/import/global base "host" "base" ${width})`)
    await compare(true)
    for (const site of ['2 7', '3 36', '4 24']) {
      assert.deepEqual(await request('type ' + site), {ok: true, type})
      assert.deepEqual(await request('definition ' + site), {ok: true, definition})
    }
  }
  writeFileSync(file, '(fn (id A) [(x A)] A x)\n(fn value [] _ ((id _) 42))\n(fn run [] i32/T (value))')
  await compare(true)
  for (const column of [14, 21]) {
    assert.deepEqual(await request('type 2 ' + column), {ok: true, type: 'i32/T'})
  }
  assert.deepEqual(await request('definition 3 19'), {ok: true, definition: 'app.dx:2:5'})
  writeFileSync(file, `(enum E (A i32/T) (B i32/T) (C i32/T))
(fn run [(v E)] i32/T
  (match v
    ((:or (:or (A x) (B x)) (C x))
      x)))`)
  await compare(true)
  assert.deepEqual(await request('type 4 25'), {ok: true, type: 'i32/T'})
  assert.deepEqual(await request('definition 5 7'), {ok: true, definition: 'app.dx:4:19'})
  writeFileSync(file, `(struct Row [(n i32/T)])
(tag bad [Row])
(fn run [(row Row)] i32/T
  (try (throw bad row)
    (catch/ref bad [(:as {n value} row) caught]
      (if (= value 0) (rethrow caught) (get row n)))))`)
  await compare(true)
  for (const site of ['2 6', '4 15', '5 16']) {
    assert.deepEqual(await request('type ' + site), {ok: true, type: '(tag [Row])'})
    assert.deepEqual(await request('definition ' + site), {ok: true, definition: 'app.dx:2:6'})
  }
  assert.deepEqual(await request('definition 4 19'), {ok: true, definition: 'app.dx:3:11'})
  assert.deepEqual(await request('type 5 36'), {ok: true, type: 'Row'})
  assert.deepEqual(await request('type 5 41'), {ok: true, type: 'exception'})
  assert.deepEqual(await request('definition 6 14'), {ok: true, definition: 'app.dx:5:29'})
  assert.deepEqual(await request('definition 6 32'), {ok: true, definition: 'app.dx:5:41'})
  assert.deepEqual(await request('definition 6 45'), {ok: true, definition: 'app.dx:5:36'})
  writeFileSync(file, `(tag ask [i32/T] i32/T)
(fn work [] i32/T (cont/suspend ask 42))
(fn run [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on ask [n rest] (cont/resume rest n))))`)
  await compare(true)
  for (const site of ['1 6', '2 33', '5 10']) {
    assert.deepEqual(await request('type ' + site), {ok: true, type: '(tag [i32/T] i32/T)'})
    assert.deepEqual(await request('definition ' + site), {ok: true, definition: 'app.dx:1:6'})
  }
  assert.deepEqual(await request('type 5 15'), {ok: true, type: 'i32/T'})
  assert.deepEqual(await request('type 5 17'), {ok: true, type: '(cont/T i32/T i32/T)'})
  assert.deepEqual(await request('definition 5 36'), {ok: true, definition: 'app.dx:5:17'})
  writeFileSync(file, `(struct Row [(n i32/T)])
(fn run [(row Row)] i32/T
  (let (:as {n value} row) row
    (+ value (get row n))))`)
  await compare(true)
  assert.deepEqual(await request('type 3 23'), {ok: true, type: 'Row'})
  assert.deepEqual(await request('definition 3 28'), {ok: true, definition: 'app.dx:2:11'})
  assert.deepEqual(await request('definition 4 8'), {ok: true, definition: 'app.dx:3:16'})
  assert.deepEqual(await request('definition 4 19'), {ok: true, definition: 'app.dx:3:23'})
  writeFileSync(file, `(enum E (A i32/T) (B))
(fn run [(x E)] unit/T
  (while/let :top (A x) x :when (> x 0)
    (if (= x 1) (continue :top) (break :top))))`)
  await compare(true)
  assert.deepEqual(await request('definition 3 25'), {ok: true, definition: 'app.dx:2:11'})
  assert.deepEqual(await request('definition 3 36'), {ok: true, definition: 'app.dx:3:22'})
  assert.deepEqual(await request('type 4 12'), {ok: true, type: 'i32/T'})
  assert.deepEqual(await request('definition 4 27'), {ok: true, definition: 'app.dx:3:14'})
  assert.deepEqual(await request('definition 4 40'), {ok: true, definition: 'app.dx:3:14'})
  for (const guard of ['', ' :when (> x 0)']) {
    writeFileSync(file, `(enum E (A i32/T) (B))
(fn run [(x E)] E
  (if/let (A x) x${guard}
    (variant _ A x)
    x))`)
    await compare(true)
    assert.deepEqual(await request('definition 3 12'), {ok: true, definition: 'app.dx:1:10'})
    assert.deepEqual(await request('type 3 14'), {ok: true, type: 'i32/T'})
    assert.deepEqual(await request('definition 3 17'), {ok: true, definition: 'app.dx:2:11'})
    assert.deepEqual(await request('definition 4 18'), {ok: true, definition: 'app.dx:3:14'})
    assert.deepEqual(await request('definition 5 5'), {ok: true, definition: 'app.dx:2:11'})
    if (guard) assert.deepEqual(await request('definition 3 28'), {ok: true, definition: 'app.dx:3:14'})
  }
  for (const [type, pattern, length] of [
    ['(array/T A)', 'array', 'array/length'],
    ['byte-array/T', 'bytes', 'byte-array/length'],
  ]) {
    const binding = '    ((:' + pattern + ' _ :rest tail)'
    const use = '      (' + length + ' tail))'
    writeFileSync(file, `(fn ${pattern === 'array' ? '(size A)' : 'size'} [(xs ${type})] i32/T
  (match xs
${binding}
${use}
    (_ 0)))`)
    const column = binding.indexOf('tail') + 1
    await compare(true)
    assert.deepEqual(await request('type 3 ' + column), {ok: true, type})
    assert.deepEqual(await request('definition 4 ' + (use.indexOf('tail') + 1)),
      {ok: true, definition: 'app.dx:3:' + column})
  }
  writeFileSync(file, '(export/fn answer [] i32/T 42) (export "answer" answer)')
  await compare(false)
  assert.deepEqual(await request('type 1 12'), {ok: true, type: '(-> i32/T)'})
  await compare(false)
  await checkCallbackEdits(file, dep, compare, request)
  // The same snapshot can serve single, repeated and structurally selected roots.
  writeFileSync(file, '(import dep) (fn run [] i32/T (dep/read)) (fn local [] i32/T 3)')
  for (const body of ['(import/fn read "env" "read" [] i32/T)', '(fn read [] i32/T 1)', '(fn read [] i32/T missing)']) {
    writeFileSync(dep, body)
    for (const line of ['effects run', 'effects dep/read', 'effects local run local', 'effects missing',
      'effects --select (form fn)', 'effects --select (form fn local)', 'effects --select (form fn absent)',
      'effects --select (form import)', 'effects --select (atom local)', 'effects run']) await request(line)
  }
  rmSync(dep)
  await checkProjectionEdits()
  await checkSimdSignatures()
  await checkArraySignatures()
  await checkShadowedCallback()
  await checkArrayCopies()
  await checkSetterEdits()
  await checkMethodNames()
  await checkMethodBounds()
  await checkFactoryDispatch()
  await checkCallableResults()
  await checkReceiverPatterns()
  await checkImportedViews()
  await checkInheritedItems()
  await checkItemHints()
  await checkProjectedOperands()
  await checkItemVisibility()
  await checkConstructorVisibility()
  await checkConstructorHoles()
  await checkDelayedFields()
  // Only the imported declaration supplies evidence for the earlier callback.
  writeFileSync(file, `(import dep :as d)
(fn (through A B) [(step (-> A B)) (value A)] B (step value))
(fn sample [] i32/T 1)
(fn answer [] i32/T
  (let step (lambda [x] (if x 42 0))
    (through step (d/sample))))`)
  for (const [type, value] of [['bool/T', 'true'], ['i32/T', '42'], ['bool/T', 'false']]) {
    writeFileSync(dep, `(export/fn sample [] ${type} ${value})`)
    await compare(type === 'bool/T')
    if (type === 'bool/T') {
      assert.deepEqual(await request('type 5 22'), {ok: true, type})
      assert.deepEqual(await request('definition 6 21'), {ok: true, definition: 'dep.dx:1:12'})
    }
  }

  const revision = {
    [entry]: '(import dep)\r\n(fn f [(x i32/T)] i32/T (let y (dep/value) (do "🙂" (+ x y)))) ; x  ',
    'dep.dx': '(export/fn value [] i32/T 42)',
  }
  const cursor = ['--offset', revision[entry].indexOf('x y')]
  compareRename(revision, cursor, 'amount', true)
  compareRename(revision, [2, 9], 'y', false)
  compareRename(revision, ['--select', '(inside (form +) (atom x))'], 'z', true)
  compareRename({...revision, [entry]: '; moved\n' + revision[entry]}, cursor, 'amount', false)
  compareRename({[entry]: revision[entry]}, cursor, 'amount', false)
  compareRename({...revision, 'dep.dx': '(export/fn value [] bool/T true)'}, cursor, 'amount', false)
  compareRename({...revision, [entry]: '('}, cursor, 'amount', false)
  compareRename(revision, cursor, 'amount', true)
  console.log('Matched ' + compared + ' in-memory and CLI checker replies')
} finally {
  child.stdin.end()
  try {
    assert.deepEqual(await closed, [0, null])
  } finally {
    rmSync(root, {recursive: true, force: true})
  }
}
