import assert from 'node:assert/strict'
import {spawn, spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {protocolLines} from '../tools/standalone-session.mjs'
import {projectHeap} from '../tools/standalone.mjs'
import {cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {commandResult} from './fixture.mjs'

const repo = fileURLToPath(new URL('../', import.meta.url))
const [, , flag, seed] = process.argv
if (flag !== '--compiler' || !seed || process.argv.length !== 4) {
  throw new Error('Usage: node tests/type-query.mjs --compiler FILE.wasm')
}
const standalone = resolve(seed)
process.env.DX_COMPILER = standalone
let compared = 0
const cwd = mkdtempSync(join(tmpdir(), 'dx types '))
function runAt(root, status, ...args) {
  const r = spawnSync(join(root, 'dx'), args, {cwd, encoding: 'utf8'})
  assert.equal(r.status, status, r.stdout + r.stderr)
  if (r.status) assert.equal(r.stdout, '')
  else assert.equal(r.stderr, '')
  return r
}
const run = (status, ...args) => runAt(repo, status, ...args)
// Keep one checker alive across edits to an entry and its dependencies.
// Separate one-shot commands below check CLI formatting, exit codes and diagnostics.
let active
async function closeChecker() {
  if (!active) return
  const {proc, closed} = active
  active = undefined
  proc.stdin.end()
  assert.deepEqual(await closed, [0, null])
}
async function request(path, mode, line, column) {
  path = resolve(cwd, path)
  if (active?.path !== path) {
    await closeChecker()
    const proc = spawn(join(repo, 'dx'), ['check', '--compiler', standalone, '--stdio', path],
      {cwd, stdio: ['pipe', 'pipe', 'inherit']})
    const lines = protocolLines(proc.stdout)
    active = {path, proc, lines, closed: once(proc, 'close')}
  }
  active.proc.stdin.write(`${mode} ${line} ${column}\n`)
  const {value, done} = await active.lines.next()
  assert.equal(done, false, 'checker exited before replying')
  const reply = JSON.parse(value)
  assert.equal(reply.ok, true, value)
  if (mode.includes('--sexp')) return reply.forms
  if (mode === 'type --with-definition' || line === '--select') return reply.matches
  if (line === '--offsets') return reply[mode + 's']
  assert.ok(reply[mode] === null || typeof reply[mode] === 'string', value)
  return reply[mode] ?? ''
}
try {
  const file = 'sample.dx'
  const source = [
    '(import std/pair :as p)',
    '(fn answer [(input i32/T)] i32/T',
    '  (let/* [((step (-> i32/T _)) (lambda [n] (+ input n)))',
    '    (pair (p/make 41 true))]',
    '    (step (get pair first))))',
    '(fn shadow [(x bool/T)] i32/T (let x 42 x))',
    '(fn unpack [] bool/T (let [n flag] (p/make 1 true) flag))',
  ].join('\n')
  writeFileSync(join(cwd, file), source)
  {
    // Both paths send the same inspection arguments to dX after the launcher locates the source.
    const direct = (...args) => spawnSync(join(repo, 'dx'), args, {
      cwd, encoding: 'utf8', env: {...process.env, NODE_OPTIONS: '--dx-inspection-must-skip-node'},
    })
    const help = direct('type', '--help')
    assert.equal(help.status, 0, help.stderr)
    const duplicate = direct('type', '--with-definition', '--with-definition', file, '--offsets', '4')
    assert.equal(duplicate.status, 2, duplicate.stderr)
    assert.equal(duplicate.stderr, help.stdout.split('\n')[2] + '\n')
    const misplaced = direct('type', file, '--sexp', '--select', '(atom answer)')
    assert.equal(misplaced.status, 2, misplaced.stderr)
    assert.equal(misplaced.stderr, help.stdout.split('\n')[0] + '\n')
    if (process.platform === 'linux') {
      mkdirSync(join(cwd, 'layout'))
      symlinkSync(file, join(cwd, 'linked.dx'))
      const linked = direct('type', 'linked.dx', '2', '5')
      assert.equal(linked.status, 0, linked.stderr)
      assert.equal(linked.stdout, run(0, 'type', '--workspace', 'layout/..', 'linked.dx', '2', '5').stdout)
      symlinkSync('../' + file, join(cwd, 'layout/escape.dx'))
      const escape = direct('type', 'layout/escape.dx', '2', '5')
      assert.equal(escape.status, 1, escape.stderr)
      assert.equal(escape.stdout, '')
      assert.equal(escape.stderr, run(1, 'type', '--workspace', 'layout/..', 'layout/escape.dx', '2', '5').stderr)
      const absent = direct('definition', 'absent.dx', '1', '5')
      assert.equal(absent.status, 1, absent.stderr)
      assert.equal(absent.stderr, 'absent.dx: not found\n')
    }
  }
  const names = '(name (form fn))'
  const entries = run(0, 'type', '--sexp', file, '--select', names).stdout
  assert.equal(await request(file, 'type --sexp', '--select', names), entries.trimEnd())
  assert.equal(await request(file, 'type --sexp', '--select', '(atom absent)'), '')
  function pipe(input, ...args) {
    const result = spawnSync(join(repo, 'dx'), args, {cwd, input, encoding: 'utf8'})
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stderr, '')
    return result.stdout
  }
  assert.equal(pipe(source, 'type', '--sexp', '-', '--select', names), entries)
  assert.equal(pipe(entries, 'select', '--forms', '(child (clause :result bool/T) (text))', '-'), '"unpack"\n')
  assert.equal(run(0, 'type', '--sexp', file, '--select', '(atom absent)').stdout, '')
  assert.match(run(2, 'type', '--sexp', file, '--offsets', '1').stderr, /--sexp/)
  assert.match(run(1, 'type', '--sexp', file, '--select', '(form fn)').stderr, /returns atoms/)
  const unsaved = '; 🙂\r\n(fn value [] i32/T 7)'
  assert.equal(pipe(unsaved, 'type', '--sexp', '--with-definition', '-', '--select', '(any (atom fn) (atom value))'),
    '(type "fn" (span 7 9) :type () :definition ())\n' +
    '(type "value" (span 10 15) :type (-> i32/T) :result i32/T :definition "<stdin>:2:5")\n')
  assert.deepEqual(JSON.parse(pipe(unsaved, 'type', '--with-definition', '-', '--offsets', '7', '10')), [
    {type: null, definition: null}, {type: '(-> i32/T)', definition: '<stdin>:2:5'},
  ])
  assert.equal(pipe(unsaved, 'definition', '-', '2', '5'), '<stdin>:2:5\n')
  assert.deepEqual(JSON.parse(pipe(unsaved, 'references', '-', '--select', '(atom value)')),
    [{start: 10, end: 15, definition: '<stdin>:2:5'}])
  const standard = JSON.parse(run(0, 'definition', file, '--select', '(atom p/make)').stdout)
  const forms = run(0, 'type', '--sexp', '--with-definition', file, '--select', '(atom p/make)').stdout.trimEnd().split('\n')
  for (const mode of ['type --sexp --with-definition', 'type --with-definition --sexp']) {
    assert.equal(await request(file, mode, '--select', '(atom p/make)'), forms.join('\n'))
  }
  assert.equal(standard.length, 2)
  assert.equal(forms.length, standard.length)
  forms.forEach((row, i) => assert.ok(row.endsWith(' :definition ' + JSON.stringify(standard[i].definition) + ')'), row))
  const id = source.indexOf('input')
  const records = `(struct Data [(count i32/T)])
(struct Job [(run (-> i32/T))])
(fn count [(data Data)] i32/T (get data count))
(fn apply-job [(data Data) (job Job)] i32/T (+ (count data) (apply (get job run))))
(fn later [(data Data)] (-> i32/T) (lambda [] (count data)))
(fn run [(data Data) (f (-> Data i32/T))] i32/T (apply f data))`
  const report = pipe(records, 'type', '--sexp', '-', '--select', names)
  assert.deepEqual(report.trimEnd().split('\n').map(row => row.slice(row.indexOf(':type'))), [
    ':type (-> Data i32/T) :result i32/T)',
    ':type (-> Data Job i32/T :effects [(row (get 1 run))]) :result i32/T)',
    ':type (-> Data (-> i32/T :effects []) :effects []) :result (-> i32/T :effects []))',
    ':type (-> Data (-> Data i32/T :effects [(row 1)]) i32/T :effects [(row 1)]) :result i32/T)',
  ])
  assert.ok(run(0, 'type', '--with-definition', '--sexp', file, '--select', '(atom input)').stdout.startsWith(
    `(type "input" (span ${id} ${id + 5}) :type i32/T :definition ${JSON.stringify(join(cwd, file) + ':2:14')})\n`))
  const query = (status, line, column) => run(status, 'type', file, String(line), String(column))
  async function position(path, mode, line, column) {
    const answer = await request(path, mode, line, column)
    compared++
    return answer
  }
  const typeAt = (line, column) => position(join(cwd, file), 'type', line, column)
  for (const [line, column, type] of [
    [2, 14, 'i32/T'], [3, 14, '(-> i32/T i32/T)'], [3, 41, 'i32/T'],
    [3, 48, 'i32/T'], [4, 7, '(p/T i32/T bool/T)'], [5, 8, '(-> i32/T i32/T)'],
    [6, 14, 'bool/T'], [6, 36, 'i32/T'], [6, 41, 'i32/T'],
    [7, 28, 'i32/T'], [7, 30, 'bool/T'],
  ]) assert.equal(await typeAt(line, column), type, line + ':' + column)
  const definitionAt = (line, column) => position(join(cwd, file), 'definition', line, column)
  for (const [line, column, row, col] of [
    [3, 48, 2, 14], [3, 53, 3, 41], [5, 8, 3, 13], [5, 16, 4, 6],
    [6, 41, 6, 36], [7, 52, 7, 30],
  ]) assert.equal(await definitionAt(line, column), join(cwd, file) + ':' + row + ':' + col, line + ':' + column)
  const calls = join(cwd, 'calls.dx')
  const helper = join(cwd, 'helper.dx')
  const local = '(fn/private value [] i32/T 1)'
  const invoke = '(fn use [] i32/T (let _ "😀" (+ (value) (h/value))))'
  writeFileSync(helper, '(fn value [] i32/T 2)', {flag: 'wx'})
  writeFileSync(calls, [
    '(import helper :as h)', local, invoke,
    '(fn shadow [(value (-> i32/T))] i32/T (value))',
  ].join('\r\n'), {flag: 'wx'})
  const callColumn = name => [...invoke.slice(0, invoke.indexOf(name))].length + 1
  const imported = callColumn('h/value')
  {
    const args = ['--compiler', standalone]
    const timer = join(cwd, 'timer.dx')
    const program = join(cwd, 'schedule.dx')
    const wait = '(fn wait [(id i32/T) (delay i32/T) (limit i32/T :default 7)] i32/T delay)'
    const localWait = '(fn wait [(id i32/T)] i32/T id)'
    const named = '(t/wait :delay (wait 5) :id 3)'
    const positional = '(t/wait 0 2 7)'
    const source = ['; 🙂', '(import timer :as t)', localWait,
      `(fn use [] i32/T (+ ${named} ${positional}))`,
      '(fn alias [(f (-> i32/T i32/T))] i32/T (let/* [(a t/wait) (b a) (a f)] (+ (b 1 2 3) (a 8))))',
      '(fn shadow [(wait (-> i32/T i32/T))] i32/T (wait 9))'].join('\r\n')
    // The two declarations deliberately share their name and their numeric offset.
    const dependency = ';'.padEnd(source.indexOf(localWait) - 1) + '\n' + wait
    writeFileSync(timer, dependency, {flag: 'wx'})
    writeFileSync(program, source, {flag: 'wx'})
    const report = run(0, 'calls', ...args, program).stdout
    const sha = text => createHash('sha256').update(text).digest('hex')
    assert.ok(report.startsWith(`(calls 1 (file 0 "schedule.dx" "sha256:${sha(source)}") (file 1 "timer.dx" "sha256:${sha(dependency)}")`), report)
    const targets = new Map()
    for (const [, id, file, start, end, from, to] of report.matchAll(/\(decl (\d+) (\d+) (\d+) (\d+) (\d+) (\d+)\)/g)) {
      const content = [source, dependency][file]
      assert.equal(content.slice(from, to), 'wait')
      assert.equal(content.slice(start, end), [localWait, wait][file])
      targets.set(id, Number(file))
    }
    assert.equal(targets.size, 2)
    const sites = new Map()
    const siteIds = new Set()
    for (const [, id, start, end, direct, from, to, inputs] of report.matchAll(
      /\(call (\d+) (\d+) (\d+) \((?:direct (\d+)|indirect (\d+) (\d+))\)((?: \((?:arg \d+ \d+ \d+|omitted \d+)\))*)\)/g)) {
      siteIds.add(id)
      const target = direct === undefined ? source.slice(from, to) : targets.get(direct)
      const slots = [...inputs.matchAll(/\((?:arg (\d+) (\d+) (\d+)|omitted (\d+))\)/g)].map(
        ([, slot, lo, hi, omitted]) => omitted ? [Number(omitted)] : [Number(slot), source.slice(lo, hi)])
      sites.set(source.slice(start, end), [target, ...slots])
    }
    assert.equal(siteIds.size, 6)
    assert.deepEqual(sites, new Map([
      [named, [1, [1, '(wait 5)'], [0, '3'], [2]]],
      [positional, [1, [0, '0'], [1, '2'], [2, '7']]],
      ['(wait 5)', [0, [0, '5']]],
      ['(b 1 2 3)', [1, [0, '1'], [1, '2'], [2, '3']]],
      ['(a 8)', ['a', [0, '8']]],
      ['(wait 9)', ['wait', [0, '9']]]
    ]))
    writeFileSync(timer, dependency + '\n(fn broken [] i32/T missing)')
    assert.match(run(1, 'calls', ...args, program).stderr, /unbound name 'missing'/)
    run(2, 'calls', ...args, program, 'extra')
    const fixture = join(cwd, 'locals.dx')
    const code = `; 🙂
(struct Point [(x i32/T) (y i32/T)])
(fn f [(x i32/T) (p Point)] i32/T
  (let/* [
    (unused x)
    ({x a y b} p)
    (x (+ x a))
    (k (lambda [(z i32/T)] i32/T (+ x z)))]
    (k b)))`.replaceAll('\n', '\r\n')
    writeFileSync(fixture, code)
    const snapshot = run(0, 'bindings', ...args, fixture).stdout
    const digest = createHash('sha256').update(code).digest('hex')
    assert.ok(snapshot.startsWith(`(bindings 1 (file "locals.dx" "sha256:${digest}")`), snapshot)
    const simple = run(0, 'calls', ...args, fixture).stdout.trimEnd()
    const combined = run(0, 'calls', ...args, '--bindings', fixture).stdout
    assert.equal(combined, simple.slice(0, -1) + ' ' + snapshot.trimEnd() + ')\n')
    run(2, 'calls', ...args, '--bindings')
    const declarations = new Map()
    for (const [, id, name, start, end] of snapshot.matchAll(/\(bind (\d+) "(\w+)" (\d+) (\d+)\)/g)) {
      assert.equal(code.slice(start, end), name)
      assert.ok(!declarations.has(id))
      declarations.set(id, Number(start))
    }
    assert.deepEqual([...declarations.values()].sort((a, b) => a - b),
      ['x i32/T) (p', 'p Point', 'unused', 'a y', 'b}', 'x (+', 'k (lambda', 'z i32'].map(s => code.indexOf(s)))
    const edges = [...snapshot.matchAll(/\(read (\d+) (\d+) (\d+)\)/g)].map(([, id, start, end]) => {
      const binder = declarations.get(id)
      assert.equal(code.slice(start, end), code[binder])
      return [Number(start), binder]
    })
    assert.deepEqual(edges.sort(([a], [b]) => a - b), [
      ['x)\r', 'x i32/T) (p'], ['p)\r', 'p Point'], ['x a)', 'x i32/T) (p'], ['a))', 'a y'],
      ['x z)', 'x (+'], ['z))', 'z i32'], ['k b)', 'k (lambda'], ['b))', 'b}']
    ].map(([read, bind]) => [code.indexOf(read), code.indexOf(bind)]))
    writeFileSync(fixture, code + '\n(fn broken [] i32/T missing)')
    assert.match(run(1, 'bindings', ...args, fixture).stderr, /unbound name 'missing'/)
    run(2, 'bindings', ...args, fixture, 'extra')
    const shorthand = `(struct Entry [(count i32/T)])
(fn read [(e Entry)] i32/T (let {:count} e count))
(fn make [(count i32/T)] Entry (new Entry {:count}))`
    writeFileSync(fixture, shorthand)
    const fields = run(0, 'bindings', ...args, fixture).stdout
    assert.match(fields, /\(bind (\d+) "count" 64 70\).*\(read \1 74 79\)/)
    assert.match(fields, /\(bind (\d+) "count" 93 98\).*\(read \1 125 131\)/)
    const hit = JSON.parse(run(0, 'select', ...args, '--json', '(atom h/value)', calls).stdout)
    assert.equal(hit.start, readFileSync(calls, 'utf8').indexOf('h/value'))
    const selector = '(atom value)'
    const spans = run(0, 'select', ...args, '--json', selector, calls).stdout.trim().split('\n').map(line => JSON.parse(line))
    assert.equal(spans.length, 4)
    for (const mode of ['type', 'definition']) {
      const expected = run(0, mode, ...args, calls, '3', String(imported)).stdout
      assert.equal(run(0, mode, ...args, calls, '--offset', String(hit.start)).stdout, expected)
      const batch = run(0, mode, ...args, calls, '--offsets', String(hit.start + 1), '0', String(hit.start),
        ...spans.map(s => String(s.start)))
      const [inside, miss, first, ...answers] = JSON.parse(batch.stdout)
      assert.equal(answers.length, spans.length)
      assert.deepEqual([inside, miss, first], [expected.trimEnd(), null, expected.trimEnd()])
      const selected = JSON.parse(run(0, mode, ...args, calls, '--select', selector).stdout)
      assert.deepEqual(selected, spans.map(({start, end}, i) => ({start, end, [mode]: answers[i]})))
      const alternatives = '(any (atom value) (atom h/value) (atom value))'
      const combined = [...selected, {start: hit.start, end: hit.end, [mode]: expected.trimEnd()}]
      assert.deepEqual(await request(calls, mode, '--select', alternatives),
        combined.sort((a, b) => a.start - b.start))
      const scoped = '(inside (form fn use) (atom h/value))'
      assert.deepEqual(await request(calls, mode, '--select', scoped),
        [{start: hit.start, end: hit.end, [mode]: expected.trimEnd()}])
    }
    assert.equal(run(0, 'type', ...args, calls, '--select', '(atom missing)').stdout, '[]\n')
    assert.match(run(1, 'type', ...args, calls, '--select', '(form missing)').stderr, /returns atoms/)
    assert.match(run(1, 'type', ...args, calls, '--select', '(any (atom value) (form missing))').stderr, /returns atoms/)
    assert.match(run(2, 'definition', ...args, calls, '--select').stderr, /Usage: dx definition/)
    const references = (...anchor) => JSON.parse(run(0, 'references', ...args, calls, ...anchor).stdout)
    const definitions = []
    for (const {start, end, line, column} of spans) {
      definitions.push({start, end, definition: await request(calls, 'definition', line, column)})
    }
    assert.deepEqual(references('2', '13'), definitions.slice(0, 2))
    assert.deepEqual(references('--offset', String(spans[3].start + 1)), definitions.slice(2))
    assert.deepEqual(references('--select', '(inside (form fn use) (atom h/value))'),
      [{start: hit.start, end: hit.end, definition: helper + ':1:5'}])
    for (const name of ['missing', 'value']) {
      assert.match(run(1, 'references', ...args, calls, '--select', '(atom ' + name + ')').stderr, /exactly one/)
    }
    assert.match(run(2, 'references', ...args, calls, '--offsets', '1', '2').stderr, /Usage: dx references/)
    const saved = readFileSync(calls, 'utf8')
    const preview = saved.slice(0, spans[2].start) + saved.slice(spans[2].start).replaceAll('value', 'action')
    for (const anchor of [['4', '14'], ['--offset', String(spans[3].start)], ['--select', '(inside (form value ->) (atom value))']]) {
      assert.equal(run(0, 'rename', ...args, calls, ...anchor, 'action').stdout, preview)
    }
    assert.match(run(1, 'rename', ...args, calls, '--select', selector, 'action').stderr, /exactly one/)
    assert.match(run(1, 'rename', ...args, calls, '2', '13', 'action').stderr, /explicit local binding/)
    assert.match(run(2, 'rename', ...args, calls, '4', '14').stderr, /Usage: dx rename/)
    assert.equal(readFileSync(calls, 'utf8'), saved)
    const split = readFileSync(calls, 'utf8').indexOf('😀') + 1
    const both = ['type', ...args, '--with-definition', calls]
    const hole = readFileSync(join(cwd, file), 'utf8').indexOf('_')
    assert.deepEqual(JSON.parse(run(0, 'type', ...args, '--with-definition', file, '--select', '(atom _)').stdout),
      [{start: hole, end: hole + 1, type: 'i32/T', definition: null}])
    for (const query of [
      ['--offsets', String(hit.start), '0', String(spans[3].start), String(hit.start)],
      ['--select', '(any (atom value) (atom h/value))'],
    ]) {
      const positions = query.slice(1).join(' ')
      const types = await request(calls, 'type', query[0], positions)
      const paths = await request(calls, 'definition', query[0], positions)
      const expected = types.map((type, i) => query[0] === '--offsets'
        ? {type, definition: paths[i]} : {...type, ...paths[i]})
      assert.deepEqual(JSON.parse(run(0, ...both, ...query).stdout), expected)
      assert.deepEqual(await request(calls, 'type --with-definition', query[0], positions), expected)
    }
    assert.match(run(1, ...both, '--offsets', '0', String(split)).stderr, /splits a surrogate pair/)
    assert.match(run(2, ...both, '1', '1').stderr, /--with-definition/)
    assert.deepEqual(JSON.parse(run(0, ...both, '--select', '(atom missing)').stdout), [])
    assert.match(run(1, 'type', ...args, calls, '--offset', String(split)).stderr, /splits a surrogate pair/)
    assert.match(run(1, 'type', ...args, calls, '--offsets', String(hit.start), String(split)).stderr, /splits a surrogate pair/)
    assert.match(run(2, 'type', ...args, calls, '--offsets').stderr, /Usage: dx type/)
    assert.match(run(1, 'definition', ...args, calls, '--offset', '0').stderr, /no definition/)
    assert.match(run(1, 'type', ...args, calls, '--offset', '2147483647').stderr, /outside source/)
    for (const value of ['-1', '1.5', '2147483648']) {
      assert.match(run(2, 'type', ...args, calls, '--offset', value).stderr, /Usage: dx type/)
    }
  }
  assert.equal(run(0, 'definition', 'calls.dx', '3', String(imported)).stdout, helper + ':1:5\n')
  assert.equal(await position(calls, 'definition', 3, callColumn('value')), calls + ':2:13')
  assert.equal(await position(calls, 'definition', 3, imported), helper + ':1:5')
  writeFileSync(helper, '\n  (fn value [] i32/T 2)')
  assert.equal(await position(calls, 'definition', 3, imported), helper + ':2:7')
  assert.equal(run(0, 'definition', 'calls.dx', '4', '41').stdout, calls + ':4:14\n')
  assert.match(run(1, 'definition', 'calls.dx', '3', '1').stderr, /no definition at this position/)
  assert.match(run(2, 'definition', 'calls.dx', '0', '1').stderr, /Usage: dx definition/)
  assert.match(run(0, 'definition', '--help').stdout, /Usage: dx definition/)
  const pair = join(repo, 'std/pair.dx')
  const pairLine = readFileSync(pair, 'utf8').split('\n').findIndex(line => line.startsWith('(fn (make ')) + 1
  assert.equal(run(0, 'definition', file, '4', '13').stdout, pair + ':' + pairLine + ':6\n')
  // Compare one batched CLI query per source with independent line and column requests.
  // Anchor each position to a unique fragment so nearby edits do not move the test.
  for (const [path, types, definitions = []] of [
    ['tools/find-files.dx', [
      ['(Err problem)', 'problem', 'directory/WalkError'],
    ]],
    ['std/map.dx', [
      ['(fn (get ', 'get', '(-> (T K V) K (option/T V))'],
      ['i32/T (get table size))', 'size', 'i32/T'],
    ]],
    ['std/fold.dx', [
      ['((fold Acc)', 'fold', '(-> Self Acc (-> Acc (type/of Foldable Item Self) Acc) Acc)'],
      ['(fold array/fold)', 'fold', '(-> (array/T E) Acc (-> Acc E Acc) Acc)'],
      ['(fold fold-pair)', 'fold', '(-> (pair/T E E) Acc (-> Acc E Acc) Acc)'],
      ['(type Item)', 'Item', '(type/of Foldable Item Self)'],
      ['(type Item E) (fold array/fold)', 'Item', 'E'],
    ], [
      ['((fold Acc)', 'Self', '(trait Foldable', 'Foldable'],
      ['[Self Acc (-> Acc Item Acc', 'Acc', '((fold Acc)', 'Acc'],
      ['((fold Acc)', 'Item', '(type Item)', 'Item'],
      ['(type Item E) (fold array/fold)', 'E', '(impl Foldable array/T', 'E'],
      ['(impl Foldable (pair/T', 'E', ':params [E] (type Item E) (fold fold-pair)', 'E'],
      ['(type Item E) (fold array/fold)', 'Item', '(type Item)', 'Item'],
    ]],
    ['std/lookup.dx', [
      ['(fn (get ', 'get', '(-> Source K (option/T V))'],
      ['(get [Self Key]', 'get', '(-> Self (type/of Lookup Key Self) (option/T (type/of Lookup Value Self)))'],
      ['(get get-array)', 'get', '(-> (array/T (pair/T K V)) K (option/T V))'],
      ['(get map/get)', 'get', '(-> (map/T K V) K (option/T V))'],
    ], [
      ['(get [Self Key]', 'Value', '(type Value)', 'Value'],
      ['(Source (Lookup', 'Key', '(type Key)', 'Key'],
    ]],
  ]) {
    const target = join(repo, path)
    const text = readFileSync(target, 'utf8')
    function locate(fragment, token) {
      const at = text.indexOf(fragment)
      assert.ok(at >= 0 && at === text.lastIndexOf(fragment), fragment)
      const offset = text.indexOf(token, at)
      assert.ok(offset >= 0 && !text.slice(at, offset).includes('\n'), token)
      const prefix = text.slice(0, offset).split('\n')
      return {offset, line: prefix.length, column: [...prefix.at(-1)].length + 1}
    }
    const cases = [...types, ...definitions].map(([fragment, token, expected, name]) => {
      const cursor = locate(fragment, token)
      if (!name) return {...cursor, mode: 'type', expected}
      const {line, column} = locate(expected, name)
      return {...cursor, mode: 'definition', expected: target + ':' + line + ':' + column}
    })
    const offsets = cases.map(c => String(c.offset))
    const matches = JSON.parse(run(0, 'type', '--with-definition', target, '--offsets', ...offsets).stdout)
    assert.equal(matches.length, cases.length)
    for (const [i, {line, column, mode, expected}] of cases.entries()) {
      assert.equal(matches[i][mode], expected)
      assert.equal(await position(target, mode, line, column), expected)
    }
  }
  const holeFile = join(cwd, 'holeFile.dx')
  const code = [
    '(import std/result :as r)',
    '(type/alias (Flip E A) (r/T A E))',
    '(fn/private split [(x i32/T)] (Flip _ _)',
    '  (if (= x 0) (return (variant _ Err false)) (variant _ Ok x)))',
    '(fn/private value [] _ 42)',
    '(fn items [] (array/T i32/T) (array/literal _ (value)))',
    '(fn run [] i32/T (let (x _) (value) x))',
    '(fn inc [] (-> i32/T i32/T) (lambda [(x _)] _ (+ x 1)))',
  ]
  writeFileSync(holeFile, code.join('\n'))
  for (const [line, column, type] of [
    [3, 37, 'bool/T'], [3, 39, 'i32/T'], [5, 22, 'i32/T'], [6, 45, 'i32/T'],
    [7, 26, 'i32/T'], [8, 41, 'i32/T'], [8, 45, 'i32/T'],
  ]) {
    assert.equal(code[line - 1][column - 1], '_')
    assert.equal(await position(holeFile, 'type', line, column), type)
  }
  const edited = join(cwd, 'std', 'map.dx')
  mkdirSync(join(cwd, 'std'))
  writeFileSync(edited, '(fn get [] i32/T missing)')
  // Only the installed standard library grants its files a standard namespace.
  {
    assert.match(run(1, 'type', '--compiler', standalone, edited, '1', '5').stderr, /'get' is reserved for a built-in form/)
    for (const name of ['dx', 'tools']) cpSync(join(repo, name), join(cwd, name), {recursive: true, force: false, errorOnExist: true})
    const queryMap = (status, mode, ...args) => runAt(cwd, status, mode, '--compiler', standalone, edited, ...args)
    const diagnostic = queryMap(1, 'check').stderr
    assert.ok(diagnostic.includes(edited + ":1:18: unbound name 'missing'"), diagnostic)
    assert.equal(queryMap(1, 'type', '1', '5').stderr, diagnostic)
    assert.equal(queryMap(1, 'definition', '1', '5').stderr, diagnostic)
  }
  writeFileSync(edited, '(fn get [] i32/T 1)')
  {
    runAt(cwd, 0, 'check', '--compiler', standalone, edited)
    assert.equal(runAt(cwd, 0, 'type', '--compiler', standalone, edited, '1', '5').stdout, '(-> i32/T)\n')
  }
  const consumer = join(cwd, 'consumer.dx')
  const read = '(fn read [(x (m/T i32/T bool/T))] bool/T (match (m/get x 0) ((Some y) y) (_ false)))'
  writeFileSync(consumer, '(import std/map :as m)\n' + read)
  assert.equal(await position(consumer, 'type', 2, read.indexOf('m/get') + 1), '(-> (m/T i32/T bool/T) i32/T (option/T bool/T))')
  for (const column of ['0', '-1', '1.2', '2147483648']) assert.match(query(2, 1, column).stderr, /Usage/)
  assert.equal(run(0, 'type', '-h').stdout, run(0, 'type', '--help').stdout)
  for (const [line, column] of [[1, 2], [3, 17], [8, 1]]) {
    assert.equal(await typeAt(line, column), '')
  }
  assert.match(query(1, 3, 17).stderr, /no type/)
  const functions = [
    '(import std/pair :as p)',
    '(import/fn env "host" "env" [i32/T] i32/T)',
    '(fn/private inc [(v i32/T)] i32/T (+ 1 v))',
    '(fn (id A) [(x A)] A x)',
    '(fn (via A) [(x A)] A (id x))',
    '(fn answer [] i32/T',
    '  (let/* [(pair (p/make (inc 40) true))',
    '    (f inc)',
    '    (g inc)',
    '    (h (ref/func inc))]',
    '    (id (env (f (get pair first))))))',
    '(fn shadow [(inc (-> bool/T bool/T))] bool/T (inc true))',
    '(fn explicit [(inc i32/T)] i32/T (apply (ref/func inc) inc))',
  ].join('\n')
  writeFileSync(join(cwd, file), functions)
  const increment = '(-> i32/T i32/T)'
  for (const [line, column, type] of [
    [2, 12, increment], [2, 24, ''], [3, 13, increment], [3, 2, ''],
    [4, 6, '(-> A A)'], [5, 24, '(-> A A)'], [6, 5, '(-> i32/T)'],
    [7, 26, increment], [8, 8, increment], [9, 8, increment],
    [10, 18, '(FnRef i32/T i32/T)'], [11, 6, increment], [11, 10, increment],
    [12, 47, '(-> bool/T bool/T)'],
  ]) assert.equal(await typeAt(line, column), type, line + ':' + column)
  // The self-hosted checker infers a row for the invoked parameter shadowing inc.
  {
    assert.equal(run(0, 'type', '--compiler', standalone, file, '12', '5').stdout,
      '(-> (-> bool/T bool/T :effects [(row 0)]) bool/T :effects [(row 0)])\n')
  }
  assert.equal(query(0, 7, 18).stdout, '(-> i32/T bool/T (p/T i32/T bool/T))\n')
  const explicit = functions.split('\n')[12]
  assert.equal(await definitionAt(13, explicit.indexOf('inc)') + 1), join(cwd, file) + ':3:13')
  assert.equal(await definitionAt(13, explicit.lastIndexOf('inc') + 1), join(cwd, file) + ':13:16')
  const locals = [
    '(fn (id A) [(x A)] A x)',
    '(fn capture [(x i32/T)] (-> i32/T i32/T)',
    '  (let/* [(x (+ x 1))',
    '    (f (lambda [(n i32/T)] i32/T (+ x n)))',
    '    (x 0)]',
    '    f))',
    '(fn chain [] i32/T',
    '  (let/* [(f (lambda [n] n))',
    '    (g f)',
    '    (h g)]',
    '    (h 42)))',
    '(fn generic [] i32/T',
    '  (let/* [(first id) (second first)]',
    '    (second (second 42))))',
  ]
  writeFileSync(join(cwd, file), locals.join('\n'))
  for (const [line, name, row, col] of [
    [3, 'x', 2, 15], [4, 'x', 3, 12], [4, 'n', 4, 18], [6, 'f', 4, 6],
    [8, 'n', 8, 23], [9, 'f', 8, 12], [10, 'g', 9, 6], [11, 'h', 10, 6],
    [13, 'id', 1, 6], [13, 'first', 13, 12], [14, 'second', 13, 23],
  ]) {
    const column = locals[line - 1].lastIndexOf(name) + 1
    assert.equal(await definitionAt(line, column), join(cwd, file) + ':' + row + ':' + col, line + ':' + column)
  }
  const choices = [
    '(enum Answer (Yes) (No) (Both bool/T i32/T))',
    '(fn value [] Answer (variant Answer Both true 42))',
    '(fn read [(a Answer)] i32/T (match a ((Both _ n) n) (_ 0)))',
    '(fn build [] (-> bool/T i32/T Answer) (variant/fn Answer Both))',
    '(enum Other (Both))',
    '(fn other [] Other (variant _ Both))',
  ]
  writeFileSync(join(cwd, file), choices.join('\n'))
  assert.equal(await typeAt(1, choices[0].indexOf('Yes') + 1), '(-> Answer)')
  assert.equal(query(0, 2, choices[1].indexOf('Both') + 1).stdout, '(-> bool/T i32/T Answer)\n')
  assert.equal(await typeAt(3, choices[2].indexOf('Both') + 1), '(-> bool/T i32/T Answer)')
  assert.equal(await definitionAt(3, choices[2].lastIndexOf('n)') + 1),
    join(cwd, file) + ':3:' + (choices[2].indexOf('_ n') + 3))
  for (const [line, row] of [[2, 1], [3, 1], [4, 1], [6, 5]]) {
    assert.equal(await definitionAt(line, choices[line - 1].indexOf('Both') + 1),
      join(cwd, file) + ':' + row + ':' + (choices[row - 1].indexOf('Both') + 1))
  }
  const defaults = [
    '(import std/option :as o)',
    '(type/alias (Maybe A) (o/T A))',
    '(struct (Box A) [(mut item (Maybe A) :default (variant _ None))])',
    '(fn/private (pick B) [(item (Maybe B) :default (variant _ None))] (Maybe B) item)',
    '(fn use [] (o/T i32/T) (pick))',
  ]
  writeFileSync(join(cwd, file), defaults.join('\n'))
  const option = join(repo, 'std/option.dx')
  const optionLines = readFileSync(option, 'utf8').split('\n')
  const optionRow = optionLines.findIndex(line => line.startsWith('(enum (T '))
  const none = option + ':' + (optionRow + 1) + ':' + (optionLines[optionRow].indexOf('None') + 1)
  for (const [line, param] of [[3, 'A'], [4, 'B']]) {
    assert.equal(await typeAt(line, defaults[line - 1].indexOf('_') + 1), `(o/T ${param})`)
    assert.equal(await definitionAt(line, defaults[line - 1].indexOf('None') + 1), none)
    assert.equal(await typeAt(line, defaults[line - 1].indexOf('None') + 1), `(-> (o/T ${param}))`)
  }
  const fields = [
    '(import std/option :as o)',
    '(struct (Entry A) [(mut count i32/T) (item (o/T A) :optional)])',
    '(fn answer [] i32/T',
    '  (let/* [(e (new Entry {item true count 41}))',
    '    (f (with e {count 42}))]',
    '    (do (set e count 1)',
    '      (let {count n} f (+ n (get e count))))))',
    '(fn pun [(item bool/T)] (Entry bool/T)',
    '  (new Entry {count 0 :item}))',
    '(fn fresh [] i32/T',
    '  (let {item value :count} (new Entry {item true count 42}) count))',
  ].join('\n')
  writeFileSync(join(cwd, file), fields)
  for (const [line, column, type] of [
    [2, 25, 'i32/T'], [2, 39, '(o/T A)'], [4, 26, '(o/T bool/T)'],
    [4, 36, 'i32/T'], [5, 17, 'i32/T'], [6, 16, 'i32/T'], [7, 13, 'i32/T'],
    [7, 36, 'i32/T'], [9, 23, 'bool/T'],
    [11, 9, '(o/T bool/T)'], [11, 14, '(o/T bool/T)'], [11, 20, 'i32/T'],
  ]) assert.equal(await typeAt(line, column), type, line + ':' + column)
  // The label in a shorthand denotes the field.
  // Its local binding still owns subsequent references, including a fresh record projected in place.
  for (const [line, column, row, col] of [
    [4, 26, 2, 39], [4, 36, 2, 25], [5, 17, 2, 25], [6, 16, 2, 25],
    [7, 13, 2, 25], [7, 36, 2, 25], [9, 23, 2, 39], [11, 20, 2, 25],
    [11, 61, 11, 20],
  ]) assert.equal(await definitionAt(line, column), join(cwd, file) + ':' + row + ':' + col, line + ':' + column)

  const left = join(cwd, 'left.dx')
  const right = join(cwd, 'right.dx')
  const first = '(struct (T A) [(mut value A) (flag bool/T :default true)])'
  const second = '(struct T [(value i32/T)])'
  writeFileSync(left, first, {flag: 'wx'})
  writeFileSync(right, second, {flag: 'wx'})
  const uses = [
    '(import left :as l)',
    '(import right :as r)',
    '(type/alias Box (l/T i32/T))',
    '(fn read [(a Box) (b r/T)] i32/T',
    '  (+ (get a value) (get b value)))',
    '(fn replace [(a Box) (value i32/T)] Box',
    '  (do (set a value value) (with a {:value})))',
    '(fn make [(value i32/T)] Box (new l/T {flag false value value}))',
    '(fn unpack [(a Box)] i32/T (let {:value} a value))',
  ]
  writeFileSync(join(cwd, file), uses.join('\n'))
  // A type alias is a navigation step.
  // Following its right-hand side reaches the original declaration, including across renamed imports.
  const atName = (line, name) => uses[line - 1].indexOf(name) + 1
  assert.equal(run(0, 'definition', file, '4', String(atName(4, 'Box'))).stdout,
    join(cwd, file) + ':3:' + atName(3, 'Box') + '\n')
  assert.equal(await definitionAt(3, atName(3, 'l/T')), left + ':1:10')
  assert.equal(await definitionAt(4, atName(4, 'r/T')), right + ':1:9')
  assert.equal(await definitionAt(8, atName(8, 'l/T')), left + ':1:10')
  assert.equal(await definitionAt(3, atName(3, 'i32/T')), '')
  const leftField = left + ':1:' + (first.indexOf('value') + 1)
  const rightField = right + ':1:' + (second.indexOf('value') + 1)
  const valueColumns = line => [...uses[line - 1].matchAll(/value/g)].map(match => match.index + 1)
  const target = (line, index) => definitionAt(line, valueColumns(line)[index])
  assert.equal(run(0, 'definition', file, '5', String(valueColumns(5)[1])).stdout, rightField + '\n')
  assert.equal(await target(5, 0), leftField)
  assert.equal(await target(7, 0), leftField)
  assert.equal(await target(7, 1), join(cwd, file) + ':6:' + valueColumns(6)[0])
  assert.equal(await target(7, 2), leftField)
  assert.equal(await target(8, 1), leftField)
  assert.equal(await target(8, 2), join(cwd, file) + ':8:' + valueColumns(8)[0])
  assert.equal(await target(9, 0), leftField)
  assert.equal(await target(9, 1), join(cwd, file) + ':9:' + (valueColumns(9)[0] - 1))
  const annotations = [
    '(import left :as a)',
    '(import right :as b)',
    '(fn (identity Item) [(x Item)] Item x)',
    '(fn wrap [(b b/T)] (a/T b/T)',
    '  (let (box (a/T b/T)) (new a/T {value b})',
    '    ((identity (a/T b/T)) box)))',
  ]
  writeFileSync(join(cwd, file), annotations.join('\n'))
  for (const line of [4, 5, 6]) {
    for (const match of annotations[line - 1].matchAll(/[ab]\/T/g)) {
      assert.equal(await definitionAt(line, match.index + 2), match[0] === 'a/T' ? left + ':1:10' : right + ':1:9')
    }
  }
  assert.equal(await definitionAt(5, annotations[4].lastIndexOf('b') + 1), join(cwd, file) + ':4:12')
  // Identical trait names and signatures still have separate declarations.
  const readTrait = '(trait Read (read [Self] i32/T))'
  writeFileSync(left, readTrait)
  writeFileSync(right, '\n' + readTrait)
  const traits = [
    '(import left :as a)',
    '(import right :as b)',
    '(trait/private Read (read [Self] i32/T) (make [i32/T] Self :static))',
    '(fn/private identity [(x i32/T)] i32/T x)',
    '(impl Read i32/T (read identity) (make identity))',
    '(fn run [] i32/T (method/static Read make i32/T 42))',
    '(fn (combine (T a/Read b/Read)) [(x T)] i32/T',
    '  (+ (method a/Read read x) (method b/Read read x)))',
    '(fn (constant A) [(x A)] i32/T 1)',
    '(trait Fallback (value [Self] i32/T :default constant))',
  ]
  writeFileSync(join(cwd, file), traits.join('\n'))
  const column = (line, name) => traits[line - 1].indexOf(name) + 1
  const localTarget = (line, name) => join(cwd, file) + ':' + line + ':' + column(line, name)
  const follow = (line, name) => definitionAt(line, column(line, name))
  assert.equal(run(0, 'definition', file, '5', String(column(5, 'Read'))).stdout, localTarget(3, 'Read') + '\n')
  assert.equal(await follow(3, 'Self'), localTarget(3, 'Read'))
  assert.equal(await follow(5, 'read'), localTarget(3, 'read'))
  assert.equal(await follow(5, 'identity'), localTarget(4, 'identity'))
  assert.equal(await follow(6, 'Read'), localTarget(3, 'Read'))
  assert.equal(await follow(6, 'make'), localTarget(3, 'make'))
  assert.equal(await follow(10, 'constant'), localTarget(9, 'constant'))
  for (const [name, path, row] of [['a/Read', left, 1], ['b/Read', right, 2]]) {
    assert.equal(await follow(7, name), path + ':' + row + ':8')
    assert.equal(await follow(8, name), path + ':' + row + ':8')
    assert.equal(await definitionAt(8, column(8, name) + name.length + 1), path + ':' + row + ':14')
  }
  // Compare declaration tokens, including a generic head and a sibling alias used before its target.
  // Reuse compiled code while giving each dX lookup a fresh instance and its own grants.
  const command = new WebAssembly.Module(readFileSync(standalone))
  function runLookup(status, input, args, root) {
    const preopens = root ? {'.': root} : {}
    const result = commandResult(command, cwd, args, {input, preopens})
    assert.equal(result.status, status, result.stderr.toString())
    assert.equal((status ? result.stdout : result.stderr).length, 0)
    return (status ? result.stderr : result.stdout).toString().trimEnd()
  }
  const lookup = (status, input, ...args) => runLookup(status, input, args)
  const inline = [
    '(namespace client (import pkg/lib :as x) (fn use [] i32/T (x/id 42)))',
    '(namespace pkg/lib :as m',
    '  (struct/opaque T [(x i32/T)])',
    '  (fn (id A) [(v A)] A v)',
    '  (fn/private hidden [] i32/T 0)',
    '  (fn visible [] i32/T (hidden)))',
    '(fn use [(x m/T)] m/T (m/id x))',
  ]
  const program = inline.join('\r\n')
  const input = join(cwd, 'inline.dx')
  writeFileSync(input, program)
  for (const [line, kind, name, owner] of [
    [1, 'fn', 'x/id', 'client'], [6, 'fn', 'hidden', 'pkg/lib'],
    [7, 'type', 'm/T'], [7, 'fn', 'm/id'],
  ]) {
    const column = inline[line - 1].indexOf(name) + 1
    assert.ok(column > 0)
    const target = await position(input, 'definition', line, column)
    assert.equal(lookup(0, program, ...(owner ? ['--from', owner] : []), kind, name),
      target.replace(input, '<stdin>'))
  }
  assert.equal(lookup(1, program, 'fn', 'm/hidden'), 'private function m/hidden')
  assert.equal(lookup(1, program, 'fn', 'x/id'), 'unknown function x/id')
  assert.equal(lookup(1, '(import other)', 'fn', 'other/id'), 'namespace unavailable in input: other')
  const duplicate = '(fn f [] i32/T 0)\n(fn/private f [] i32/T 1)'
  assert.equal(lookup(1, duplicate, 'fn', 'f'), '<stdin>:2:13: duplicate name f')
  // Grant only the fixture directory.
  // Nested imports still resolve from the entry's directory, not the importing file's directory.
  const project = join(cwd, 'project')
  mkdirSync(join(project, 'src', 'pkg'), {recursive: true})
  const app = join(project, 'src', 'app.dx')
  const leaf = join(project, 'src', 'leaf.dx')
  const branch = join(project, 'src', 'pkg', 'branch.dx')
  const create = (path, source) => writeFileSync(path, source, {flag: 'wx'})
  create(leaf, '; 😀\r\n  (fn (id A) [(v A)] A v)\r\n(fn/private secret [] i32/T 3)')
  create(branch, '(import leaf :as l) (fn go [] i32/T (l/id 42))')
  create(join(project, 'src', 'other.dx'), '(fn (id A) [(v A)] A v)')
  create(app, '(import leaf :as x) (import pkg/branch :as b)\n(fn use [] i32/T (x/id (b/go)))')
  const projectLookup = (status, ...args) => runLookup(status, '', ['--entry', 'src/app.dx', ...args], project)
  // Check both sides of the directory grant with the ordinary Wasmtime host.
  const probe = ['--entry', 'src/app.dx', 'fn', 'x/id']
  const engine = ['run', '-W', 'gc=y,function-references=y,tail-call=y', '-O', projectHeap]
  for (const root of [undefined, project]) {
    const grants = root ? ['--dir', root + '::.'] : []
    const result = spawnSync('wasmtime', [...engine, ...grants, standalone, ...probe], {cwd, encoding: 'utf8'})
    assert.equal(result.status, root ? 0 : 1, result.stderr)
    assert.equal(root ? result.stderr : result.stdout, '')
    assert.equal((root ? result.stdout : result.stderr).trimEnd(), runLookup(result.status, '', probe, root))
  }
  async function checkProject(name) {
    const line = readFileSync(app, 'utf8').split('\n')[1]
    const expected = await position(app, 'definition', 2, line.indexOf(name) + 1)
    assert.ok(expected.startsWith(project + '/'))
    assert.equal(projectLookup(0, 'fn', name), expected.slice(project.length + 1))
  }
  await checkProject('x/id')
  await checkProject('b/go')
  assert.equal(projectLookup(0, '--from', 'pkg/branch', 'fn', 'l/id'), 'src/leaf.dx:2:8')
  writeFileSync(app, '(import leaf :as x)\n(fn use [] i32/T (x/secret))')
  assert.match(run(1, 'definition', '--compiler', standalone, app, '2', '19').stderr, /x\/secret/)
  assert.equal(projectLookup(1, 'fn', 'x/secret'), 'private function x/secret')
  assert.match(lookup(1, '', '--entry', 'src/app.dx', 'fn', 'x/id'), /cannot read file/)
  writeFileSync(app, '(import other :as x) (import pkg/branch :as b)\n(fn use [] i32/T (x/id (b/go)))')
  await checkProject('x/id')
  writeFileSync(leaf, '(import pkg/branch) (fn (id A) [(v A)] A v)')
  await checkProject('b/go')
  writeFileSync(branch, '(import leaf)\n(namespace n (fn inside [] i32/T 7))')
  assert.equal(projectLookup(0, '--from', 'pkg/branch', 'fn', 'n/inside'), 'src/pkg/branch.dx:2:18')
  writeFileSync(branch, '(import leaf)\n(import absent)')
  assert.match(run(1, 'definition', '--compiler', standalone, app, '2', '20').stderr, /absent\.dx/)
  assert.equal(projectLookup(1, 'fn', 'x/id'), 'src/pkg/branch.dx:2:1: src/absent.dx: not found')
  writeFileSync(branch, '(import leaf)\n(')
  assert.match(projectLookup(1, 'fn', 'x/id'), /src\/pkg\/branch.dx:2:1: unclosed delimiter/)
  writeFileSync(branch, Buffer.from([255]))
  assert.match(projectLookup(1, 'fn', 'x/id'), /src\/pkg\/branch.dx: invalid UTF-8 at byte 0/)
  // Standalone checks normally skip qualification.
  // A query on a valid type must still report a later source error exactly as dx check does.
  writeFileSync(join(cwd, file), '(struct T [])\n(fn bad [(x T)] bool/T 42)')
  assert.equal(run(1, 'definition', file, '2', '13').stderr, run(1, 'check', file).stderr)
  writeFileSync(join(cwd, file), source + '\n(fn broken [] bool/T 1)')
  const diagnostic = run(1, 'check', file).stderr
  assert.equal(query(1, 2, 14).stderr, diagnostic)
  assert.equal(run(1, 'definition', file, '4', '13').stderr, diagnostic)
  assert.match(run(1, 'type', 'missing.dx', '1', '1').stderr, /missing.dx/)
  console.log(`Checked ${compared} standalone position queries`)
} finally {
  try { await closeChecker() } finally { rmSync(cwd, {recursive: true, force: true}) }
}
