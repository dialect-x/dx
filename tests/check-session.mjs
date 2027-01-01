import {checkCallbackEdits, checkImportEdits} from './session-edits.mjs'
import {standaloneEditGroups} from './command-group.mjs'
import assert from 'node:assert/strict'
import {execFileSync, spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'

import {commandResult} from './fixture.mjs'
import {sourceDiagnostic, sourceLayout, standard} from '../tools/standalone.mjs'
import {displaySessionReply, protocolLines} from '../tools/standalone-session.mjs'

const {values: options} = parseArgs({options: {
  compiler: {type: 'string'},
  ...Object.fromEntries(['overlay', 'reuse', 'names', 'callbacks', 'calls', 'patterns', 'propagation', 'items', 'suggestions', 'exits', 'growth', 'derivations', 'constructors', 'bindings', 'annotations', 'results', 'project']
    .map(name => [name, {type: 'boolean'}])),
}})
const selected = options.compiler ? ['--compiler', options.compiler] : []
const compiled = options.compiler && new WebAssembly.Module(readFileSync(options.compiler))
const dx = fileURLToPath(new URL('../dx', import.meta.url))
const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'dx check ')))
const file = join(dir, 'main.dx')
const dep = join(dir, 'dep.dx')
function session(args) {
  const proc = spawn(dx, ['check', ...args, '--stdio', file], {stdio: ['pipe', 'pipe', 'inherit']})
  const closed = once(proc, 'close')
  const lines = protocolLines(proc.stdout)
  async function request(command = 'check') {
    proc.stdin.write(command + '\n')
    const {value, done} = await lines.next()
    assert.equal(done, false, 'checker exited before replying')
    return JSON.parse(value)
  }
  return {proc, closed, lines, request}
}
const {proc, closed, lines, request} = session(selected)
const source = '(import dep :as d) (fn run [] i32/T (d/value))'
// Keep the resident checker on the public launcher.
// Each reference invocation starts a fresh compiler instance and shares only compiled code.
function freshCommand(layout, args, input) {
  const preopens = {'.': layout.root, std: standard}
  return commandResult(compiled, dir, ['--std-preopen', '--entry', layout.file, ...args], {input, preopens})
}

async function compare(ok, expected, launch = false) {
  const layout = sourceLayout(file)
  let diagnostic
  if (!compiled || launch || layout.library) {
    const result = spawnSync(dx, ['check', ...selected, file], {encoding: 'utf8'})
    if (result.error) throw result.error
    assert.equal(result.status, ok ? 0 : 1, result.stderr)
    assert.equal(result.stdout, '')
    diagnostic = result.stderr.trimEnd()
  } else {
    const result = freshCommand(layout, ['check'])
    assert.equal(result.status, ok ? 0 : 1, result.stderr.toString())
    // The launcher discards signatures from successful standalone checks.
    if (!ok) assert.equal(result.stdout.length, 0)
    diagnostic = sourceDiagnostic(result.stderr.toString().trimEnd(), layout)
  }
  if (expected) assert.equal(diagnostic, expected)
  if (!ok) assert.ok(diagnostic)
  else assert.equal(diagnostic, '')
  assert.deepEqual(await request(), ok ? {ok} : {ok, diagnostic})
}

function compareLauncher(ok, expected) {
  return compare(ok, expected, true)
}

async function checkOverlay() {
  const disk = '(fn saved [] i32/T 7)'
  const code = '; 🙂 "quoted"\r\n(import dep)\n(fn value [] i32/T (dep/value))'
  const overlay = (text, query = '') => request('check-source ' + JSON.stringify(text) + (query ? ' ' + query : ''))
  const ok = {ok: true}
  // Both the request source and the returned rename can contain Unicode separators.
  const marked = '; L\u2028P\u2029🙂\n(fn run [(x i32/T)] i32/T x)'
  const rename = 'rename --select (inside (form x) (atom x)) amount'
  const renamed = {ok: true, source: marked.replaceAll('x', 'amount')}
  writeFileSync(file, marked)
  assert.deepEqual(freshReplies([rename, 'check', 'check-source ' + JSON.stringify(marked) + ' ' + rename, 'check'],
    {launcher: true}), [renamed, ok, renamed, ok])
  writeFileSync(file, disk)
  writeFileSync(dep, '(export/fn value [] i32/T 42)')
  assert.deepEqual(await request(), ok)
  const invalid = await request('unknown')
  assert.equal(invalid.ok, false)
  for (const line of ['build', 'module', 'eval "42"', 'type --offset -0', 'type --offsets 1 2147483648',
    'definition 0 1', 'references --offsets 0 1', 'type --sexp --offsets 0 1', 'type --sexp --select']) {
    assert.deepEqual(await request(line), invalid, line)
  }
  assert.deepEqual(await request('type\t--offset 4'), {ok: true, type: '(-> i32/T)'})
  assert.deepEqual(await request('type --select  '), {ok: false, diagnostic: 'Expected one selector'})
  assert.deepEqual(await request('type --with-definition  --select\t(atom saved)'),
    await request('type --with-definition --select (atom saved)'))
  assert.deepEqual(await overlay(code), ok)
  assert.deepEqual(await overlay(code), ok)
  const names = '; 🙂\r\n(fn a [] i32/T 7) (fn (keep A) [(x A)] A x)'
  const inspect = 'type --with-definition --select (name (form fn))'
  assert.deepEqual(await overlay(names, inspect), {ok: true, matches: [
    {start: 10, end: 11, type: '(-> i32/T)', definition: file + ':2:5'},
    {start: 29, end: 33, type: '(-> A A)', definition: file + ':2:24'},
  ]})
  assert.deepEqual(await request(inspect), {ok: true, matches: [
    {start: 4, end: 9, type: '(-> i32/T)', definition: file + ':1:5'},
  ]})
  const bad = await overlay(code.replace('i32/T', 'i64/T'))
  assert.equal(bad.ok, false)
  assert.ok(bad.diagnostic.startsWith(file + ':3:'), bad.diagnostic)
  assert.match(bad.diagnostic, /expects i64\/T, got i32\/T/)
  assert.deepEqual(await overlay(code), ok)
  writeFileSync(dep, '(export/fn value [] bool/T true)')
  assert.equal((await overlay(code)).ok, false)
  assert.deepEqual(await request(), ok)
  assert.equal((await overlay(code)).ok, false)
  rmSync(dep)
  assert.match((await overlay(code)).diagnostic, /dep\.dx: not found/)
  assert.deepEqual(await overlay(disk), ok)
  writeFileSync(dep, '(export/fn value [] i32/T 43)', {flag: 'wx'})
  assert.deepEqual(await overlay(code), ok)
  for (const invalid of ['null', '"unterminated']) {
    assert.deepEqual(await request('check-source ' + invalid),
      {ok: false, diagnostic: 'expected a JSON string containing the entry source'})
  }
  for (const unsupported of ['false', 'build', 'module', 'eval "1"', 'check-source "nested"']) {
    assert.deepEqual(await overlay(code, unsupported),
      {ok: false, diagnostic: 'expected a checker query after the entry source'})
  }
  const offset = code.indexOf('dep/value')
  const formsQuery = 'type --sexp --with-definition --select (atom dep/value)'
  const queries = ['check', 'type 3 5', 'definition --offset ' + offset,
    'type --offsets 0 ' + offset, 'definition --select (atom value)',
    'type --with-definition --select (atom dep/value)',
    'type --with-definition --offsets ' + offset + ' 0 ' + offset,
    'references --select (atom value)', 'effects value', 'bindings', 'calls --bindings',
    'type --sexp --select (atom dep/value)', formsQuery]
  async function compareRevision(text) {
    writeFileSync(file, text)
    const expected = freshReplies(queries, {launcher: true})
    writeFileSync(file, disk)
    for (const i of [...queries.keys(), ...Array.from(queries.keys()).reverse()]) {
      assert.deepEqual(await overlay(text, queries[i]), expected[i], queries[i])
    }
    assert.equal(readFileSync(file, 'utf8'), disk)
    return expected
  }
  const answers = await compareRevision(code)
  assert.deepEqual(answers[5].matches, [{start: offset, end: offset + 9, type: '(-> i32/T)', definition: dep + ':1:12'}])
  const forms = line => ({ok: true, forms: '(type "dep/value" (span ' + offset + ' ' + (offset + 9) +
    ') :type (-> i32/T) :result i32/T :definition ' + JSON.stringify(dep + ':' + line + ':12') + ')'})
  assert.deepEqual(answers.at(-1), forms(1))
  assert.deepEqual(await request(formsQuery), {ok: true, forms: ''})
  assert.equal((await overlay(code, 'type --sexp --select (form fn)')).ok, false)
  assert.deepEqual(await overlay(code, formsQuery), forms(1))
  assert.equal((await overlay(code, 'type --with-definition --offsets 99999')).ok, false)
  assert.deepEqual(await overlay(code, queries[5]), answers[5])
  assert.deepEqual(await request(queries[5]), {ok: true, matches: []})
  writeFileSync(dep, '\n(export/fn value [] i32/T 43)')
  assert.equal((await overlay(code, queries[5])).matches[0].definition, dep + ':2:12')
  assert.deepEqual(await overlay(code, formsQuery), forms(2))
  writeFileSync(dep, '(export/fn value [] bool/T true)')
  const changed = await compareRevision(code.replace('i32/T', 'bool/T'))
  assert.equal(changed[5].matches[0].type, '(-> bool/T)')
  assert.match(changed.at(-1).forms, /:result bool\/T/)
  assert.deepEqual(await overlay(code, queries[5]), await overlay(code))
  writeFileSync(dep, '(export/fn value [] i32/T 43)')
  assert.equal((await overlay('(')).ok, false)
  assert.deepEqual(await overlay(code), ok)
  assert.deepEqual(await request('type 1 5'), {ok: true, type: '(-> i32/T)'})
  assert.equal(readFileSync(file, 'utf8'), disk)
  writeFileSync(file, '(')
  assert.deepEqual(await overlay(code), ok)
  assert.equal((await request()).ok, false)
  assert.deepEqual(await overlay(code), ok)
  assert.equal(readFileSync(file, 'utf8'), '(')

  const draft = '; 🙂 x\r\n(import dep)\r\n(fn f [(x i32/T)] i32/T (let y (dep/value) (+ x y)))'
  const preview = draft.replace('[(x ', '[(amount ').replace('(+ x ', '(+ amount ')
  writeFileSync(file, draft)
  const cases = [
    ['3', '9', 'amount'],
    ['--offset', String(draft.indexOf('x y')), 'amount'],
    ['--select', '(inside (form +)  (atom x))', 'amount'],
    ['3', '9', 'y'],
    ['--select', '(atom x)', 'amount'],
  ].map(args => {
    const fresh = spawnSync(dx, ['rename', ...selected, file, ...args], {encoding: 'utf8'})
    assert.equal(fresh.status, args[2] === 'y' || args[1] === '(atom x)' ? 1 : 0, fresh.stderr)
    if (fresh.status === 0) assert.equal(fresh.stdout, preview)
    else assert.match(fresh.stderr, /would change the binding|exactly one/)
    return ['rename ' + args.join(' '), fresh.status === 0 ? {ok: true, source: preview}
      : {ok: false, diagnostic: fresh.stderr.trimEnd()}]
  })
  // Prime a checked pass before trying different edits against the same function.
  assert.deepEqual(await request(), ok)
  const changeImport = '(replace (atom dep) other) (replace (atom dep/value) other/value)'
  const other = join(dir, 'other.dx')
  writeFileSync(other, '(export/fn value [] i32/T 10)', {flag: 'wx'})
  for (const [clauses, status] of [
    ['(replace (atom x) amount) (replace (atom y) x)', 0],
    [changeImport, 0],
    ['(replace (name (form fn f)) compute)', 0],
    ['(rewrite (form +) (* 2 (:use)))', 0],
    ['(splice (form fn f) [(:use) (fn run [] i32/T (f 42))] :expect 1)', 0],
    ['(splice (form fn f) [(:use) (fn run [] bool/T (f 42))])', 2],
    ['(rewrite (form +) (:use 1))', 0],
    ['(rewrite (form +) (- (:use 2) (:use 1)))', 0],
    ['(rewrite (form +) (- (:use 1 .. -1)))', 0],
    ['(rewrite (form +) (- (:use 2 .. 1)))', 2],
    ['(rewrite (form +) (- (:use 1) (:use 3)))', 2],
    ['(rewrite (form +) (= 0 (:use)))', 2],
    ['(rewrite (form +) (:use 3))', 2],
    ['(replace (atom dep/value) missing)', 2],
    ['(replace (form +) true)', 2],
    ['(replace (form +) 0) (replace (atom x) amount)', 2],
    ['(replace (atom absent) 0)', 1],
    ['(remove (form import)) (replace (form dep/value) 42)', 0],
    ['(remove (form fn f))', 0],
    ['(remove (form import))', 2],
    ['(remove (form +)) (replace (atom x) amount)', 2],
    ['(remove (form absent))', 1],
  ]) {
    const fresh = spawnSync(dx, ['select', ...selected, '--source', '--check', '(patch ' + clauses + ')', file],
      {encoding: 'utf8'})
    assert.equal(fresh.status, status, fresh.stderr || clauses)
    const query = 'patch ' + clauses
    const reply = await request(query)
    if (status === 0) assert.deepEqual(reply, {ok: true, source: fresh.stdout})
    else {
      assert.equal(fresh.stdout, '')
      assert.deepEqual(Object.keys(reply).sort(), ['diagnostic', 'ok'])
      assert.equal(reply.ok, false)
      if (status === 1) assert.equal(reply.diagnostic, 'patch matched no forms')
    }
    cases.push([query, reply])
  }
  for (const [query, expected] of cases) assert.deepEqual(await request(query), expected)
  assert.equal(readFileSync(file, 'utf8'), draft)
  writeFileSync(file, disk)
  assert.deepEqual(await overlay(draft), ok)
  for (const [query, expected] of cases) assert.deepEqual(await overlay(draft, query), expected)
  const subtraction = draft.replace('(+ x y)', '(- x y)')
  assert.deepEqual(await overlay(subtraction), ok)
  for (const op of ['*', '+', '*']) {
    assert.deepEqual(await overlay(subtraction, 'patch (replace (atom -) ' + op + ')'),
      {ok: true, source: subtraction.replace('(- x y)', '(' + op + ' x y)')})
    const invalid = await overlay(subtraction, 'patch (replace (form -) false)')
    assert.equal(invalid.ok, false)
    assert.match(invalid.diagnostic, /expects i32\/T, got bool\/T/)
    assert.deepEqual(await overlay(subtraction), ok)
  }
  assert.deepEqual(await overlay(draft, cases[0][0]), cases[0][1])
  const patch = 'patch ' + changeImport
  const missed = await overlay(draft, 'patch (remove (atom absent) :expect 1)')
  assert.equal(missed.ok, false)
  assert.match(missed.diagnostic, /edit 1 expected 1 match, found 0/)
  assert.deepEqual(await overlay(draft, 'patch (replace (atom dep) dep :expect 1)'), {ok: true, source: draft})
  const revised = {ok: true, source: draft.replaceAll('dep', 'other')}
  assert.deepEqual(await overlay(draft, patch), revised)
  writeFileSync(other, '(export/fn value [] bool/T false)')
  assert.equal((await overlay(draft, patch)).ok, false)
  rmSync(other)
  assert.match((await overlay(draft, patch)).diagnostic, /other\.dx: not found/)
  writeFileSync(other, '(export/fn value [] i32/T 11)', {flag: 'wx'})
  assert.deepEqual(await overlay(draft, patch), revised)
  // The same request becomes cacheable when the original graph starts watching other.
  writeFileSync(dep, '(import other) (export/fn value [] i32/T (other/value))')
  assert.deepEqual(await overlay(draft, patch), revised)
  assert.deepEqual(await overlay(draft, patch), revised)
  writeFileSync(other, '(export/fn value [] bool/T false)')
  assert.equal((await overlay(draft, patch)).ok, false)
  writeFileSync(other, '(export/fn value [] i32/T 12)')
  assert.deepEqual(await overlay(draft, patch), revised)
  // Removing the transitive edge must also remove coverage for the preview.
  writeFileSync(dep, '(export/fn value [] i32/T 43)')
  assert.deepEqual(await overlay(draft, patch), revised)
  rmSync(other)
  assert.match((await overlay(draft, patch)).diagnostic, /other\.dx: not found/)
  assert.deepEqual(await overlay(draft, 'type 3 9'), {ok: true, type: 'i32/T'})
  writeFileSync(dep, '(export/fn value [] bool/T true)')
  assert.equal((await overlay(draft, cases[0][0])).ok, false)
  writeFileSync(dep, '(export/fn value [] i32/T 0)')
  assert.deepEqual(await overlay(draft, cases[0][0]), cases[0][1])
  assert.equal((await request(cases[0][0])).ok, false)
  assert.equal(readFileSync(file, 'utf8'), disk)
}

async function checkNameSuggestions() {
  writeFileSync(file, source)
  for (const [bindings, expected] of [
    ['(count 1)', "unbound name 'coust'. Did you mean 'count'?"],
    ['(count 1) (court 2)', "unbound name 'coust'"],
    ['(court 2)', "unbound name 'coust'. Did you mean 'court'?"],
    ['(coust 3)', null],
    ['(other 4)', "unbound name 'coust'"],
  ]) {
    writeFileSync(dep, `(export/fn value [] i32/T\n  (let/* [${bindings}]\n    coust))`)
    await compare(expected === null)
    if (expected) assert.equal((await request()).diagnostic, `${dep}:3:5: ${expected}`)
  }
  // Only the dependency changes.
  // The spelling and the receiver type stay fixed.
  writeFileSync(file, '(import dep :as d)\n(fn change [(box (d/Box i32/T))] unit/T\n  (set box coust 1))')
  const missing = `${file}:3:12: record '(d/Box i32/T)' has no field 'coust'`
  for (const [fields, expected] of [
    ['(mut count A) (court A)', missing + ". Did you mean 'count'?"],
    ['(mut count A) (mut court A)', missing],
    ['(count A) (mut court A)', missing + ". Did you mean 'court'?"],
    ['(count A) (court A)', missing],
    ['(mut coust A)', null],
  ]) {
    writeFileSync(dep, `(export/struct (Box A) [${fields}])`)
    await compare(expected === null)
    if (expected) assert.equal((await request()).diagnostic, expected)
  }
  writeFileSync(file, '(import dep :as d)\n(fn read [(v (d/T i32/T))] i32/T\n  (match v ((Coust x) x) (_ 0)))')
  const unknown = `${file}:3:14: unknown case 'Coust' for (d/T i32/T)`
  for (const [cases, expected] of [
    ['(Count A)', unknown + ". Did you mean 'Count'?"],
    ['(Count A) (Court A)', unknown],
    ['(Court A)', unknown + ". Did you mean 'Court'?"],
    ['(Coust A)', null],
    ['(Other A)', unknown],
  ]) {
    writeFileSync(dep, `(export/enum (T A) (Empty) ${cases})`)
    await compare(expected === null)
    assert.deepEqual(await request('type 3 14'), expected
      ? {ok: false, diagnostic: expected}
      : {ok: true, type: '(-> i32/T (d/T i32/T))'})
  }
  {
    const call = '(fn main [] i32/T (dep/value))'
    const column = call.indexOf('dep/value') + 1
    const missing = `${file}:2:${column}: unbound name 'dep/value'`
    const hint = missing + ". Did you mean 'd/value'?"
    writeFileSync(file, '(import dep :as d)\n' + call)
    for (const [declaration, diagnostic] of [
      ['(export/fn value [] i32/T 42)', hint],
      ['(fn value [] i32/T 42)', missing],
      ['(global value i32/T 42)', missing],
      ['(export/fn value [] i32/T 42)', hint],
    ]) {
      writeFileSync(dep, declaration)
      assert.deepEqual(await request(), {ok: false, diagnostic})
    }
    writeFileSync(file, '(import dep :as d)\n' + call.replace('dep/value', 'd/value'))
    assert.deepEqual(await request(), {ok: true})
    assert.deepEqual(await request('definition 2 ' + column), {ok: true, definition: dep + ':1:12'})
  }
}
// Compare both arm orders while the parameter, result or body changes.
// Keep the combinatorial pass resident so it does not launch a fresh compiler per case.
async function checkBranchPairs() {
  // Classify the sibling independently of arm order and the choice operator.
  // A trap can inhabit any result and an invalid body fits none of them.
  const callbacks = [
    ['i32', 'x'], ['bool', 'false'], ['bool', '(return true)'],
    ['never', '(trap)'], ['never', '(return (trap))'],
    ['array', '(array/literal _)'], ['array', '(array/literal _ x)'], ['array', '(return (array/literal _ x))'],
    ['invalid', '(let y (array/literal _) x)'], ['invalid', '(+ x false)'], ['function', '(lambda [] x)'],
    ['invalid', '(if true x false)'], ['i32', '(if true (return x) (trap))'],
    ['bool', 'bool/T false'], ['bool', '_ false'], ['bool', 'false', '(x _)'],
    ['bool', 'false', '(x i32/T)'], ['invalid', 'x', '(x bool/T)'],
  ]
  const accepted = new Set()
  let checks = 0
  for (const [result, body] of [['i32', 'n'], ['bool', 'true'], ['array', '(array/literal _ n)'], ['function', '(lambda [] n)']]) {
    const known = `(lambda [(n i32/T)] ${body})`
    for (const [kind, expression, input = 'x'] of callbacks) {
      const other = `(lambda [${input}] ${expression})`
      for (const [a, b] of [[known, other], [other, known]]) {
        for (const choice of [`(if flag ${a} ${b})`, `(match flag (true ${a}) (_ ${b}))`, `(select ${a} ${b} flag)`]) {
          writeFileSync(file, `(fn test [(flag bool/T)] unit/T (let f ${choice} ()))`)
          const reply = await request()
          assert.equal(reply.ok, kind === 'never' || kind === result, choice)
          if (reply.ok) accepted.add(choice)
          checks++
        }
      }
    }
  }
  // Learn x from the annotated sibling before reporting the missing error type.
  // Repair and undo in the same session to catch stale result or parameter evidence.
  for (const reverse of [false, true]) {
    for (const choose of [
      (a, b) => `(if flag ${a} ${b})`,
      (a, b) => `(match flag (true ${a}) (_ ${b}))`,
      (a, b) => `(select ${a} ${b} flag)`,
    ]) {
      // Either callback may own the explicit return and the written enum name.
      for (const typed of [false, true]) {
        const arms = typed
          ? ['(lambda [x] (variant _ Err false))', '(lambda [(n i32/T)] (return (variant result/T Ok n)))']
          : ['(lambda [x] (return (variant result/T Ok x)))', '(lambda [(n i32/T)] (variant _ Err false))']
        const choice = reverse ? choose(arms[1], arms[0]) : choose(...arms)
        const line = `(fn test [(flag bool/T)] unit/T (let f ${choice} ()))`
        writeFileSync(file, '(import std/result)\n' + line)
        assert.deepEqual(await request(), {ok: true}, line)
        accepted.add(choice)
        assert.deepEqual(await request('type 2 ' + (line.indexOf('f (') + 1)),
          {ok: true, type: '(-> i32/T (result/T i32/T bool/T))'})
        checks++
      }
      for (const payload of ['Ok n', 'Err false', 'Ok n', 'Err n']) {
        const arms = ['(lambda [x] (variant result/T Ok x))', `(lambda [(n i32/T)] (variant result/T ${payload}))`]
        const choice = reverse ? choose(arms[1], arms[0]) : choose(...arms)
        const line = `(fn test [(flag bool/T)] unit/T (let f ${choice} ()))`
        writeFileSync(file, '(import std/result)\n' + line)
        const expected = payload === 'Ok n'
          ? {ok: false, diagnostic: `${file}:2:${line.indexOf('result/T') + 1}: cannot infer type argument 'E' for 'result/T'`}
          : {ok: true}
        assert.deepEqual(await request(), expected, line)
        if (expected.ok) {
          accepted.add(choice)
          const error = payload === 'Err false' ? 'bool/T' : 'i32/T'
          assert.deepEqual(await request('type 2 ' + (line.indexOf('f (') + 1)),
            {ok: true, type: `(-> i32/T (result/T i32/T ${error}))`})
          assert.deepEqual(await request('type 2 ' + (line.indexOf('x]') + 1)), {ok: true, type: 'i32/T'})
        }
        checks++
      }
    }
  }
  // Keep both arms reachable and validate their emitted Wasm together in one build.
  // A successful check alone cannot detect a missing unreachable instruction.
  const functions = Array.from(accepted, (choice, i) =>
    `(fn case${i} [(flag bool/T)] unit/T (let f ${choice} (do (f 42) ())))\n(export "case${i}" case${i})`)
  writeFileSync(file, ['(import std/result)', ...functions, '(fn main [] unit/T ())'].join('\n'))
  const output = join(dir, 'callbacks.wasm')
  const built = spawnSync(dx, ['build', ...selected, file, '-o', output])
  if (built.error) throw built.error
  assert.equal(built.status, 0, built.stderr.toString())
  const module = new WebAssembly.Module(readFileSync(output))
  const names = new Set(WebAssembly.Module.exports(module).filter(item => item.kind === 'function').map(item => item.name))
  for (let i = 0; i < accepted.size; i++) assert.ok(names.has(`case${i}`))
  console.log(`Validated ${accepted.size} callback choices in one Wasm module`)
  console.log(`Checked ${checks} callback branches`)
}

async function checkExits() {
  {
    // Rechecking the entire prefix at each level makes either order exponential.
    for (const [exit, tail] of [['None', 'Some 42'], ['Some 42', 'None']]) {
      let prefix = '0'
      for (let i = 0; i < 24; i++) {
        prefix = `(let row (block :out (do ${prefix} (if b (leave :out (variant Opt ${exit})) (variant Opt ${tail})))) 1)`
      }
      writeFileSync(file, `(enum (Opt A) (None) (Some A)) (fn run [(b bool/T)] i32/T ${prefix})`)
      assert.deepEqual(await request(), {ok: true})
    }
  }
  await checkBranchPairs()
  {
    const raised = ['(import std/result :as r)', '(import std/option :as o)',
      '(fn run [] unit/T',
      '  (let f (lambda [(n i32/T)]',
      '      (if (= n 0) (raise (variant o/T None))',
      '        (if (< n 0) (raise (variant o/T Some 9)) (variant r/T Ok n))))',
      '    ()))'].join('\n')
    for (const [payload, item] of [['Some 9', 'i32/T'], ['None', null], ['Some true', 'bool/T']]) {
      writeFileSync(file, raised.replace('Some 9', payload))
      await compare(item !== null)
      if (item === null) {
        assert.equal((await request()).diagnostic, `${file}:5:35: cannot infer type argument 'Item' for 'o/T'`)
      } else {
        assert.deepEqual(await request('type 4 8'),
          {ok: true, type: `(-> i32/T (r/T i32/T (o/T ${item})))`})
      }
    }
    // An omitted owner needs context before it can explain a missing result argument.
    const item = "cannot infer type argument 'Item' for 'o/T'"
    const error = "cannot infer type argument 'E' for 'r/T'"
    for (const [first, second, tail, message] of [
      ['_ None', '|o/T None', '(variant r/T Ok n)', item],
      ['_ None', '_ None', '(variant |r/T Ok n)', error],
      ['(o/T |_) None', 'o/T None', '(return (variant r/T Ok n))', item],
      ['|o/T None', 'o/T None', '(variant r/T Ok (variant o/T None))', item],
      // Retrying the body must keep n in scope while the success type is still open.
      ['o/T None', 'o/T Some 2', '(variant r/T Ok (variant |o/T None))', item],
      ['o/T None', 'o/T Some 2', '(variant r/T Ok (variant o/T Some n))', null],
      ['o/T None', 'o/T None', '(variant (r/T i32/T (o/T bool/T)) Ok n)', null],
    ]) {
      const source = raised.replace('o/T None', first).replace('o/T Some 9', second).replace('(variant r/T Ok n)', tail)
      writeFileSync(file, source.replace('|', ''))
      await compare(!message)
      if (message) {
        const lines = source.slice(0, source.indexOf('|')).split('\n')
        assert.equal((await request()).diagnostic, `${file}:${lines.length}:${lines.at(-1).length + 1}: ${message}`)
      } else {
        const result = tail.includes('Some n') ? '(r/T (o/T i32/T) (o/T i32/T))' : '(r/T i32/T (o/T bool/T))'
        assert.deepEqual(await request('type 4 8'), {ok: true, type: `(-> i32/T ${result})`})
      }
    }
  }
  const prefixChoice = '(fn run [(flag bool/T)] unit/T\n  (let step '
  const known = '(lambda [(n i32/T)] n)'
  for (const [choice, message] of [
    [`(if flag (lambda [x] (return false)) |${known})`, "argument 3 of 'if' expects (-> i32/T bool/T), got (-> i32/T i32/T)"],
    [`(match flag (true ${known}) (_ |(lambda [x] false)))`, 'match arm 2 expects (-> i32/T i32/T), got (-> i32/T bool/T)'],
    [`(if flag (lambda [x] i32/T |false) ${known})`, 'lambda result expects i32/T, got bool/T'],
    [`(if flag ${known} (lambda [x] (return (|array/literal _ x))))`, 'expected i32/T, got an array literal'],
    [`(select ${known} (lambda [x] (return |false)) flag)`, 'lambda result expects i32/T, got bool/T'],
    ['(if flag (lambda [x] (array/T |_) (array/literal _)) (lambda [(n i32/T)] (array/literal _ n)))', null],
    [`(if flag ${known} (lambda [x] |_ (trap)))`, null],
  ]) {
    const marked = prefixChoice + choice + ' ()))'
    const column = marked.split('\n')[1].indexOf('|') + 1
    writeFileSync(file, marked.replace('|', ''))
    await compare(!message)
    if (message) assert.equal((await request()).diagnostic, `${file}:2:${column}: ${message}`)
    else assert.deepEqual(await request('type 2 ' + column), {ok: true, type: 'i32/T'})
  }
  const trap = '(fn run [] unit/T (let f (lambda []\n  (trap)) ()))'
  writeFileSync(file, trap)
  await compare(false)
  assert.equal((await request()).diagnostic,
    `${file}:2:3: cannot infer the lambda result type. Write the result type between the parameter list and the body`)
  writeFileSync(file, trap.replace('[]\n', '[] i32/T\n'))
  await compare(true)
  writeFileSync(file, '(fn run [] (-> i32/T) (lambda [] (trap)))')
  await compare(true)
  // The inner parameter, result and body can each lack evidence independently.
  // Repairing one must expose the next without moving the diagnostic to the outer hole.
  const output = 'cannot infer the lambda result type. Write the result type between the parameter list and the body'
  const input = "cannot infer '_' in lambda parameter type. Replace it with an explicit type"
  const prefix = '(import std/result)\n(fn run [] unit/T (let outer (lambda [] _\n'
  for (const [inner, message] of [
    ['(lambda [(x |_)] _ (trap))', input],
    ['(lambda [(x i32/T)] |_ (trap))', output],
    ['(lambda [(x i32/T)] |_ x)', null],
    ['(lambda [] (array/T |_) (array/literal _))', output],
    ['(lambda [] _ (let xs (array/literal |_) 42))', "cannot infer array element type, replace '_' with an element type"],
    ['(lambda [] (result/T _ |_) (variant _ Ok 42))', output],
    ['(lambda [] (result/T |bool/T _) (variant _ Ok 42))', 'expected bool/T in type argument, got i32/T'],
    ['(lambda [] (result/T |_ _) (variant _ Err false))', output],
    ['(lambda [] (result/T |_ bool/T) (variant _ Ok 42))', null],
  ]) {
    const column = inner.indexOf('|') + 3
    writeFileSync(file, prefix + '  ' + inner.replace('|', '') + ') ()))')
    await compare(!message)
    if (message) assert.equal((await request()).diagnostic, `${file}:3:${column}: ${message}`)
    else assert.deepEqual(await request('type 3 ' + column), {ok: true, type: 'i32/T'})
  }
  for (const [expression, message] of [
    ['(apply (as (-> |_ unit/T) (lambda [x] ())) (trap))', "cannot infer '_' in type ascription"],
    ['(let (show (-> |_ unit/T)) (lambda [x] ()) (apply show (trap)))', "cannot infer '_' in the type of local 'show'"],
    ['(apply (lambda [(_ (option/T |_))] ()) (variant _ None))', input],
    ['(lambda [|[a b]] ())', "cannot infer the type of lambda pair parameter. Add an annotation such as '([a b] (pair/T i32/T i32/T))'"],
    ['(lambda [|{:x :y}] ())', "cannot infer the type of lambda record parameter. Add an annotation such as '({:x :y} Point)'"],
  ]) {
    const line = '  (do ' + expression + ' ()))'
    writeFileSync(file, '(import std/option)\n(fn run [] unit/T\n' + line.replace('|', ''))
    await compare(false)
    assert.equal((await request()).diagnostic, `${file}:3:${line.indexOf('|') + 1}: ${message}`)
  }
  // A delayed binding precedes the empty collection even though it is the second argument.
  // Moving the callback inline reverses the source order of the two unanswered questions.
  const map = '(import std/array)\n(fn run [] (array/T bool/T)\n'
  for (const [body, message] of [
    ['(let step (lambda [|x] true) (array/map (array/literal _) step))',
      "cannot infer the type of lambda parameter 'x'. Add an annotation such as '(x i32/T)'"],
    ['(array/map (array/literal |_) (lambda [x] true))',
      "cannot infer array element type, replace '_' with an element type"],
  ]) {
    writeFileSync(file, map + '  ' + body.replace('|', '') + ')')
    await compare(false)
    assert.equal((await request()).diagnostic, `${file}:3:${body.indexOf('|') + 3}: ${message}`)
    writeFileSync(file, map + '  ' + body.replace('|', '').replace('literal _', 'literal bool/T') + ')')
    await compare(true)
  }
}
async function checkCallbacks() {
  await checkCallbackEdits(file, dep, compare, request)
  // Force a second lookup in the same chain.
  // The indexed receiver must follow annotation edits and hide the unchanged top-level declaration.
  for (const input of ['bool/T', 'text/T', null, 'i32/T']) {
    writeFileSync(file, `(fn invoke [(f (-> i32/T i32/T))] i32/T (f 41))
(fn answer [] i32/T
  (let/* [(first (lambda [x] x))
    (step (lambda [n] 42))
    (invoke (lambda [(f ${input ? `(-> ${input} i32/T)` : 'i32/T'})] 42))]
    (do (first false) (invoke step))))`)
    await compareLauncher(input !== null)
    if (input) {
      assert.deepEqual(await request('type 4 6'), {ok: true, type: `(-> ${input} i32/T)`})
    } else {
      assert.match((await request()).diagnostic, /cannot infer the type of lambda parameter 'n'/)
    }
  }
  // Only the imported receiver changes.
  // Removing its callback parameter must not leave the previous callback input in the resident session.
  {
    writeFileSync(file, `(import dep :as d)
(fn answer [] i32/T
  (let/* [(step (lambda [n] 42))
    (other (lambda [m] 42))
    (run (lambda [] (d/invoke step)))]
    (do (run) (d/invoke :f other))))`)
    for (const [type, value] of [['i32/T', '41'], ['bool/T', 'false'], [null, null], ['text/T', '"ok"']]) {
      writeFileSync(dep, type
        ? `(export/fn invoke [(f (-> ${type} i32/T))] i32/T (f ${value}))`
        : '(export/fn invoke [(f i32/T)] i32/T f)')
      await compare(type !== null)
      if (type) {
        for (const position of ['3 12', '4 6']) {
          assert.deepEqual(await request('type ' + position), {ok: true, type: `(-> ${type} i32/T)`})
        }
      } else {
        assert.match((await request()).diagnostic, /cannot infer the type of lambda parameter 'n'/)
      }
    }
  }
  // Edit both arms under a local call, including an invalid intermediate state.
  for (const [left, right, input] of [['41', '42', 'i32/T'], ['41', 'false', null], ['(do () 41)', 'false', null], ['(do () true)', 'false', 'bool/T']]) {
    writeFileSync(file, `(fn answer [(flag bool/T)] i32/T
  (let keep (lambda [n] 42)
    (+ 0 (apply keep (if flag ${left} ${right})))))`)
    await compare(input !== null)
    if (input) {
      assert.deepEqual(await request('type 2 8'), {ok: true, type: `(-> ${input} i32/T)`})
    } else {
      assert.equal((await request()).diagnostic,
        `${file}:3:${32 + left.length}: argument 3 of 'if' expects i32/T, got bool/T`)
    }
  }
  // A qualified built-in can become a user function after an import edit.
  {
    const entry = '(fn answer [] i32/T\n  (let keep (lambda [x] 42) (do () (keep (i64/+ 1 2)))))'
    writeFileSync(dep, '(export/fn + [(x i32/T) (y i32/T)] bool/T (< x y))')
    const builtin = entry.replace('1 2', '(i64/literal "1") (i64/literal "2")')
    for (const [program, input] of [
      [builtin, 'i64/T'], ['(import dep :as i64) ' + entry, 'bool/T'],
      [entry, null], [builtin, 'i64/T'],
    ]) {
      writeFileSync(file, program)
      await compare(input !== null)
      if (input) {
        assert.deepEqual(await request('type 2 8'), {ok: true, type: `(-> ${input} i32/T)`})
      } else {
        assert.match((await request()).diagnostic, /argument 1 of 'i64\/\+' expects i64\/T, got i32\/T/)
      }
    }
  }
  // Editing one generic call must not change its sibling's substitution.
  for (const [arg, type] of [['true', 'bool/T'], ['"dx"', 'text/T'], ['same', null], ['41', 'i32/T']]) {
    writeFileSync(file, `(fn (through A B) [(f (-> A B)) (x A)] B (f x))
(fn answer [] i32/T
  (let/* [(first (lambda [v] v))
    (same (lambda [n] n))
    (pick (lambda [ok] (if ok 42 0)))]
    (do (through first 1) (through :x ${arg} :f same) (through pick true))))`)
    await compare(type !== null)
    if (type) {
      assert.deepEqual(await request('type 4 6'), {ok: true, type: `(-> ${type} ${type})`})
      assert.deepEqual(await request('type 5 6'), {ok: true, type: '(-> bool/T i32/T)'})
    } else {
      assert.match((await request()).diagnostic, /cannot infer the type of lambda parameter 'n'/)
    }
  }
  // Drop all independent evidence, then restore it with a different input.
  for (const [arg, type] of [['41', 'i32/T'], ['step', null], ['true', 'bool/T']]) {
    writeFileSync(file, `(fn answer [] i32/T
  (let step (lambda [n] 42)
    (let run (lambda [] (apply step ${arg})) (run))))`)
    await compare(type !== null)
    if (type) {
      assert.deepEqual(await request('type 2 8'), {ok: true, type: `(-> ${type} i32/T)`})
    } else {
      assert.match((await request()).diagnostic, /cannot infer the type of lambda parameter 'n'/)
    }
  }
  // Only the nested body changes the inferred type of the captured function.
  for (const [first, last, type] of [['1', '2', 'i32/T'], ['1', 'false', null], ['true', 'false', 'bool/T']]) {
    writeFileSync(file, `(fn answer [] unit/T
  (let step (lambda [n] (do n))
    (let run (lambda [] (do (step ${first})
      (apply step ${last}))) (do (run) ()))))`)
    await compare(type !== null)
    if (type) {
      assert.deepEqual(await request('type 2 8'), {ok: true, type: `(-> ${type} ${type})`})
    } else {
      assert.match((await request()).diagnostic, /:4:19: .*i32\/T.*bool\/T/)
    }
  }
  await checkBindings()
  await checkConstructors()
  await checkNestedCallbacks()
}

// The standalone checker can infer from a later local even when it hides a generic declaration.
// Query both the callback parameter and its source after each rename.
async function checkShadowedInput() {
  const through = '(fn (through A B) [(step (-> A B)) (value A)] B (step value))'
  for (const [declaration, params, args, column] of [
    ['(fn sample [] i32/T 1)', '', '', 5],
    ['(fn (sample A) [(x A)] A x)', '(n i32/T)', ' 1', 6],
  ]) {
    for (const name of ['sample', 'other', 'sample']) {
      writeFileSync(file, `${through}
${declaration}
(fn answer [] i32/T
  (let/* [
    (step (lambda [x] 42))
    (${name} (lambda [${params}] true))]
    (through step (sample${args}))))`)
      const local = name === 'sample'
      assert.deepEqual(await request(), {ok: true})
      for (const [command, line, col, expected] of [
        ['type', '5', '20', local ? 'bool/T' : 'i32/T'],
        ['definition', '7', '20', file + (local ? ':6:6' : ':2:' + column)],
      ]) {
        const fresh = spawnSync(dx, [command, ...selected, file, line, col], {encoding: 'utf8'})
        assert.equal(fresh.status, 0, fresh.stderr)
        assert.equal(fresh.stdout.trimEnd(), expected)
        assert.deepEqual(await request(`${command} ${line} ${col}`), {ok: true, [command]: expected})
      }
    }
  }
}

async function checkBindings() {
  await checkShadowedInput()
  // The argument to keep determines its result even when pick supplies an expected type.
  for (const [left, right, mismatch] of [
    ['(keep false)', '42', 'bool/T, got i32/T'],
    ['(keep 41)', '42'],
    ['41', '(apply keep false)', 'i32/T, got bool/T'],
    ['41', '(apply keep 42)'],
  ]) {
    const line = `    (pick (lambda [flag] (if flag ${left} ${right})) 0)))`
    writeFileSync(file, `(fn (pick A) [(f (-> bool/T A)) (other A)] A (f true))
(fn answer [] i32/T
  (let keep (lambda [x] x)
${line}`)
    await compare(!mismatch)
    if (mismatch) {
      assert.equal((await request()).diagnostic,
        `${file}:4:${line.indexOf(right) + 1}: argument 3 of 'if' expects ${mismatch}`)
    } else {
      assert.deepEqual(await request('type 3 8'), {ok: true, type: '(-> i32/T i32/T)'})
    }
  }
  // Resuming an annotated binding must preserve the initializer location.
  {
    const nested = '(fn answer [] i32/T\n  (let x (let (y i32/T) (let/* [(z false)] z) y) x))'
    writeFileSync(file, nested)
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:2:25: initializer for 'y' expects i32/T, got bool/T`)
    writeFileSync(file, nested.replace('false', '41'))
    await compare(true)
    assert.deepEqual(await request('type 2 16'), {ok: true, type: 'i32/T'})
  }
  writeFileSync(file, '(import dep)')
  for (const body of ['(let/*)', '(let/* [(x 1)])', '(let/* [] 0 1)']) {
    writeFileSync(dep, `(export/fn f [] i32/T\n  ${body})`)
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${dep}:2:4: let/* expects a binding list and a body. Use (let/* [(name value)] body)`)
  }
  {
    const entry = 'let/* entry expects a binding and a value. Use (name value)'
    for (const [bindings, token, reason] of [
      ['[]', null, null],
      ['[(x missing) (y)]', '(y)', entry],
      ['(list (x 1) 42)', '42', entry],
      ['42', '42', 'let/* expects a binding list. Use [(name value)]'],
      ['[(x 1) (x)]', '(x)', entry],
      ['[(x 1) (x (+ x 1)) (x)]', '(x)', entry],
      ['[(x 1) (:x 2)]', ':x', 'expected a name, (name type) or a destructuring pattern in let/*'],
      ['[(x 1) (x (+ x 1))]', null, null],
    ]) {
      const line = `  (do "🙂" (let/* ${bindings} x)))`
      writeFileSync(dep, '(export/fn f [(x i32/T)] i32/T\n' + line)
      await compare(!reason)
      if (reason) {
        const column = [...line.slice(0, line.indexOf(token))].length + 1
        assert.deepEqual(await request(), {ok: false, diagnostic: `${dep}:2:${column}: ${reason}`})
      }
    }
  }
}

async function checkConstructors() {
  // Switching between a default and a pattern must keep each cursor's own enum and payload.
  for (const cases of ['(Off) (On)', '(On) (Off)']) {
    const mode = `(enum Mode ${cases})`
    writeFileSync(file, [
      mode,
      '(struct Job [(mode Mode :default (variant _ On))])',
      '(enum (Side A B) (Left A) (Right B))',
      '(type/alias (Flip A B) (Side B A))',
      '(fn (wrap A) [(x A)] (Flip bool/T A) (variant Flip Left x))',
      '(fn read [(v (Side i32/T i32/T))] i32/T',
      '  (match v ((:or (Left n) (Right n)) n)))',
    ].join('\n'))
    await compare(true)
    assert.deepEqual(await request('type 5 52'), {ok: true, type: '(-> A (Side A bool/T))'})
    assert.deepEqual(await request('definition 2 45'), {ok: true, definition: file + ':1:' + (mode.indexOf('On') + 1)})
    for (const [column, target] of [[20, 19], [29, 28]]) {
      assert.deepEqual(await request('type 7 ' + column), {ok: true, type: '(-> i32/T (Side i32/T i32/T))'})
      assert.deepEqual(await request('definition 7 ' + column), {ok: true, definition: file + ':3:' + target})
    }
    assert.deepEqual(await request('type 3 19'), {ok: true, type: '(-> A (Side A B))'})
  }

  for (const [body, message] of [
    ['Other', "3:16: unknown case 'Other' for (o/T i32/T)"],
    ['Some', "3:16: 'Some' expects 1 argument, got 0"],
    ['Some\n    true', "4:5: argument 1 of 'Some' expects i32/T, got bool/T"],
  ]) {
    writeFileSync(file, `(import std/option :as o)\n(fn f [] (o/T i32/T)\n  (variant o/T ${body}))`)
    assert.deepEqual(await request(), {ok: false, diagnostic: file + ':' + message})
  }

  // The nested empty case must wait for its sibling before the checker can resolve its type.
  const leaf = '(enum (Leaf A) (Empty) (Item A))'
  for (const child of ['(variant Leaf Empty)', '(apply (variant/fn Leaf Empty))']) {
    for (const [value, type] of [['42', 'i32/T'], ['true', 'bool/T']]) {
      const line = `  (let item (variant Node Wrap ${child} ${value}) ())`
      writeFileSync(file, [leaf, '(enum (Node A) (Wrap (Leaf A) A))',
        '(fn run [] unit/T', line + ')'].join('\n'))
      await compare(true)
      const position = '4 ' + (line.indexOf('Empty') + 1)
      assert.deepEqual(await request('type ' + position), {ok: true, type: `(-> (Leaf ${type}))`})
      assert.deepEqual(await request('definition ' + position), {
        ok: true, definition: file + ':1:' + (leaf.indexOf('Empty') + 1)
      })
    }
  }

  // The same parameter can be visible or hidden behind an alias after a dependency edit.
  const declarations = '(export/enum (Choice A B) (Left A) (Right B)) (export/struct (Box A B) [(value A)])'
  for (const [expression, owner] of [
    ['(new d/Row 1)', 'd/Row'],
    ['(new (d/Row _) 1)', 'd/Row'],
    ['(variant (d/Reply _) Left 1)', 'd/Reply'],
    ['(variant/fn (d/Reply _) Left)', 'd/Reply'],
    ['(apply (variant/fn (d/Reply _) Left) 1)', 'd/Reply'],
  ]) {
    const line = `(fn run [] i32/T (let item ${expression} 0))`
    writeFileSync(file, '(import dep :as d)\n' + line)
    for (const slots of ['i32/T Item', 'Item i32/T']) {
      writeFileSync(dep, `${declarations}
(export/type (Reply Item) (Choice ${slots}))
(export/type (Row Item) (Box ${slots}))`)
      const valid = slots.startsWith('Item')
      // An unapplied constructor has no payload argument to infer from.
      if (valid && expression.startsWith('(variant/fn ')) {
        writeFileSync(file, '(import dep :as d)\n' + line.replace('_', 'i32/T'))
      }
      await compare(valid)
      if (!valid) {
        const column = line.indexOf(line.includes('_') ? '_' : owner) + 1
        assert.equal((await request()).diagnostic,
          `${file}:2:${column}: cannot infer type argument 'Item' for '${owner}'`)
      }
    }
  }
  // Distinct call sites can share a specialization.
  // Removing the other call makes the binding concrete again.
  for (const [prefix, item] of [['', 'i32/T'], ['(wrap 41) ', 'A'], ['(apply wrap 0) ', 'A'], ['', 'i32/T']]) {
    writeFileSync(file, ['(struct (Box A) [(value A)])',
      '(fn run [] (Box i32/T)',
      '  (let wrap (lambda [x] (new Box x))',
      `    (do ${prefix}(wrap 42))))`].join('\n'))
    await compare(true)
    assert.deepEqual(await request('type 3 8'), {ok: true, type: `(-> ${item} (Box ${item}))`})
    assert.deepEqual(await request('type 3 22'), {ok: true, type: item})
    assert.deepEqual(await request('type 4 ' + (10 + prefix.length)), {ok: true, type: '(-> i32/T (Box i32/T))'})
  }
  // Synthetic payload binders must not shadow the source case, even with a single use.
  for (const [head, item] of [['Box', 'A'], ['(Box _)', 'T0']]) {
    const binding = `  (let wrap (variant/fn ${head} Put)`
    writeFileSync(file, ['(enum (Box A) (Put A))', '(fn run [] (Box i32/T)', binding, '    (wrap 42)))'].join('\n'))
    await compare(true)
    for (const column of [8, binding.indexOf('Put') + 1]) {
      assert.deepEqual(await request('type 3 ' + column), {ok: true, type: `(-> ${item} (Box ${item}))`})
    }
    assert.deepEqual(await request('type 4 6'), {ok: true, type: '(-> i32/T (Box i32/T))'})
  }
  // One constructor binding, two specializations.
  // Edit only the first call.
  for (const [declaration, body, param = 'A'] of [
    ['(enum (Box A) (Put A))', '(lambda [x] (variant Box Put x))'],
    ['(enum (Box A) (Put A))', '(variant/fn Box Put)'],
    ['(struct (Box A) [(value A)])', '(lambda [x] (new Box x))'],
    ['(struct (Box A) [(value A)])', '(lambda [x] (new (Box _) x))', 'T0'],
    ['(enum (Box A) (Put A))', '(lambda [x] (variant (Box _) Put x))', 'T0'],
  ]) {
    const source = [declaration,
      '(fn run [] (Box i32/T)',
      `  (let wrap ${body}`,
      '    (let _ (wrap ARG) (wrap 42))))'].join('\n')
    for (const [arg, type] of [['true', 'bool/T'], ['"ok"', 'text/T']]) {
      writeFileSync(file, source.replace('ARG', arg))
      await compare(true)
      assert.deepEqual(await request('type 3 8'), {ok: true, type: `(-> ${param} (Box ${param}))`})
      assert.deepEqual(await request('type 4 13'), {ok: true, type: `(-> ${type} (Box ${type}))`})
      assert.deepEqual(await request('type 4 25'), {ok: true, type: '(-> i32/T (Box i32/T))'})
    }
  }
  // Only the second call loses its expected error type between edits.
  {
    const source = ['(import std/result :as r)',
      '(fn run [] unit/T',
      '  (let ok (lambda [x] (variant r/T Ok x))',
      '    (let (a (r/T i32/T text/T)) (ok 42)',
      '      (let BINDER (ok true) ()))))'].join('\n')
    for (const error of ['i32/T', null, 'bool/T']) {
      const binder = error ? `(b (r/T bool/T ${error}))` : 'b'
      const edited = source.replace('BINDER', binder)
      writeFileSync(file, edited)
      await compare(error !== null)
      if (error === null) {
        assert.equal((await request()).diagnostic, `${file}:3:32: cannot infer type argument 'E' for 'r/T'`)
        continue
      }
      for (const [line, item, failure] of [[4, 'i32/T', 'text/T'], [5, 'bool/T', error]]) {
        const column = edited.split('\n')[line - 1].indexOf('ok ') + 1
        assert.deepEqual(await request(`type ${line} ${column}`),
          {ok: true, type: `(-> ${item} (r/T ${item} ${failure}))`})
      }
    }
  }
  // Editing the fixed slot changes both uses while each hole stays independent.
  {
    const source = ['(import std/result :as r)',
      '(fn run [] unit/T',
      '  (let ok (variant/fn (r/T _ FIXED) Ok)',
      '    (do (ok 42) (ok true) ())))'].join('\n')
    for (const fixed of ['text/T', 'bool/T', '_', 'i32/T']) {
      writeFileSync(file, source.replace('FIXED', fixed))
      await compare(fixed !== '_')
      if (fixed === '_') {
        assert.equal((await request()).diagnostic, `${file}:3:30: cannot infer type argument 'E' for 'r/T'`)
        continue
      }
      for (const [position, item] of [['3 8', 'T0'], ['4 10', 'i32/T'], ['4 18', 'bool/T']]) {
        assert.deepEqual(await request('type ' + position),
          {ok: true, type: `(-> ${item} (r/T ${item} ${fixed}))`})
      }
    }
  }
  // A change to one nested element type must not pin another specialization.
  {
    const source = ['(type/alias (Items A) (array/T A))',
      '(struct (Group A) [(values (Items A))])',
      '(fn run [] (Group i32/T)',
      '  (let wrap (lambda [xs] (new Group xs))',
      '    (let _ (wrap (array/literal INPUT))',
      '      (wrap (array/literal i32/T 42)))))'].join('\n')
    for (const [arg, type] of [['true', 'bool/T'], ['"ok"', 'text/T']]) {
      writeFileSync(file, source.replace('INPUT', type + ' ' + arg))
      await compare(true)
      for (const [position, item] of [['4 8', 'A'], ['5 13', type], ['6 8', 'i32/T']]) {
        assert.deepEqual(await request('type ' + position),
          {ok: true, type: `(-> (array/T ${item}) (Group ${item}))`})
      }
    }
    writeFileSync(file, source.replace('INPUT', 'bool/T true').replace('(array/T A)', '(array/T bool/T)'))
    await compare(false)
    assert.equal((await request()).diagnostic, `${file}:4:31: cannot infer type argument 'A' for 'Group'`)
  }
  // The alias and lambda each permute the underlying record parameters.
  {
    const source = ['(struct (Triple A B C) [(first A) (second B) (third C)])',
      '(type/alias (Rotated X Y Z) (Triple Z X Y))',
      '(fn run [] (Triple i32/T bool/T i64/T)',
      '  (let row (lambda [x y z] (new Rotated y z x))',
      '    (let _ (row true true true)',
      '      (row (i64/from-i32 1) 42 false))))'].join('\n')
    for (const [arg, type] of [['true', 'bool/T'], ['"ok"', 'text/T']]) {
      writeFileSync(file, source.replace('true true true', arg + ' true true'))
      await compare(true)
      assert.deepEqual(await request('definition 4 33'), {ok: true, definition: file + ':2:14'})
      for (const [position, signature] of [
        ['4 8', '(-> Y Z X (Triple Z X Y))'],
        ['4 21', 'Y'], ['4 23', 'Z'], ['4 25', 'X'],
        ['5 13', `(-> ${type} bool/T bool/T (Triple bool/T bool/T ${type}))`],
        ['6 8', '(-> i64/T i32/T bool/T (Triple i32/T bool/T i64/T))'],
      ]) {
        assert.deepEqual(await request('type ' + position), {ok: true, type: signature})
      }
    }
  }
  // Optional shorthand reads a payload while navigating to the stored option.
  {
    const source = ['(import std/option :as o)',
      '(struct (Entry A) [(value (o/T A) :optional)])',
      '(fn run [] (Entry i32/T)',
      '  (let wrap (lambda [value] (new Entry {:value}))',
      '    (let _ (wrap true) (wrap 42))))'].join('\n')
    for (const [arg, type] of [['true', 'bool/T'], ['"ok"', 'text/T']]) {
      writeFileSync(file, source.replace('true', arg))
      await compare(true)
      assert.deepEqual(await request('type 4 41'), {ok: true, type: 'A'})
      assert.deepEqual(await request('definition 4 41'), {ok: true, definition: file + ':2:21'})
      assert.deepEqual(await request('type 5 13'), {ok: true, type: `(-> ${type} (Entry ${type}))`})
    }
  }
  // Shorthand navigates to the field.
  // Explicit values navigate to the lambda input.
  {
    const fields = ['(struct (Row B C A) [(last C) (first A) (middle B)])',
      '(fn run [] (Row bool/T bool/T bool/T)',
      '  (let row (lambda [x middle z] (new Row {:middle last z first x}))',
      '    (let _ (row true 42 (i64/from-i32 0)) (row true true true))))'].join('\n')
    writeFileSync(file, fields)
    await compare(true)
    for (const [column, type, target] of [
      [43, 'B', '1:42'], [51, 'C', '1:23'], [56, 'C', '3:30'],
      [58, 'A', '1:32'], [64, 'A', '3:21'],
    ]) {
      assert.deepEqual(await request('type 3 ' + column), {ok: true, type})
      assert.deepEqual(await request('definition 3 ' + column), {ok: true, definition: file + ':' + target})
    }
    writeFileSync(file, fields.replace('first x', 'last x'))
    await compare(false)
    assert.equal((await request()).diagnostic, `${file}:3:58: field 'last' supplied twice for record 'Row'`)
  }
}

async function checkNestedCallbacks() {
  // A later sibling is the only evidence for the earlier callback.
  {
    const invoke = ['(fn (invoke A) [(action (-> A A)) (n A)] A (action n))',
      '(fn run [] unit/T',
      '  (let out (let keep (lambda [x] x)',
      '    (invoke keep 41)) ()))'].join('\n')
    for (const [arg, type] of [['41', 'i32/T'], ['true', 'bool/T'], ['keep', null], ['"ok"', 'text/T']]) {
      writeFileSync(file, invoke.replace('41', arg))
      await compare(type !== null)
      if (type) {
        assert.deepEqual(await request('type 3 31'), {ok: true, type})
        assert.deepEqual(await request('type 4 13'), {ok: true, type: `(-> ${type} ${type})`})
      } else {
        assert.equal((await request()).diagnostic,
          `${file}:3:31: cannot infer the type of lambda parameter 'x'. Add an annotation such as '(x i32/T)'`)
      }
    }
    writeFileSync(file, invoke.replace('41', 'true').replace('[x] x', '[x] i32/T 1'))
    await compare(false)
    assert.equal((await request()).diagnostic, `${file}:3:34: lambda result expects bool/T, got i32/T`)
  }
  // An omitted argument has no payload to infer from.
  // An explicit type can replace it, and removing that type must invalidate the callback.
  {
    const source = ['(import std/option :as o)',
      '(fn (invoke A) [(action (-> A i32/T)) (value (o/T A) :optional)] i32/T',
      '  (match value ((Some v) (action v)) (_ 0)))',
      '(fn run [] i32/T',
      '  (let step (lambda [x] 42)',
      '    CALL))'].join('\n')
    for (const [call, type] of [
      ['(invoke step 41)', 'i32/T'], ['((invoke bool/T) step)', 'bool/T'],
      ['(invoke step)', null], ['((invoke _) :value "ok" :action step)', 'text/T']
    ]) {
      writeFileSync(file, source.replace('CALL', call))
      await compare(type !== null)
      if (type) {
        assert.deepEqual(await request('type 5 22'), {ok: true, type})
      } else {
        assert.match((await request()).diagnostic, /:5:22: cannot infer the type of lambda parameter 'x'/)
      }
    }
  }
  // Only the result annotation changes.
  // The missing optional argument leaves the enclosing result as the sole source of the input type.
  {
    const source = ['(import std/option :as o)',
      '(fn (map A) [(step (-> A A)) (value (o/T A) :optional)] (o/T A)',
      '  (match value ((Some x) (variant o/T Some (step x))) (_ (variant o/T None))))',
      '(fn run [] (o/T TYPE)',
      '  (let step (lambda [x] x)',
      '    (map step)))'].join('\n')
    for (const type of ['bool/T', 'i32/T', 'text/T']) {
      writeFileSync(file, source.replace('TYPE', type))
      await compare(true)
      assert.deepEqual(await request('type 5 22'), {ok: true, type})
      assert.deepEqual(await request('type 6 10'), {ok: true, type: `(-> ${type} ${type})`})
    }
  }
  // Change only the array expression.
  // An empty typed array supplies a callback input, while an empty hole must forget the previous type.
  {
    const source = ['(import std/array)',
      '(fn run [] (array/T bool/T)',
      '  (let step (lambda [x] true)',
      '    (array/map (array/literal ITEMS) step)))'].join('\n')
    for (const [items, type] of [
      ['i32/T', 'i32/T'], ['i32/T 1 false', null], ['bool/T true', 'bool/T'],
      ['_', null], ['_ "ok"', 'text/T']
    ]) {
      writeFileSync(file, source.replace('ITEMS', items))
      await compare(type !== null)
      if (type) {
        assert.deepEqual(await request('type 3 22'), {ok: true, type})
        assert.deepEqual(await request('type 3 8'), {ok: true, type: `(-> ${type} bool/T)`})
      } else if (items === '_') {
        assert.match((await request()).diagnostic, /:3:22: cannot infer the type of lambda parameter 'x'/)
      } else {
        assert.equal((await request()).diagnostic,
          `${file}:4:39: in array element 2, expected i32/T, got bool/T`)
      }
    }
  }
  // Editing the dependency alone must refresh the lambda in its caller.
  {
    const source = ['(import dep :as d)', '(import std/array)',
      '(fn run [] (array/T bool/T)',
      '  (let step (lambda [x] true)',
      '    (array/map (d/samples 42) step)))'].join('\n')
    writeFileSync(file, source)
    for (const type of ['i32/T', 'bool/T', 'text/T']) {
      writeFileSync(dep, `(export/fn samples [(n i32/T)] (array/T ${type}) (array/literal ${type}))`)
      await compare(true)
      assert.deepEqual(await request('type 4 22'), {ok: true, type})
    }
    writeFileSync(file, source.replace('42', 'false'))
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:5:27: argument 1 of 'd/samples' expects i32/T, got bool/T`)
  }
  // Removing a call leaves the remaining argument in charge of the alias type.
  {
    const source = ['(fn run [] i32/T',
      '  (let/* [(step (lambda [x] 21))',
      '    (next step)]',
      '    (+ (step FIRST) SECOND)))'].join('\n')
    for (const [first, second, input] of [
      ['1', '(next 2)', 'i32/T'], ['1', '(next true)', null],
      ['false', '(apply next true)', 'bool/T'], ['42', '21', 'i32/T'],
      ['"a"', '(next "b")', 'text/T']
    ]) {
      writeFileSync(file, source.replace('FIRST', first).replace('SECOND', second))
      await compare(input !== null)
      if (input) {
        assert.deepEqual(await request('type 3 6'), {ok: true, type: `(-> ${input} i32/T)`})
      } else {
        assert.match((await request()).diagnostic, /argument 1 of 'next' expects i32\/T, got bool\/T/)
      }
    }
  }
  // The callback captures the outer seed.
  // Its input follows the alias after rebinding.
  // A direct call can supply the missing input in an initializer.
  {
    const source = ['(fn (invoke A B) [(action (-> A B)) (n A)] B (action n))',
      '(fn run [(seed i32/T)] i32/T',
      '  (let/* [(keep (lambda [x] seed))',
      '    (seed true)',
      '    (arg seed)',
      '    (seed 42)]',
      '    (invoke keep arg)))'].join('\n')
    for (const [init, type] of [['true', 'bool/T'], ['(keep 1)', 'i32/T'], ['(keep (trap))', null], ['"ok"', 'text/T'], ['41', 'i32/T']]) {
      writeFileSync(file, source.replace('true', init))
      await compare(type !== null)
      if (type) {
        assert.deepEqual(await request('type 3 26'), {ok: true, type})
        assert.deepEqual(await request('type 3 29'), {ok: true, type: 'i32/T'})
        assert.deepEqual(await request('type 7 13'), {ok: true, type: `(-> ${type} i32/T)`})
      } else {
        assert.match((await request()).diagnostic, /:3:26: cannot infer the type of lambda parameter 'x'/)
      }
    }
  }
  // Changing just the imported receiver updates the shared callback type.
  {
    writeFileSync(file, ['(import dep :as d)',
      '(fn run [] i32/T',
      '  (let/* [(step (lambda [x] 21)) (next step)]',
      '    (+ (d/first step) (d/second :action next))))'].join('\n'))
    const receiver = (name, type, value) =>
      `(export/fn ${name} [(action (-> ${type} i32/T))] i32/T (action ${value}))`
    const count = ['i32/T', '1']
    const flag = ['bool/T', 'true']
    for (const [a, b] of [[count, count], [count, flag], [flag, flag], [count, count]]) {
      writeFileSync(dep, receiver('first', ...a) + '\n' + receiver('second', ...b))
      await compare(a === b)
      if (a === b) {
        assert.deepEqual(await request('type 3 26'), {ok: true, type: a[0]})
      } else {
        assert.match((await request()).diagnostic, /argument :action .*expects .*bool.*got .*i32/)
      }
    }
  }
  // Only the result changes.
  // Recheck the inferred enum owner and invalidate the cached alias when one receiver expects a raw integer.
  {
    const source = ['(import std/option)',
      '(fn use [(f (-> i32/T (option/T i32/T)))] i32/T (option/value-or (f 21) 0))',
      '(fn raw [(f (-> i32/T i32/T))] i32/T (f 21))',
      '(fn run [] i32/T',
      '  (let/* [(wrap (lambda [(x i32/T)] (variant _ Some x)))',
      '    (next wrap)]',
      '    (+ (use wrap) (SECOND next))))'].join('\n')
    for (const second of ['use', 'raw', 'use']) {
      writeFileSync(file, source.replace('SECOND', second))
      await compare(second === 'use')
      if (second === 'use') {
        assert.deepEqual(await request('type 6 6'), {ok: true, type: '(-> i32/T (option/T i32/T))'})
      } else {
        assert.match((await request()).diagnostic, /argument 1 of 'raw' expects .*got .*option/)
      }
    }
  }
  // The callback body supplies success.
  // Only the imported receiver fixes the error, which must not survive an edit that reopens it.
  {
    writeFileSync(file, ['(import std/result :as r)', '(import dep :as d)',
      '(fn run [] i32/T',
      '  (let wrap (lambda [x] (variant _ Ok x))',
      '    (+ (r/value-or (d/use wrap 19) 0) (r/value-or (d/use wrap 23) 0))))'].join('\n'))
    for (const error of ['text/T', 'bool/T', null, 'text/T']) {
      const result = `(r/T A ${error ?? 'E'})`
      writeFileSync(dep, ['(import std/result :as r)',
        `(export/fn (use ${error ? 'A' : 'A E'}) [(step (-> i32/T ${result})) (n i32/T)] ${result} (step n))`].join('\n'))
      await compare(error !== null)
      if (error) {
        assert.deepEqual(await request('type 4 8'), {ok: true, type: `(-> i32/T (r/T i32/T ${error}))`})
      } else {
        assert.match((await request()).diagnostic, /cannot infer type argument 'E'/)
      }
    }
  }
  // A changed annotation must invalidate the earlier callback signature.
  {
    const source = ['(fn (invoke A B) [(action (-> A B)) (n A)] B (action n))',
      '(fn run [] i32/T',
      '  (let/* [(keep (lambda [x] 42))',
      '    ((seed TYPE) INIT)]',
      '    (invoke keep seed)))'].join('\n')
    for (const [type, init, ok] of [
      ['i32/T', '(+ 1 2)', true], ['bool/T', '(+ 1 2)', false],
      ['bool/T', '(= 1 2)', true], ['i32/T', '(+ 1 2)', true]
    ]) {
      writeFileSync(file, source.replace('TYPE', type).replace('INIT', init))
      await compare(ok)
      if (ok) {
        assert.deepEqual(await request('type 3 26'), {ok: true, type})
      } else {
        assert.equal((await request()).diagnostic,
          `${file}:4:20: initializer for 'seed' expects bool/T, got i32/T`)
      }
    }
  }
  // Changing only the fallback must refresh both holes in the earlier lambda.
  {
    const body = '      (if flag (return (array/literal _)) (array/literal _)))'
    for (const path of [file, dep]) {
      if (path === dep) writeFileSync(file, '(import dep) (fn run [] i32/T (dep/count))')
      for (const [item, type] of [['42', 'i32/T'], ['true', 'bool/T'], ['', null], ['43', 'i32/T']]) {
        writeFileSync(path, [
          '(fn (read A) [(get (-> bool/T A)) (fallback A)] A (get true))',
          '(export/fn count [] i32/T',
          '  (let xs (read',
          '    (lambda [flag]',
          body,
          '    (array/literal _ ' + item + '))',
          '    (array/length xs)))',
        ].join('\n'))
        await compare(type !== null)
        if (type && path === file) {
          for (const index of [body.indexOf('_'), body.lastIndexOf('_')]) {
            assert.deepEqual(await request('type 5 ' + (index + 1)), {ok: true, type})
          }
        }
      }
    }
  }
  // The captured value determines the earlier return's element type.
  {
    const body = '      (if flag (return (array/literal _)) (array/literal _ x)))'
    for (const path of [file, dep]) {
      if (path === dep) writeFileSync(file, '(import dep) (fn run [] i32/T (dep/use))')
      for (const [item, ok] of [['42', true], ['false', false], ['43', true]]) {
        writeFileSync(path, [
          '(export/fn use [] i32/T',
          '  (let x ' + item,
          '    (let f (lambda [(flag bool/T)]',
          body,
          '      (array/get (f false) 0))))',
        ].join('\n'))
        await compare(ok)
        if (ok && path === file) {
          assert.deepEqual(await request('type 4 ' + (body.indexOf('_') + 1)), {ok: true, type: 'i32/T'})
        }
      }
    }
  }
  await checkPrivateResults()
  await checkCallbackApplications()
}

async function checkPrivateResults() {
  // Two references to the next helper must share its inferred signature.
  // A back edge reports the first hole in the cycle and a later repair must forget it.
  {
    const depth = 1200
    const chain = Array.from({length: depth}, (_, i) =>
      `(fn f${i} [] _ (+ (f${i + 1}) (f${i + 1})))`).join('\n')
    const column = chain.indexOf('_') + 1
    for (const last of ['0', '(f0)', '1']) {
      writeFileSync(file, chain + `\n(fn f${depth} [] _ ${last})`)
      await compare(last !== '(f0)')
      if (last === '(f0)') {
        assert.equal((await request()).diagnostic,
          `${file}:1:${column}: cannot infer the result type of 'f0'. Replace '_' with an explicit result type`)
      } else {
        assert.deepEqual(await request('type 1 ' + column), {ok: true, type: 'i32/T'})
      }
    }
  }
  // Same-named helpers in different namespaces must never share a result.
  for (const [body, type] of [['true', 'bool/T'], ['"dx"', 'text/T'], ['false', 'bool/T']]) {
    writeFileSync(file, [
      '(namespace left (fn get-value [] _ 42) (export/fn read [] i32/T (get-value)))',
      `(namespace right (fn get-value [] _ ${body}) (export/fn read [] ${type} (get-value)))`,
      '(fn run [] i32/T (do (right/read) (left/read)))',
    ].join('\n'))
    await compare(true)
    assert.deepEqual(await request('type 2 35'), {ok: true, type})
  }
  // The missing parameter can move without changing the body or the declaration name.
  const prefix = '(import std/result) (type/alias (Flip E A) (result/T A E))\n'
  for (const [annotation, body, missing] of [
    ['(result/T _ _)', '(variant _ Ok 42)', 1],
    ['(Flip _ _)', '(variant _ Ok 42)', 0],
    ['(Flip _ _)', '(variant _ Err false)', 1],
    ['(Flip bool/T _)', '(variant _ Ok 42)', null],
    ['_', '(trap)', 0],
    ['(array/T _)', '(array/literal _)', 0],
    ['(array/T _)', '(array/literal _ 42)', null],
  ]) {
    const header = '(fn f [] ' + annotation
    writeFileSync(file, prefix + header + ' ' + body + ')')
    await compare(missing === null)
    if (missing !== null) {
      const column = (missing ? header.lastIndexOf('_') : header.indexOf('_')) + 1
      assert.equal((await request()).diagnostic,
        `${file}:2:${column}: cannot infer the result type of 'f'. Replace '_' with an explicit result type`)
    }
  }
  // An explicit conflict takes priority over the missing error type.
  for (const [body, token, message] of [
    ['(result/T bool/T _) (variant _ Ok 42)', 'bool/T', 'expected bool/T in type argument, got i32/T'],
    ['(result/T bool/T _) (variant result/T Ok 42)', 'bool/T', 'expected bool/T in type argument, got i32/T'],
    ['(result/T (array/T bool/T) _) (variant _ Ok (array/literal i32/T 1))', 'bool/T', 'expected bool/T in type argument, got i32/T'],
    ['_ (let x (array/literal _) 42)', '_)', "cannot infer array element type, replace '_' with an element type"],
    ['_ (variant result/T Ok 42)', 'result/T', "cannot infer type argument 'E' for 'result/T'"],
  ]) {
    const line = '(fn f [] ' + body + ')'
    writeFileSync(file, prefix + line)
    await compare(false)
    assert.equal((await request()).diagnostic, `${file}:2:${line.indexOf(token) + 1}: ${message}`)
  }
  // A body edit can change the element inferred for an earlier empty exit.
  {
    const header = '(fn items [(flag bool/T)] (array/T _) '
    const column = header.indexOf('_') + 1
    const caller = '(export/fn use [] i32/T (array/get (items false) 0))'
    for (const path of [file, dep]) {
      if (path === dep) writeFileSync(file, '(import dep) (fn run [] i32/T (dep/use))')
      for (const [item, ok] of [['42', true], ['true', false], ['', false], ['43', true]]) {
        writeFileSync(path, caller + '\n' + header +
          '(if flag (return (array/literal _)) (array/literal _ ' + item + ')))')
        await compare(ok)
        if (ok && path === file) {
          assert.deepEqual(await request('type 2 ' + column), {ok: true, type: 'i32/T'})
        }
      }
    }
  }
  // Changing a payload changes the inferred result even though the written owner, the caller and the function header are unchanged.
  {
    const header = '(fn item [] (o/T _) '
    const column = header.indexOf('_') + 1
    for (const [path, caller] of [
      [file, '(export/fn use [] i32/T (o/value-or (item) 0))'],
      [file, '(fn (use A) [(x A)] (o/T i32/T) (item))'],
      [dep, '(export/fn use [] i32/T (o/value-or (item) 0))'],
    ]) {
      if (path === dep) writeFileSync(file, '(import dep) (fn run [] i32/T (dep/use))')
      for (const [payload, ok] of [['Some 42', true], ['Some false', false], ['None', false], ['Some 43', true]]) {
        writeFileSync(path, '(import std/option :as o)\n' + caller + '\n' + header + '(variant _ ' + payload + '))')
        await compare(ok)
        if (ok && path === file) {
          assert.deepEqual(await request('type 3 ' + column), {ok: true, type: 'i32/T'})
        }
        if (payload === 'None') {
          assert.equal((await request()).diagnostic,
            `${path}:3:${column}: cannot infer the result type of 'item'. Replace '_' with an explicit result type`)
        }
      }
    }
  }
  // Change the result under an unchanged concrete or generic caller.
  // Check both the entry and an imported module with a private helper.
  {
    const header = '(fn (pick A B) [(x A) (y B)] _ '
    const column = header.indexOf('_') + 1
    for (const [path, caller] of [
      [file, '(export/fn use [] i32/T (pick 42 true))'],
      [file, '(fn (use T) [(x T)] T (pick x true))'],
      [dep, '(export/fn use [] i32/T (pick 42 true))'],
    ]) {
      if (path === dep) writeFileSync(file, '(import dep) (fn run [] i32/T (dep/use))')
      for (const [body, ok] of [['x', true], ['y', false], ['(pick x y)', false], ['x', true]]) {
        writeFileSync(path, caller + '\n' + header + body + ')')
        await compare(ok)
        if (ok && path === file) {
          assert.deepEqual(await request('type 2 ' + column), {ok: true, type: 'A'})
        }
        if (body.startsWith('(')) {
          assert.equal((await request()).diagnostic,
            `${path}:2:${column}: cannot infer the result type of 'pick'. Replace '_' with an explicit result type`)
        }
      }
    }
  }
  // An inferred helper's body is part of the contract of every caller.
  for (const caller of ['(fn use [] i32/T (value))', '(fn (use A) [(x A)] i32/T (value))']) {
    const prefix = '(fn value [] _ '
    for (const [body, ok] of [['42', true], ['true', false], ['(value)', false], ['(trap)', false], ['43', true]]) {
      writeFileSync(file, caller + '\n' + prefix + body + ')')
      await compare(ok)
      const column = prefix.indexOf('_') + 1
      if (ok) {
        assert.deepEqual(await request('type 2 ' + column), {ok: true, type: 'i32/T'})
      } else if (body.startsWith('(')) {
        assert.equal((await request()).diagnostic,
          `${file}:2:${column}: cannot infer the result type of 'value'. Replace '_' with an explicit result type`)
      }
    }
  }
}

async function checkIndirectCalls() {
  {
    const line = '  (apply (variant/fn _ Both) 42 true))'
    const source = '(enum Pair (Both i32/T bool/T))\n(fn run [] Pair\n'
    for (const [edited, error] of [
      [line, null],
      [line.replace('true', '1'), "33: argument 2 of 'apply' expects bool/T, got i32/T"],
      [line.replace(' true', ''), "4: 'apply' expects 2 arguments, got 1"],
      [line.replace('Both', 'Bothh'), "24: unknown case 'Bothh' for Pair. Did you mean 'Both'?"],
      [line, null],
    ]) {
      writeFileSync(file, source + edited)
      await compare(error === null)
      if (error) {
        assert.equal((await request()).diagnostic, `${file}:3:${error}`)
      } else {
        assert.deepEqual(await request('type 3 24'), {ok: true, type: '(-> i32/T bool/T Pair)'})
      }
    }
  }
  for (const [target, label, kind] of [
    ['d/choose', 'd/choose', '->'],
    ['(ref/func d/choose)', 'apply', 'FnRef'],
  ]) {
    const call = `  (apply ${target} 42 true))`
    const column = call.indexOf('d/choose') + 1
    writeFileSync(file, '(import dep :as d)\n(fn run [] i32/T\n' + call)
    for (const [params, error] of [
      ['A B', null],
      ['A', `argument 2 of '${label}' expects i32/T, got bool/T`],
      ['A B C', "cannot infer type argument 'C' for 'd/choose'"],
      ['A B', null],
    ]) {
      const second = params.includes('B') ? 'B' : 'A'
      writeFileSync(dep, `(export/fn (choose ${params}) [(x A) (y ${second})] A x)`)
      await compare(error === null)
      if (error) {
        const at = call.indexOf(second === 'A' ? 'true' : 'd/choose') + 1
        assert.equal((await request()).diagnostic, `${file}:3:${at}: ${error}`)
      } else {
        assert.deepEqual(await request(`type 3 ${column}`), {ok: true, type: `(${kind} i32/T bool/T i32/T)`})
      }
    }
  }
  {
    const optional = ['(import std/option :as o)',
      '(fn (wrap A) [(x (o/T A) :optional)] (o/T A) x)',
      '(fn run [] (o/T i32/T) (apply wrap 42))'].join('\n')
    writeFileSync(file, optional)
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:3:36: argument 1 of 'wrap' expects (o/T i32/T), got i32/T`)
    writeFileSync(file, optional.replace('wrap 42', 'wrap (variant _ Some 42)'))
    await compare(true)
  }
  // Indirect argument errors name the operation, but a missing type argument names the declaration.
  for (const kind of ['ref/func', 'ref/values']) {
    for (const [header, args, bad] of [
      ['sink [(n i32/T)]', 'true', 1],
      ['sink [(n i32/T)]', '42', 0],
      ['(sink A) [(n A) (m A)]', '42 true', 2],
      ['(sink A) [(n A) (m A)]', '42 43', 0],
    ]) {
      const call = `  (apply (${kind} sink) ${args}))`
      writeFileSync(file, `(fn ${header} unit/T ())\n(fn run [] unit/T\n${call}`)
      await compare(!bad)
      if (bad) assert.equal((await request()).diagnostic,
        `${file}:3:${call.indexOf('true') + 1}: argument ${bad} of 'apply' expects i32/T, got bool/T`)
    }
  }
  writeFileSync(dep, '(export/fn (id A) [(x A)] A x)')
  for (const other of ['(lambda [(x bool/T)] x)', 'h/id', '(lambda [(x i32/T)] x)']) {
    const line = `  (let f (if true h/id ${other}) ()))`
    const column = line.indexOf('h/id') + 1
    writeFileSync(file, '(import dep :as h)\n(fn run [] unit/T\n' + line)
    await compare(other !== 'h/id')
    if (other === 'h/id') assert.equal((await request()).diagnostic,
      `${file}:3:${column}: cannot infer type argument 'A' for 'h/id'`)
    else {
      const type = other.includes('bool/T') ? 'bool/T' : 'i32/T'
      assert.deepEqual(await request('type 3 ' + column), {ok: true, type: `(-> ${type} ${type})`})
    }
  }
}

async function checkPartialPayloads() {
  for (const callbackFirst of [false, true]) {
    const ordered = (value, callback) => callbackFirst ? callback + ' ' + value : value + ' ' + callback
    const params = ordered('(v (r/T I E))', '(f (-> I (r/T O E)))')
    const prefix = ['(import std/result :as r)',
      `(fn (bind I O E) [${params}] (r/T O E) (r/and-then v f))`,
      '(fn run [(x (r/T i32/T text/T))] unit/T'].join('\n')
    const conflict = "argument 1 of 'Err' expects text/T, got bool/T"
    for (const [body, message] of [
      ['(variant r/T Err |false)', conflict],
      ['(variant |r/T Err "oops")', "cannot infer type argument 'Item' for 'r/T'"],
      ['(variant r/T Ok (> n 0))', null],
      ['(return (variant r/T Err |false))', conflict],
      ['(apply (variant/fn r/T Err) |false)', "argument 1 of 'apply' expects text/T, got bool/T"],
      ['(variant _ Err |false)', conflict],
      ['(variant _ Ok true)', null],
    ]) {
      const line = `  (let changed (bind ${ordered('x', `(lambda [n] ${body})`)}) ()))`
      writeFileSync(file, prefix + '\n' + line.replace('|', ''))
      await compare(!message)
      if (message) {
        const diagnostic = `${file}:4:${line.indexOf('|') + 1}: ${message}`
        assert.equal((await request()).diagnostic, diagnostic)
      } else {
        assert.deepEqual(await request('type 4 8'), {ok: true, type: '(r/T bool/T text/T)'})
      }
    }
  }
}

async function checkCallbackApplications() {
  await checkPartialPayloads()
  await checkIndirectCalls()
  {
    const binding = '    ((run (-> _ unit/T)) show)]'
    const hole = binding.indexOf('_') + 1
    for (const [arg, ty] of [['42', 'i32/T'], ['true', 'bool/T'], ['(trap)', null], ['0', 'i32/T']]) {
      writeFileSync(file, `(fn demo [] unit/T
  (let/* [(show (lambda [x] ()))
${binding}
    (run ${arg})))`)
      await compare(ty !== null)
      if (ty) {
        assert.deepEqual(await request('type 3 ' + hole), {ok: true, type: ty})
        assert.deepEqual(await request('type 4 6'), {ok: true, type: `(-> ${ty} unit/T)`})
      } else {
        assert.equal((await request()).diagnostic, `${file}:3:${hole}: cannot infer '_' in the type of local 'run'`)
      }
    }
    for (const [arg, ty] of [['42', 'i32/T'], ['true', 'bool/T'], ['(trap)', null], ['0', 'i32/T']]) {
      const binding = '  (let (show (-> _ unit/T)) (lambda [x] ())'
      writeFileSync(file, `(fn demo [] unit/T\n${binding}\n    (apply show ${arg})))`)
      await compare(ty !== null)
      const column = binding.indexOf('_') + 1
      if (ty) {
        assert.deepEqual(await request('type 2 ' + column), {ok: true, type: ty})
      } else {
        assert.equal((await request()).diagnostic, `${file}:2:${column}: cannot infer '_' in the type of local 'show'`)
      }
    }
    for (const [arg, ty] of [['41', 'i32/T'], ['true', 'bool/T'], ['(trap)', null], ['42', 'i32/T']]) {
      writeFileSync(file, `(fn demo [] unit/T
  (let show (lambda [x] ())
    (show ${arg})))`)
      await compare(ty !== null)
      if (ty) {
        for (const pos of ['2 8', '3 6']) {
          assert.deepEqual(await request('type ' + pos), {ok: true, type: `(-> ${ty} unit/T)`})
        }
      } else {
        assert.match((await request()).diagnostic, /cannot infer the type of lambda parameter 'x'/)
      }
    }
  }
  {
    for (const [arg, error] of [
      ['41', null],
      ['true', "41: argument 1 of '+' expects i32/T, got bool/T"],
      ['(trap)', "35: cannot infer the type of lambda parameter 'x'. Add an annotation such as '(x i32/T)'"],
      ['(apply (lambda [y] y) 41)', null],
    ]) {
      writeFileSync(file, `(fn demo [] i32/T (apply (lambda [x] (+ x 1)) ${arg}))`)
      await compare(error === null)
      if (error) {
        assert.equal((await request()).diagnostic, `${file}:1:${error}`)
      } else {
        assert.deepEqual(await request('type 1 41'), {ok: true, type: 'i32/T'})
      }
    }
  }
  {
    writeFileSync(file, '(import dep)')
    for (const [params, message] of [
      ['[x y]', 'expected 1 lambda parameter, got 2'],
      ['[(_ bool/T)]', 'expected i32/T for lambda parameter 1, got bool/T'],
      ['[_]', null],
      ['[_] bool/T', 'lambda result expects i32/T, got bool/T'],
      ['[]', 'expected 1 lambda parameter, got 0'],
      ['[(x i32/T)]', null],
    ]) {
      const line = `  (lambda ${params} 42))`
      writeFileSync(dep, '(export/fn make [] (-> i32/T i32/T)\n' + line)
      await compare(message === null)
      if (message) {
        const column = line.indexOf(params.includes('bool/T') ? 'bool/T' : '[') + 1
        assert.equal((await request()).diagnostic, `${dep}:2:${column}: ${message}`)
      }
    }
    for (const [first, second] of [['bool/T', 'i32/T'], ['i32/T', 'bool/T']]) {
      const line = `  (let g (if flag (lambda [(x ${first})] 42) (lambda [(x ${second})] 42)) ()))`
      writeFileSync(file, '(fn run [(flag bool/T)] unit/T\n' + line)
      await compare(false)
      assert.equal((await request()).diagnostic,
        `${file}:2:${line.lastIndexOf('(lambda') + 1}: argument 3 of 'if' expects (-> ${first} i32/T), got (-> ${second} i32/T)`)
    }
  }
  {
    const source = ['(import std/pair)',
      '(struct Point [(x i32/T) (y i32/T)])',
      '(fn run [] unit/T',
      '  (do (lambda [(_ i32/T)] ())',
      '    (lambda [(n i32/T) BINDER] ()) ()))'].join('\n')
    for (const [binder, label, annotated] of [
      ['_', "parameter '_'", '(_ i32/T)'],
      ['[a b]', 'pair parameter', '([a b] (pair/T i32/T i32/T))'],
      ['{:x :y}', 'record parameter', '({:x :y} Point)'],
    ]) {
      writeFileSync(file, source.replace('BINDER', binder))
      await compare(false)
      assert.equal((await request()).diagnostic,
        `${file}:5:24: cannot infer the type of lambda ${label}. Add an annotation such as '${annotated}'`)
      writeFileSync(file, source.replace('BINDER', annotated))
      await compare(true)
    }
    for (const [payload, ok] of [['Some 42', true], ['None', false], ['Some false', true]]) {
      const line = `(fn run [] unit/T (let f (lambda [] (option/T _) (variant _ ${payload})) ()))`
      writeFileSync(file, '(import std/option)\n' + line)
      await compare(ok)
      if (!ok) assert.ok((await request()).diagnostic.startsWith(
        `${file}:2:${line.indexOf('_') + 1}: cannot infer the lambda result type`))
    }
    for (const [payload, ok] of [['Some 42', true], ['None', false], ['Some false', true]]) {
      const line = `(fn run [] unit/T (apply (lambda [(_ (option/T _))] ()) (variant _ ${payload})))`
      writeFileSync(file, '(import std/option)\n' + line)
      await compare(ok)
      if (!ok) assert.equal((await request()).diagnostic,
        `${file}:2:${line.indexOf('_))') + 1}: cannot infer '_' in lambda parameter type. Replace it with an explicit type`)
    }
    await checkExits()
  }
  {
    const compose = '(export/fn (compose A B C) [(g (-> B C)) (f (-> A B))] (-> A C) (lambda [x] (g (f x))))'
    const choice = ['(import dep :as h)',
      '(export/fn run [(flag bool/T)] unit/T',
      '  (let step (h/compose',
      '    (lambda [x] x)',
      '    (let base h/inc',
      '      (match flag (true base) (false (lambda [n] n))))) ()))'].join('\n')
    writeFileSync(file, choice)
    for (const type of ['text/T', 'i32/T']) {
      writeFileSync(dep, `(export/fn inc [(n ${type})] ${type} n)\n${compose}`)
      await compare(true)
      assert.deepEqual(await request('type 3 8'), {ok: true, type: `(-> ${type} ${type})`})
      for (const pos of ['4 14', '6 47']) {
        assert.deepEqual(await request('type ' + pos), {ok: true, type})
      }
    }
    writeFileSync(file, choice.replace('[n] n', '[n] true'))
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:6:38: match arm 2 expects (-> i32/T i32/T), got (-> i32/T bool/T)`)
    writeFileSync(file, choice.replace('true base', 'true (lambda [z] z)'))
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:4:14: cannot infer the type of lambda parameter 'x'. Add an annotation such as '(x i32/T)'`)
    writeFileSync(file, choice)
    await compare(true)
  }
  {
    const twice = '(export/fn (twice A) [(step (-> A A))] (-> A A) (lambda [x] (step (step x))))'
    const choice = ['(import dep :as h)',
      '(export/fn run [(flag bool/T)] unit/T',
      '  (let f (h/twice (if flag h/inc (lambda [x] x))) ()))'].join('\n')
    writeFileSync(file, choice)
    for (const type of ['bool/T', 'i32/T']) {
      writeFileSync(dep, `(export/fn inc [(n ${type})] ${type} n)\n${twice}`)
      await compare(true)
      assert.deepEqual(await request('type 3 8'), {ok: true, type: `(-> ${type} ${type})`})
      assert.deepEqual(await request('type 3 43'), {ok: true, type})
    }
    const conflict = choice.replace('[x] x', '[x] false')
    writeFileSync(file, conflict)
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:3:34: argument 3 of 'if' expects (-> i32/T i32/T), got (-> i32/T bool/T)`)
    writeFileSync(file, conflict.replace('h/inc', '(lambda [(n i32/T)] true)'))
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:3:19: argument 1 of 'h/twice' expects (-> i32/T i32/T), got (-> i32/T bool/T)`)
    writeFileSync(file, choice)
    await compare(true)
  }
  {
    const choice = ['(import dep :as h)',
      '(export/fn run [(flag bool/T)] unit/T',
      '  (let step (if flag (lambda [x] x) h/known) ()))'].join('\n')
    writeFileSync(file, choice)
    for (const ty of ['bool/T', 'text/T', 'i32/T']) {
      writeFileSync(dep, `(export/fn known [(x ${ty})] ${ty} x)\n(export/fn (id A) [(x A)] A x)`)
      await compare(true)
      assert.deepEqual(await request('type 3 31'), {ok: true, type: ty})
      for (const column of [8, 37]) {
        assert.deepEqual(await request(`type 3 ${column}`), {ok: true, type: `(-> ${ty} ${ty})`})
      }
    }
    writeFileSync(file, choice.replace('[x] x', '[x] false'))
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:3:41: argument 3 of 'if' expects (-> i32/T bool/T), got (-> i32/T i32/T)`)
    writeFileSync(file, choice.replace('(lambda [x] x) h/known', 'h/id h/id'))
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:3:22: cannot infer type argument 'A' for 'h/id'`)
    writeFileSync(file, choice.replace('(lambda [x] x)', 'h/id'))
    await compare(true)
    assert.deepEqual(await request('type 3 22'), {ok: true, type: '(-> i32/T i32/T)'})
  }
  {
    const choice = ['(export/fn run [(flag bool/T)] unit/T',
      '  (let step (if flag',
      '    (lambda [x] x)',
      '    (lambda [(x i32/T)] x))',
      '    ()))'].join('\n')
    for (const ty of ['i32/T', 'bool/T', 'text/T']) {
      writeFileSync(file, choice.replace('i32/T', ty))
      await compare(true)
      assert.deepEqual(await request('type 2 8'), {ok: true, type: `(-> ${ty} ${ty})`})
      for (const column of [14, 17]) {
        assert.deepEqual(await request(`type 3 ${column}`), {ok: true, type: ty})
      }
    }
    writeFileSync(file, choice.replace('[x]', '[(x bool/T)]'))
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:4:5: argument 3 of 'if' expects (-> bool/T bool/T), got (-> i32/T i32/T)`)
    writeFileSync(file, choice.replace('[(x i32/T)]', '[x]'))
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:3:14: cannot infer the type of lambda parameter 'x'. Add an annotation such as '(x i32/T)'`)
    writeFileSync(file, choice)
    await compare(true)
  }
  {
    writeFileSync(dep, '(export/fn (invoke T U) [(step (-> T U)) (value T)] U (step value))')
    const choice = ['(import dep :as h)',
      '(export/fn run [(flag bool/T)] unit/T',
      '  (let answer (h/invoke',
      '    (if flag (lambda [x] x) (lambda [x] false)) 42) ()))'].join('\n')
    for (const value of ['true', '42', 'false']) {
      writeFileSync(file, choice.replace('42', value))
      await compare(value !== '42')
      if (value === '42') {
        assert.equal((await request()).diagnostic,
          `${file}:4:29: argument 3 of 'if' expects (-> i32/T i32/T), got (-> i32/T bool/T)`)
      } else {
        assert.deepEqual(await request('type 3 8'), {ok: true, type: 'bool/T'})
      }
    }
    writeFileSync(file, choice.replace('[x] false', '[x] x'))
    await compare(true)
    assert.deepEqual(await request('type 3 8'), {ok: true, type: 'i32/T'})
  }
  {
    const discard = ['(fn keep [(_ i32/T) (_ bool/T) (x i32/T)] i32/T x)',
      '(fn run [] i32/T',
      '  (let f (lambda [(_ i32/T) (_ bool/T)] 42)',
      '    (keep 1 true (f 1 false))))'].join('\n')
    writeFileSync(file, discard)
    await compare(true)
    for (const [pos, type] of [['1 12', 'i32/T'], ['1 22', 'bool/T'],
      ['3 20', 'i32/T'], ['3 30', 'bool/T'], ['3 8', '(-> i32/T bool/T i32/T)']]) {
      assert.deepEqual(await request('type ' + pos), {ok: true, type})
    }
    writeFileSync(file, discard.replace('42', '_'))
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:3:${discard.split('\n')[2].indexOf('42') + 1}: unbound name '_'`)
    writeFileSync(file, discard.replace('(_ i32/T) (_ bool/T)] 42', '(n i32/T) (_ bool/T)] n'))
    await compare(true)
    assert.deepEqual(await request('type 3 8'), {ok: true, type: '(-> i32/T bool/T i32/T)'})
  }
  {
    // Change only the body, retaining the same enclosing signature.
    const inferredRaise = ['(import std/result :as r)',
      '(fn make [] (-> bool/T (r/T i32/T text/T))',
      '  (let f (lambda [(bad bool/T)]',
      '      (if bad (raise "stop") (variant (r/T i32/T text/T) Ok 42)))',
      '    f))'].join('\n')
    writeFileSync(file, inferredRaise)
    await compare(true)
    const inferredType = {ok: true, type: '(-> bool/T (r/T i32/T text/T))'}
    assert.deepEqual(await request('type 3 8'), inferredType)
    writeFileSync(file, inferredRaise.replace('"stop"', 'false'))
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:4:22: argument 1 of 'raise' expects text/T, got bool/T`)
    const bareRaise = inferredRaise.replace('(variant (r/T i32/T text/T)', '(variant r/T')
    writeFileSync(file, bareRaise)
    await compare(true)
    assert.deepEqual(await request('type 3 8'), inferredType)
    writeFileSync(file, bareRaise.replace('(raise "stop") (variant r/T Ok 42)',
      '(variant r/T Ok 42) (raise "stop")'))
    await compare(true)
    assert.deepEqual(await request('type 3 8'), inferredType)
  }
  {
    const propagate = ['(import std/result :as r)',
      '(fn run [] unit/T',
      '  (let f (lambda [(x (r/T i32/T text/T))]',
      '      (let n (try/result x) (variant r/T Ok (> n 0))))',
      '    ()))'].join('\n')
    for (const error of ['text/T', 'bool/T', 'text/T']) {
      writeFileSync(file, propagate.replace('text/T', error))
      await compare(true)
      assert.deepEqual(await request('type 3 8'),
        {ok: true, type: `(-> (r/T i32/T ${error}) (r/T bool/T ${error}))`})
    }
  }
  {
    const chain = ['(import std/result :as r)',
      '(fn run [(x (r/T i32/T text/T))] unit/T',
      '  (let changed (r/and-then x',
      '    (lambda [n] (variant r/T Ok (> n 0))))',
      '    ()))'].join('\n')
    for (const error of ['text/T', 'i32/T']) {
      writeFileSync(file, chain.replace('text/T', error))
      await compare(true)
      assert.deepEqual(await request('type 3 8'),
        {ok: true, type: `(r/T bool/T ${error})`})
    }
    writeFileSync(file, chain.replace('Ok (> n 0)', 'Err false'))
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:4:34: argument 1 of 'Err' expects text/T, got bool/T`)
  }
  {
    const choose = ['(import std/result :as r)',
      '(fn (choose A E) [(first (-> i32/T (r/T A E))) (second (-> i32/T (r/T A E))) (ok bool/T)] (r/T A E)',
      '  (if ok (first 42) (second 0)))',
      '(fn run [(ok bool/T)] unit/T',
      '  (let changed (choose (lambda [n] (variant r/T Ok n))',
      '    (lambda [n] (variant r/T Err "stop")) ok) ()))'].join('\n')
    writeFileSync(file, choose)
    await compare(true)
    assert.deepEqual(await request('type 5 8'), {ok: true, type: '(r/T i32/T text/T)'})
    writeFileSync(file, choose.replace('Err "stop"', 'Ok n'))
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:5:45: cannot infer type argument 'E' for 'r/T'`)
    writeFileSync(file, choose.replace('Ok n', 'Err false').replace('Err "stop"', 'Ok n'))
    await compare(true)
    assert.deepEqual(await request('type 5 8'), {ok: true, type: '(r/T i32/T bool/T)'})
  }
  {
    const fields = ['(import std/result :as r)',
      '(struct (Cases A E) [(ok (-> i32/T (r/T A E))) (bad (-> text/T (r/T A E)))])',
      '(fn run [] unit/T',
      '  (let cases (new Cases {',
      '    bad (lambda [s] (variant r/T Err s))',
      '    ok (lambda [n] (variant r/T Ok n))}) ()))'].join('\n')
    writeFileSync(file, fields)
    await compare(true)
    assert.deepEqual(await request('type 4 8'), {ok: true, type: '(Cases i32/T text/T)'})
    writeFileSync(file, fields.replace('Ok n', 'Err "also"'))
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:5:30: cannot infer type argument 'Item' for 'r/T'`)
    writeFileSync(file, fields.replace('Ok n', 'Ok (> n 0)'))
    await compare(true)
    assert.deepEqual(await request('type 4 8'), {ok: true, type: '(Cases bool/T text/T)'})
  }
  {
    const callbacks = ['(import std/result :as r)',
      '(fn run [] unit/T',
      '  (let actions (array/literal (-> i32/T (r/T _ _))',
      '    (lambda [n] (variant r/T Ok n))',
      '    (lambda [n] (variant r/T Err "bad"))) ()))'].join('\n')
    writeFileSync(file, callbacks)
    await compare(true)
    assert.deepEqual(await request('type 3 8'),
      {ok: true, type: '(array/T (-> i32/T (r/T i32/T text/T)))'})
    writeFileSync(file, callbacks.replace('Err "bad"', 'Ok 42'))
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:4:26: cannot infer type argument 'E' for 'r/T'`)
    writeFileSync(file, callbacks.replace('(-> i32/T (r/T _ _))', '_')
      .replace('Ok n', 'Err false').replace('Err "bad"', 'Ok n')
      .replace('lambda [n]', 'lambda [(n i32/T)]'))
    await compare(true)
    assert.deepEqual(await request('type 3 8'),
      {ok: true, type: '(array/T (-> i32/T (r/T i32/T bool/T)))'})
  }
}
// These patterns inspect at most two elements.
// Length three represents every longer array, so enumeration covers every distinguishable input.
async function checkArrayCoverage() {
  const inputs = [[]]
  for (let n = 0; n < 3; n++) {
    for (const xs of inputs.filter(xs => xs.length === n)) {
      inputs.push([...xs, true], [...xs, false])
    }
  }
  const patterns = []
  for (const prefix of [[], [true], [false], ['_'], [true, '_'], ['_', false], ['_', '_']]) {
    for (const rest of [false, true]) {
      const form = [':array', ...prefix, ...(rest ? [':rest'] : [])].join(' ')
      const matches = xs => (rest ? xs.length >= prefix.length : xs.length === prefix.length) &&
        prefix.every((item, i) => item === '_' || xs[i] === item)
      patterns.push({form, matches})
    }
  }
  for (const first of patterns) {
    const remaining = inputs.filter(xs => !first.matches(xs))
    for (const second of patterns) {
      const arms = `((${first.form}) 1) ((${second.form}) 2)`
      writeFileSync(file, `(fn f [(xs (array/T bool/T))] i32/T (match xs ${arms}))`)
      const reply = await request()
      if (!remaining.some(second.matches)) {
        assert.match(reply.diagnostic, /unreachable match pattern/, arms)
      } else if (!remaining.every(second.matches)) {
        assert.match(reply.diagnostic, /is missing case/, arms)
      } else {
        assert.deepEqual(reply, {ok: true}, arms)
      }
    }
  }
}

async function checkPatterns() {
  await checkArrayCoverage()
  // Keep the written type fixed while the preferred alias and second constructor change.
  const branch = '  (match value ((Empty) 0) ((Item x) x)))'
  for (const [alias, name, payload] of [
    ['a', 'Item', 'i32/T'], ['a', 'Gone', 'i32/T'], ['b', 'Gone', 'i32/T'],
    ['dep', 'Gone', 'i32/T'], ['dep', 'Item', 'f32/T'], ['dep', 'Item', 'i32/T'],
  ]) {
    writeFileSync(file, `(import dep :as z) (import dep :as ${alias})\n(fn read [(value z/T)] i32/T\n${branch}`)
    const declaration = `(export/enum T (Empty) (${name} ${payload}))`
    writeFileSync(dep, declaration)
    const ok = name === 'Item' && payload === 'i32/T'
    await compare(ok)
    if (name !== 'Item') {
      assert.equal((await request()).diagnostic,
        `${file}:3:${branch.indexOf('Item') + 1}: unknown case 'Item' for ${alias}/T`)
    } else if (ok) {
      assert.deepEqual(await request('type 3 ' + (branch.lastIndexOf('x') + 1)), {ok: true, type: payload})
      for (const label of ['Empty', 'Item']) {
        assert.deepEqual(await request('definition 3 ' + (branch.indexOf(label) + 1)),
          {ok: true, definition: `${dep}:1:${declaration.indexOf(label) + 1}`})
      }
    } else {
      assert.match((await request()).diagnostic, /f32\/T/)
    }
  }
  // Narrowing an imported record preserves both field and local source locations.
  const row = '(export/struct (Row A) [(value A)])'
  for (const [subject, pattern, fallback] of [
    ['(Nullable (d/Row i32/T))', 'non-null', ''],
    ['(Nullable eq/T)', ':is (d/Row i32/T)', ' (_ -1)'],
  ]) {
    const arm = `    ((${pattern} {value item}) item)${fallback}))`
    writeFileSync(file, `(import dep :as d)\n(fn read [(x ${subject})] i32/T\n  (match x\n    (null 0)\n` + arm)
    for (const opaque of [false, true, false]) {
      writeFileSync(dep, opaque ? row.replace('struct', 'struct/opaque') : row)
      await compare(!opaque, opaque ? `${file}:5:${arm.indexOf('{') + 1}: opaque record '(d/Row i32/T)'` : undefined)
      if (opaque) {
        assert.match((await request()).diagnostic, /opaque/i)
        continue
      }
      const body = '5 ' + (arm.lastIndexOf('item') + 1)
      assert.deepEqual(await request('type ' + body), {ok: true, type: 'i32/T'})
      assert.deepEqual(await request('definition ' + body),
        {ok: true, definition: file + ':5:' + (arm.indexOf('item') + 1)})
      assert.deepEqual(await request('definition 5 ' + (arm.indexOf('value') + 1)),
        {ok: true, definition: dep + ':1:' + (row.indexOf('value') + 1)})
    }
  }
  // The imported field type stays i32/T while its storage width changes.
  const match = '  (match x ({tag (:as (:range 0 255) code)} code)))'
  writeFileSync(file, '(import dep :as d)\n(fn read [(x (d/Row bool/T))] i32/T\n' + match)
  const use = match.lastIndexOf('code') + 1
  for (const [storage, missing] of [
    [':packed 8', null], [':packed 16', 256], ['', -2147483648], [':packed 8', null],
  ]) {
    writeFileSync(dep, `(export/struct (Row A) [(tag i32/T ${storage}) (data A)])`)
    await compare(missing === null)
    const reply = await request('type 3 ' + use)
    if (missing === null) {
      assert.deepEqual(reply, {ok: true, type: 'i32/T'})
      assert.deepEqual(await request('definition 3 ' + use),
        {ok: true, definition: file + ':3:' + (match.indexOf('code') + 1)})
    } else {
      assert.equal(reply.ok, false)
      assert.ok(reply.diagnostic.endsWith(`missing case {tag ${missing}}`), reply.diagnostic)
    }
  }
  // A byte and an i32 have the same binding type but different coverage.
  for (const [type, kind, limit, error] of [
    ['byte-array/T', 'bytes', 255, null],
    ['(array/T i32/T)', 'array', 255, 'missing case'],
    ['byte-array/T', 'bytes', 256, 'expected a byte pattern from 0 through 255'],
    ['byte-array/T', 'bytes', 254, 'missing case (:bytes 255)'],
    ['byte-array/T', 'bytes', 255, null],
  ]) {
    const arm = `    ((:${kind} (:as (:range 0 ${limit}) first) :rest) first)`
    writeFileSync(file, `(fn read [(xs ${type})] i32/T\n  (match xs\n    ((:${kind}) 0)\n${arm}))`)
    const column = arm.lastIndexOf('first') + 1
    if (error) {
      const reply = await request('type 4 ' + column)
      assert.equal(reply.ok, false)
      assert.ok(reply.diagnostic.includes(error), reply.diagnostic)
      assert.deepEqual(reply, await request())
    } else {
      assert.deepEqual(await request('type 4 ' + column), {ok: true, type: 'i32/T'})
      assert.deepEqual(await request('definition 4 ' + column),
        {ok: true, definition: file + ':4:' + (arm.indexOf('first') + 1)})
    }
  }
  {
    const choice = '    (if n (array/literal _) (match n (true (array/literal _)) (_ (return 0))))'
    writeFileSync(file, [
      '(import std/pair :as p) (import dep)',
      '(fn (choose A B) [(row (p/T A B)) (other A)] A (get row first))',
      '(fn f [(n bool/T)] i32/T',
      '  (let xs (choose (p/make (let n (bool/! n)',
      choice + ') true) (dep/values)) (array/length xs)))',
    ].join('\n'))
    for (const type of ['bool/T', 'i32/T']) {
      writeFileSync(dep, `(export/fn values [] (array/T ${type}) (array/literal _))`)
      await compare(true)
      for (const marker of choice.matchAll(/_\)/g)) {
        assert.deepEqual(await request(`type 5 ${marker.index + 1}`), {ok: true, type})
      }
    }
  }
  {
    const left = '    (p/make (do () (array/literal _)) (array/literal _ true))'
    writeFileSync(file, [
      '(import std/pair :as p) (import dep)',
      '(struct (Rows A B) [(left (p/T A B)) (right (p/T A B))])',
      '(fn run [] i32/T',
      '  (let r (new Rows',
      left,
      '    (p/make (dep/values) (array/literal _))) 42))',
    ].join('\n'))
    for (const type of ['i32/T', 'bool/T']) {
      writeFileSync(dep, `(export/fn values [] (array/T ${type}) (array/literal _))`)
      await compare(true)
      assert.deepEqual(await request(`type 5 ${left.indexOf('_') + 1}`), {ok: true, type})
    }
  }
  {
    const header = '(import std/pair :as p)\n(export/fn (choose A B) [(row (p/T A B)) (fallback A)] A (get row first))\n'
    const begin = '  (let xs (choose (p/make (array/literal _) true) '
    for (const [fallback, type] of [['(array/literal _ 42)', 'i32/T'], ['false', null], ['(array/literal _ true)', 'bool/T']]) {
      writeFileSync(file, header + '(fn f [] i32/T\n' + begin + fallback + ') (array/length xs)))')
      await compare(type !== null)
      if (type) {
        assert.deepEqual(await request(`type 4 ${begin.indexOf('_') + 1}`), {ok: true, type})
      } else {
        assert.deepEqual(await request(), {ok: false, diagnostic:
          `${file}:4:${begin.indexOf('array/literal') + 1}: expected bool/T, got an array literal`})
      }
    }
  }
  {
    const header = '(import std/pair :as p)\n(export/fn (first A B) [(row (p/T A B))] A (get row first))\n'
    const body = '  (first (p/make (array/literal _) true)))'
    for (const type of ['i32/T', 'bool/T']) {
      writeFileSync(file, header + `(fn run [] (array/T ${type})\n` + body)
      await compare(true)
      assert.deepEqual(await request(`type 4 ${body.indexOf('_') + 1}`), {ok: true, type})
    }
    const row = '  (array/literal (p/T _ _) (p/make true 42)))'
    writeFileSync(file, header + '(fn f [] (array/T (p/T bool/T i32/T))\n' + row)
    await compare(true)
    assert.deepEqual(await request('type 4 23'), {ok: true, type: 'bool/T'})
    assert.deepEqual(await request('type 4 25'), {ok: true, type: 'i32/T'})
  }
  writeFileSync(file, '(import dep)')
  {
    const header = '(import std/pair :as p)\n(export/fn f [] i32/T\n'
    for (const item of ['bool/T', '_', 'i32/T']) {
      const line = `  (let ([[xs n] ok] (p/T (p/T (array/T ${item}) _) _)) (p/make (p/make (array/literal _) 42) true) n))`
      writeFileSync(dep, header + line)
      await compare(item !== '_')
      if (item === '_') {
        const column = line.lastIndexOf('_') + 1
        assert.deepEqual(await request(), {ok: false, diagnostic:
          `${dep}:3:${column}: cannot infer array element type, replace '_' with an element type`})
      }
    }
  }
  {
    const header = '(import std/pair :as p)\n(export/fn f [] i32/T\n'
    for (const [pattern, item, reason] of [
      ['[xs n]', 'i32/T', null],
      ['[xs n]', '_', "cannot infer array element type, replace '_' with an element type"],
      ['[n n]', 'bool/T', "duplicate binding 'n'"],
      ['{first xs second n}', 'bool/T', null],
    ]) {
      const line = `  (let/* [((${pattern} (p/T (array/T ${item}) _)) (p/make (array/literal _) 42))] n))`
      writeFileSync(dep, header + line)
      await compare(!reason)
      if (reason) {
        const column = (item === '_' ? line.lastIndexOf('_') : line.indexOf('n]')) + 1
        assert.deepEqual(await request(), {ok: false, diagnostic: `${dep}:3:${column}: ${reason}`})
      }
    }
  }
  {
    const header = '(import std/pair)\n(export/struct Row [(x (pair/T i32/T i32/T))])\n(export/fn f [(r Row)] i32/T\n'
    for (const [pattern, token, reason] of [
      ['{x [a]}', '[', 'pair pattern expects two entries, got 1. Use [left right]'],
      ['{x [a :b]}', ':b', "unexpected keyword ':b' in pair pattern. Use a name, _ or a nested pattern"],
      ['{x [a b]}', null, null],
      ['{x}', 'x', "field 'x' needs a binding. Use {:x} or {x name}"],
      ['{:x}', null, null],
      ['{x value}', null, null],
    ]) {
      const line = `  (let {:x} r (let ${pattern} r 0)))`
      writeFileSync(dep, header + line)
      await compare(!reason)
      if (reason) assert.deepEqual(await request(), {ok: false, diagnostic:
        `${dep}:4:${line.lastIndexOf(token) + 1}: ${reason}`})
    }
  }
  // Identical bracket groups have distinct source positions.
  // Recheck after moving the second occurrence and after repairing its input type.
  {
    const prefix = '(import std/pair)\n(fn f [] i32/T (let [a b] (pair/make 1 2)\n'
    for (const [indent, value] of [[2, '42'], [6, 'true'], [6, '(pair/make a b)'], [2, '42']]) {
      writeFileSync(dep, prefix + ' '.repeat(indent) + `(let [a b] ${value} a)))`)
      const ok = value.startsWith('(')
      await compare(ok)
      if (!ok) {
        const actual = value === '42' ? 'i32/T' : 'bool/T'
        assert.deepEqual(await request(), {ok: false, diagnostic:
          `${dep}:3:${indent + 6}: pattern expects pair/T, got ${actual}`})
      }
    }
  }
  {
    const header = '(export/struct Row [(x i32/T) (n i32/T)])\n(export/fn f [(r Row)] i32/T\n'
    for (const [pattern, token, reason] of [
      ['x n :n', ':n', "duplicate binding 'n'"],
      ['n x :n', ':n', "duplicate field 'n' in record pattern"],
      [':n x n', 'n', "duplicate binding 'n'"],
      [':n x _', null, null],
      [':n :n', ':n', "duplicate field 'n' in record pattern"],
    ]) {
      const line = `  (let {${pattern}} r n))`
      writeFileSync(dep, header + line)
      await compare(!reason)
      if (reason) assert.deepEqual(await request(), {ok: false, diagnostic:
        `${dep}:3:${line.lastIndexOf(token, line.indexOf('}')) + 1}: ${reason}`})
    }
  }
}

async function checkPropagation() {
  for (const [module, alias, type, keyword] of [
    ['option', 'o', '(o/T i32/T)', 'try/option'],
    ['result', 'r', '(r/T i32/T bool/T)', 'try/result'],
  ]) {
    const prefix = '(import std/' + module + ' :as ' + alias + ')\n'
    const wrongReturn = `(fn bad [(v ${type})] i32/T (${keyword} v))`
    writeFileSync(file, prefix + wrongReturn)
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:2:${wrongReturn.indexOf(keyword) + 1}: '${keyword}' requires a function or lambda returning ${alias}/T, got i32/T`)
    const wrongOperand = `(fn bad [] ${type} (${keyword} false))`
    writeFileSync(file, prefix + wrongOperand)
    await compare(false)
    assert.equal((await request()).diagnostic,
      `${file}:2:${wrongOperand.indexOf('false') + 1}: argument 1 of '${keyword}' expects ${alias}/T, got bool/T`)
  }
  writeFileSync(file, '(import std/result :as r)\n(fn bad [] i32/T (raise 1))')
  await compare(false)
  assert.equal((await request()).diagnostic,
    `${file}:2:19: 'raise' requires a function or lambda returning r/T, got i32/T`)
  const raising = '(import std/result :as r)\n(fn run [] (r/T i32/T text/T)\n  (raise false))'
  writeFileSync(file, raising)
  await compare(false)
  assert.equal((await request()).diagnostic,
    `${file}:3:10: argument 1 of 'raise' expects text/T, got bool/T`)
  writeFileSync(file, raising.replace('false', '"bad"'))
  await compare(true)
  assert.deepEqual(await request('type 3 4'), {ok: true, type: null})
  // A warm checker must use the alias and result type at the propagation site.
  const forward = [
    '(import std/result :as r)', '(import std/option :as maybe)', '(import std/pair :as p)',
    '(export/fn (forward A) [(x (r/T A (maybe/T bool/T)))] (r/T A (p/T i32/T text/T))',
    '  (variant r/T Ok (try/result x)))'
  ].join('\n')
  writeFileSync(file, '(import std/option :as other) (import dep)')
  writeFileSync(dep, forward)
  await compare(false)
  assert.equal((await request()).diagnostic,
    `${dep}:5:31: 'try/result' cannot propagate (maybe/T bool/T) because this function returns errors of type (p/T i32/T text/T)`)
  writeFileSync(dep, forward.replace('(p/T i32/T text/T)', '(maybe/T bool/T)'))
  await compare(true)
  writeFileSync(dep, forward.replaceAll('maybe', 'opt'))
  await compare(false)
  assert.equal((await request()).diagnostic,
    `${dep}:5:31: 'try/result' cannot propagate (opt/T bool/T) because this function returns errors of type (p/T i32/T text/T)`)
  writeFileSync(file, ['(import std/result :as r)',
    '(fn make [(v (r/T i32/T bool/T))] (-> (r/T i32/T text/T))',
    '  (lambda [] (r/T i32/T text/T)',
    '    (variant r/T Ok (try/result v))))'].join('\n'))
  await compare(false)
  assert.equal((await request()).diagnostic,
    `${file}:4:33: 'try/result' cannot propagate bool/T because this lambda returns errors of type text/T`)
  writeFileSync(file, ['(import std/result :as r)',
    '(fn get-it [] (r/T i32/T bool/T) (variant r/T Ok 1))',
    '(fn run [] (r/T i32/T text/T)',
    '  (let n (try/result (get-it)) (variant r/T Ok n)))'].join('\n'))
  await compare(false)
  assert.equal((await request()).diagnostic,
    `${file}:4:22: 'try/result' cannot propagate bool/T because this function returns errors of type text/T`)
  // The error returned by the fallback can change independently of the option.
  writeFileSync(file, [
    '(import dep :as d)',
    '(import std/option :as o)',
    '(import std/result :as r)',
    '(fn run [(v (o/T i32/T))] (r/T i32/T text/T)',
    '  (variant r/T Ok (try/option v :error (d/reason))))',
  ].join('\n'))
  for (const ty of ['text/T', 'bool/T', 'text/T']) {
    writeFileSync(dep, `(export/fn reason [] ${ty} ${ty === 'text/T' ? '"missing"' : 'false'})`)
    await compare(ty === 'text/T')
  }
  // A change to the mapper signature can invalidate the propagation site.
  for (const output of ['text/T', 'bool/T', 'text/T']) {
    const value = output === 'text/T' ? '"bad"' : 'false'
    writeFileSync(dep, `(export/fn describe [(code i32/T)] ${output} ${value})`)
    writeFileSync(file, [
      '(import dep :as d)',
      '(import std/result :as r)',
      '(fn run [(x (r/T i32/T i32/T))] (r/T i32/T text/T)',
      '  (variant r/T Ok (try/result x :map-error d/describe)))',
    ].join('\n'))
    await compare(output === 'text/T')
  }
}
async function checkLibraryItems() {
  async function reject(code, message) {
    writeFileSync(file, code)
    await compare(false)
    assert.deepEqual(await request(), {ok: false, diagnostic: file + ':' + message})
  }

  // Both forms need the pair to implement the trait before checking the predicate.
  for (const input of ['_', '(_ i32/T)']) {
    await reject(`(import std/fold :as f)
(import std/pair :as p)
(fn bad [] i32/T (f/count-if (p/make 1 true) (lambda [${input}] true)))`,
    "3:19: 'f/count-if' requires (p/T i32/T bool/T) to implement f/Foldable")
  }
  writeFileSync(file, `(import std/fold :as f)
(import std/pair :as p)
(fn run [] i32/T (f/count-if (p/make 1 2) (lambda [x] (> x 0))))`)
  await compare(true)

  // With a valid receiver the diagnostic belongs inside the callback.
  const mismatch = "argument 2 of '+' expects i32/T, got bool/T"
  await reject(`(import std/fold :as f)
(fn run [] i32/T
  (f/left (array/literal _ true) 0 (lambda [n x] (+ n x))))`, '3:55: ' + mismatch)
  await reject(`(import std/fold :as f)
(import std/result)
(fn run [] (result/T i32/T bool/T)
  (f/try-left (array/literal _ true) 0
    (lambda [n x] (variant result/T Ok (+ n x)))))`, '5:45: ' + mismatch)
  await reject(`(import std/fold :as f)
(import std/result :as r)
(fn run [(xs (array/T (r/T bool/T text/T)))] unit/T
  (do (f/try-values xs 0
    (lambda [n x] (variant r/T Ok (+ n x)))) ()))`, '5:40: ' + mismatch)

  const header = '(import std/json)\n(import std/map)\n(export/struct Token [])\n'
  await reject(header + '(fn bad [(m (map/T i32/T bool/T))] json/T (json/of m))',
    "4:44: 'json/of' requires (map/T i32/T bool/T) to implement json/Encode")
  await reject(header + '(fn bad [(m (map/T text/T (array/T Token)))] json/T (json/of m))',
    "4:54: 'json/of' requires Token to implement json/Encode\n" +
    '  required by json/Encode for (array/T Token)\n  required by json/Encode for (map/T text/T (array/T Token))')
  await reject(header + '(fn bad [(m json/T)] (map/T bool/T i32/T) (match ((json/decode (map/T bool/T i32/T)) m) ((Ok v) v) (_ (trap))))',
    "4:52: 'json/decode' requires (map/T bool/T i32/T) to implement json/Decode")
}

async function checkAliasChain() {
  const chain = Array.from({length: 10000}, (_, i) => `(type/alias A${i} A${i + 1})\n`).join('')
  function edit(target, value = '42') {
    writeFileSync(file, chain + `(type/alias A10000 ${target})\n(fn answer [] A0 ${value})\n(export "answer" answer)`)
  }
  edit('i32/T')
  assert.deepEqual(await request(), {ok: true})
  assert.deepEqual(await request('definition 5000 20'), {ok: true, definition: `${file}:5001:13`})
  const output = join(dir, 'alias.wasm')
  const built = spawnSync(dx, ['build', ...selected, '--module', file, '-o', output], {encoding: 'utf8'})
  assert.equal(built.status, 0, built.stderr)
  const instance = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(output)))
  assert.equal(instance.exports.answer(), 42)
  edit('A9998')
  assert.equal((await request()).diagnostic,
    `${file}:10001:20: cyclic type alias: A9998 -> A9999 -> A10000 -> A9998`)
  edit('bool/T')
  assert.equal((await request()).ok, false)
  edit('bool/T', 'true')
  assert.deepEqual(await request(), {ok: true})

  // Change only the defining namespace while retaining both the alias and its caller.
  writeFileSync(join(dir, 'bridge.dx'), '(import dep) (export/type Wrapped dep/T)', {flag: 'wx'})
  writeFileSync(file, '(import bridge) (fn f [] bridge/Wrapped (new bridge/Wrapped))')
  for (const tag of ['struct', 'struct/opaque', 'struct']) {
    writeFileSync(dep, `(export/${tag} Secret []) (export/type T Secret)`)
    const expected = tag === 'struct' ? {ok: true}
      : {ok: false, diagnostic: `${file}:1:46: opaque record 'dep/Secret'`}
    assert.deepEqual(await request(), expected)
  }
}

async function checkItems() {
  await checkAliasChain()
  await checkLibraryItems()
  // Change the shape and element independently while retaining the caller.
  const call = '(fn run [] _ (forward 0))'
  const read = '(fn (head E (T (d/Read (Item (array/T E))))) [(x T)] E (array/get (method d/Read get x) 0))'
  const forward = '(export/fn (forward A (B (d/Read (Item (array/T A))))) [(x B)] A (head x))'
  writeFileSync(file, ['(import dep :as d)', read, forward, call].join('\n'))
  for (const [item, value, element] of [
    ['(array/T i32/T)', '(array/literal _ 42)', 'i32/T'],
    ['i32/T', '42', null],
    ['(array/T bool/T)', '(array/literal _ true)', 'bool/T'],
    ['(array/T i32/T)', '(array/literal _ 42)', 'i32/T'],
  ]) {
    writeFileSync(dep, [
      '(export/trait Read (type Item) (get [Self] Item))',
      `(export/fn get-value [(x i32/T)] ${item} ${value})`,
      `(impl Read i32/T (type Item ${item}) (get get-value))`,
    ].join('\n'))
    await compare(element !== null)
    if (element) {
      assert.deepEqual(await request('type 4 ' + (call.indexOf('forward') + 1)),
        {ok: true, type: `(-> i32/T ${element})`})
    } else {
      assert.equal((await request()).diagnostic,
        `${file}:4:15: expected 'Item' of 'd/Read' to be (array/T A), got i32/T`)
    }
  }
  for (const declaration of [
    read.replace('head E', 'head').replace('))) [(x', ')) E) [(x'),
    read.replace('array/get', 'array/length').replace(' x) 0', ' x)'),
    read,
  ]) {
    writeFileSync(file, ['(import dep :as d)', declaration, forward, call].join('\n'))
    await compare(declaration === read)
  }
  // Matching the first slot must not commit E before the rest of the function type agrees.
  for (const [expression, name] of [
    ['(extract 0)', 'extract'],
    ['((extract _ _) 0)', 'extract'],
    ['(method Use run true 0)', 'run'],
  ]) {
    const use = `(fn call [] _ ${expression})`
    writeFileSync(file, [
      '(import dep :as d)',
      '(fn (extract E (T (d/Read (Item (-> E E))))) [(v T)] E (trap))',
      '(trait Use ((run E (T (d/Read (Item (-> E E))))) [Self T] E))',
      '(fn (work A (B (d/Read (Item (-> A A))))) [(x bool/T) (v B)] A (trap))',
      '(impl Use bool/T (run work))',
      use,
    ].join('\n'))
    for (const [actual, valid] of [
      ['(-> i32/T bool/T)', false], ['(-> bool/T bool/T)', true],
      ['(-> i32/T bool/T i32/T)', false], ['(-> i32/T i32/T)', true],
    ]) {
      writeFileSync(dep, `(export/trait Read (type Item))\n(impl Read i32/T (type Item ${actual}))`)
      await compare(valid)
      if (!valid) assert.equal((await request()).diagnostic,
        `${file}:6:${use.indexOf(name) + 1}: expected 'Item' of 'd/Read' to be (-> E E), got ${actual}`)
    }
  }
  // The receiver explains a deferred lambda's missing input in either argument order.
  for (const first of [true, false]) {
    const params = ['(f (-> E E))', '(v T)']
    const args = ['(lambda [n] n)', '0']
    const order = parts => (first ? parts : parts.reverse()).join(' ')
    const use = `(fn call [] unit/T (pick ${order(args)}))`
    writeFileSync(file, [
      '(import dep :as d)',
      `(fn (pick E (T (d/Read (Item (-> E E))))) [${order(params)}] unit/T ())`,
      use,
    ].join('\n'))
    for (const [actual, inferred] of [
      ['(-> bool/T bool/T)', 'bool/T'], ['(-> bool/T i32/T)', null], ['(-> i32/T i32/T)', 'i32/T'],
    ]) {
      writeFileSync(dep, `(export/trait Read (type Item))\n(impl Read i32/T (type Item ${actual}))`)
      await compare(inferred !== null)
      if (inferred) {
        assert.deepEqual(await request('type 3 ' + (use.indexOf('[n]') + 2)), {ok: true, type: inferred})
      } else {
        assert.equal((await request()).diagnostic,
          `${file}:3:21: expected 'Item' of 'd/Read' to be (-> E E), got ${actual}`)
      }
    }
  }
  // A generic view must follow a changed receiver item across warm queries.
  {
    const call = '(fn run [] _ (v/pack 42))'
    writeFileSync(file, ['(import dep :as v)', call].join('\n'))
    for (const [item, value] of [['bool/T', 'true'], ['i32/T', 'n'], ['bool/T', 'false']]) {
      writeFileSync(dep, [
        '(export/trait Source (type Item) (read [Self] Item))',
        '(export/trait/view (T E) :of (Source (Item E)) :pack pack)',
        `(export/fn read [(n i32/T)] ${item} ${value})`,
        `(impl Source i32/T (type Item ${item}) (read read))`,
      ].join('\n'))
      await compare(true)
      assert.deepEqual(await request('type 2 ' + (call.indexOf('v/pack') + 1)),
        {ok: true, type: `(-> i32/T (v/T ${item}))`})
    }
  }
  // An imported implementation can stop satisfying a fixed view.
  {
    writeFileSync(file, [
      '(import dep :as d)',
      '(trait/view IntSource :of (d/Source (Item i32/T)) :pack pack)',
      '(fn run [] i32/T (method d/Source read (pack 0)))',
    ].join('\n'))
    for (const [item, value] of [['i32/T', '42'], ['bool/T', 'true'], ['i32/T', '43']]) {
      writeFileSync(dep, [
        '(export/trait Source (type Item) (read [Self] Item))',
        `(export/fn read [(x i32/T)] ${item} ${value})`,
        `(impl Source i32/T (type Item ${item}) (read read))`,
      ].join('\n'))
      await compare(item === 'i32/T')
    }
  }
  // A method label in an implementation uses the local receiver and the imported contract, even when the target has never been called.
  {
    for (const [item, value] of [['i32/T', '42'], ['bool/T', 'true'], ['i32/T', '42']]) {
      writeFileSync(dep, '(export/trait Source (type Item) (read [Self] Item))')
      writeFileSync(file, [
        '(import dep :as d)',
        `(fn pick [(x bool/T)] ${item} ${value})`,
        `(impl d/Source bool/T (type Item ${item}) (read pick))`,
      ].join('\n'))
      await compare(true)
      assert.deepEqual(await request('type 3 29'), {ok: true, type: item})
      assert.deepEqual(await request('type 3 43'), {ok: true, type: `(-> bool/T ${item})`})
    }
  }
  // A projected method result must follow edits to the source's item.
  {
    const signature = '  ((peek (S d/Source)) [Self S] (type/of d/Source Item S)))'
    const run = '(fn run [] _ (method Inspect peek 0 true))'
    writeFileSync(file, [
      '(import dep :as d)',
      '(trait Inspect',
      signature,
      '(fn (peek-source (X d/Source)) [(n i32/T) (x X)] (type/of d/Source Item X) (method d/Source read x))',
      '(impl Inspect i32/T (peek peek-source))',
      run,
    ].join('\n'))
    for (const [item, value] of [['i32/T', '42'], ['bool/T', 'false'], ['i32/T', '42']]) {
      writeFileSync(dep, [
        '(export/trait Source (type Item) (read [Self] Item))',
        `(export/fn read [(x bool/T)] ${item} ${value})`,
        `(impl Source bool/T (type Item ${item}) (read read))`,
      ].join('\n'))
      await compare(true)
      assert.deepEqual(await request('type 3 ' + (signature.indexOf('type/of') + 1)),
        {ok: true, type: '(type/of d/Source Item S)'})
      assert.deepEqual(await request('type 6 ' + (run.indexOf('peek') + 1)),
        {ok: true, type: `(-> i32/T bool/T ${item})`})
    }
  }
  // Only the imported source changes.
  // The method must use each concrete destination's item, including after an invalid implementation is fixed.
  {
    const use = '(fn run [] unit/T (method Sink copy (new Box 0) true))'
    const main = requirement => [
      '(import dep :as d)',
      '(trait Sink (type Item) ((copy (S (d/Source (Item Item)))) [Self S] unit/T))',
      '(struct (Box S) [(mut value S)])',
      `(fn (write A (B (d/Source (Item ${requirement})))) [(x (Box A)) (y B)] unit/T ())`,
      '(impl Sink Box :params [X] (type Item X) (copy write))',
      use,
    ].join('\n')
    for (const [item, requirement, ok] of [
      ['i32/T', 'A', true],
      ['bool/T', 'A', false],
      ['i32/T', 'A', true],
      ['i32/T', 'i32/T', false],
      ['i32/T', 'A', true],
    ]) {
      writeFileSync(dep, `(export/trait Source (type Item))\n(impl Source bool/T (type Item ${item}))`)
      writeFileSync(file, main(requirement))
      await compare(ok)
      if (requirement !== 'A') assert.equal((await request()).diagnostic,
        `${file}:5:43: implementation requires an additional constraint on associated type 'Item'`)
      if (ok) assert.deepEqual(await request('type 6 ' + (use.indexOf('copy') + 1)),
        {ok: true, type: '(-> (Box i32/T) bool/T unit/T)'})
    }
  }
  // A child signature must follow the current parent across dependency edits.
  {
    writeFileSync(file, [
      '(import dep :as d)',
      '(trait Child :extends d/Base (get [Self] Item))',
      '(fn read [(x i32/T)] i32/T x)',
      '(impl Child i32/T (get read))',
      '(fn run [] i32/T (method Child get 42))',
    ].join('\n'))
    for (const item of ['i32/T', 'bool/T', 'i32/T']) {
      writeFileSync(dep, `(export/trait Base (type Item))\n(impl Base i32/T (type Item ${item}))`)
      await compare(item === 'i32/T')
    }
  }
  // Changing only the associated definition invalidates a constrained call.
  {
    writeFileSync(file, [
      '(import dep :as d)',
      '(fn (known (T d/Read)) [(x T)] unit/T ())',
      '(fn (accept (T (d/Read (Item i32/T)))) [(x T)] unit/T ())',
      '(fn run [] unit/T (do (known 1) (known 2) (accept 0)))',
    ].join('\n'))
    for (const item of ['i32/T', 'bool/T', 'i32/T']) {
      writeFileSync(dep, `(export/trait Read (type Item))\n(impl Read i32/T (type Item ${item}))`)
      await compare(item === 'i32/T')
    }
  }
  // Both sides of a projected equality depend on the imported implementations.
  {
    writeFileSync(file, [
      '(import dep :as d)',
      '(fn (pair (T d/Read) (U (d/Read (Item (type/of d/Read Item T))))) [(x T) (y U)] unit/T ())',
      '(fn run [] unit/T (pair 0 true))',
    ].join('\n'))
    for (const [a, b] of [['i32/T', 'i32/T'], ['i32/T', 'bool/T'], ['bool/T', 'bool/T'], ['i32/T', 'bool/T']]) {
      writeFileSync(dep, [
        '(export/trait Read (type Item))',
        `(impl Read i32/T (type Item ${a}))`,
        `(impl Read bool/T (type Item ${b}))`,
      ].join('\n'))
      await compare(a === b)
    }
  }
  // The implementation alone can change a method's result type.
  {
    const call = '(fn run [] (type/of d/Read Item i32/T) (method d/Read read 0))'
    const wrapper = '(fn (wrap (T d/Read)) [(x T)] _ (array/literal _ (method d/Read read x)))'
    const inferred = '(fn infer [] _ (read-value 0))'
    writeFileSync(file, [
      '(import dep :as d)', call, wrapper, '(fn use [] unit/T (do (wrap 1) ()))',
      '(fn (read-value E (T (d/Read (Item E)))) [(x T)] E (method d/Read read x))',
      inferred,
    ].join('\n'))
    for (const [item, target, value, ok] of [
      ['i32/T', 'i32/T', '42', true],
      ['bool/T', 'i32/T', '42', false],
      ['bool/T', 'bool/T', 'true', true],
      ['i32/T', 'i32/T', '43', true],
    ]) {
      writeFileSync(dep, [
        '(export/trait Read (type Item) (read [Self] Item))',
        `(fn pick [(n i32/T)] ${target} ${value})`,
        `(impl Read i32/T (type Item ${item}) (read pick))`,
      ].join('\n'))
      await compare(ok)
      if (ok) {
        assert.deepEqual(await request('type 2 ' + (call.indexOf('read') + 1)),
          {ok: true, type: `(-> i32/T ${item})`})
        assert.deepEqual(await request('type 2 ' + (call.indexOf('Item') + 1)), {ok: true, type: item})
        assert.deepEqual(await request('type 3 ' + (wrapper.indexOf('_') + 1)),
          {ok: true, type: '(array/T (type/of d/Read Item T))'})
        assert.deepEqual(await request('type 6 ' + (inferred.indexOf('_') + 1)),
          {ok: true, type: item})
        assert.deepEqual(await request('type 4 24'),
          {ok: true, type: `(-> i32/T (array/T ${item}))`})
      }
    }
  }
}
async function checkDerivations() {
  // A private implementation behind an opaque type can change without changing the public signature.
  {
    writeFileSync(file, `(import dep :as m)
(import std/equal)
(fn same [(a m/T)] bool/T :effects [] (equal/same a a))`)
    for (const host of [false, true, false]) {
      writeFileSync(dep, `(import std/equal)
(import std/array)
(struct Key [(n i32/T)])
(export/import/fn signal "env" "signal" [] unit/T)
(fn same-key [(a Key) (b Key)] bool/T
  (do ${host ? '(signal)' : '()'} (= (get a n) (get b n))))
(impl equal/Eq Key (equal same-key))
(export/struct/opaque T [(keys (array/T Key))] :derive [equal/Eq])`)
      await compare(!host)
      if (host) assert.match((await request()).diagnostic,
        /same -> equal\/same -> m\/T -> .* -> m\/same-key -> m\/signal -> env\.signal$/)
    }
    writeFileSync(file, `(import dep :as m)
(import std/default :as d)
(fn config [] m/T :effects [] (d/value))`)
    for (const written of [true, false, true]) {
      writeFileSync(dep, `(import std/default :as d)
(enum Mode (Off))
(export/import/fn signal "env" "signal" [] unit/T)
(fn load [] Mode (do (signal) (variant _ Off)))
(impl d/T Mode (value load))
(export/struct/opaque T [(mode Mode${written ? ' :default (variant _ Off)' : ''})] :derive [d/T])`)
      await compare(written)
      if (!written) assert.match((await request()).diagnostic,
        /config -> d\/value -> m\/T -> m\/load -> m\/signal -> env\.signal$/)
    }
  }
  const imports = '(import std/equal :as e) (import std/hash :as h) (import std/order :as o)'
  const unrelated = '(struct Other [] :derive [e/Eq])'
  for (const [trait, head] of [['h/Hash', '(struct Key []'], ['o/Ord', '(enum Key (Only)']]) {
    const manual = '(fn same [(x Key) (y Key)] bool/T true) (impl e/Eq Key (equal same))'
    for (const [rules, impl] of [[trait, ''], [trait + ' e/Eq', ''], [trait, manual], [trait, ''], ['e/Eq ' + trait, '']]) {
      const line = `${head} :derive [${rules}])`
      writeFileSync(file, [imports, unrelated, line, impl].join('\n'))
      const valid = rules.includes('e/Eq') || !!impl
      await compare(valid, valid ? undefined : `${file}:3:${line.indexOf(trait) + 1}: deriving ${trait} requires Key to implement e/Eq`)
    }
  }
  // Keep the call unchanged while the field responsible for its bound moves.
  writeFileSync(file, [
    '(import dep :as r)',
    '(import std/equal :as e)',
    '(struct Key [])',
    '(fn bad [(x (r/Outer Key))] bool/T (e/same x x))',
  ].join('\n'))
  const cause = `${file}:4:37: 'e/same' requires Key to implement e/Eq`
  const outer = '  required by e/Eq for (r/Outer Key)'
  for (const field of ['old', 'renamed', null, 'old']) {
    writeFileSync(dep, [
      '(import std/equal :as eq)',
      `(export/struct (Inner A) [${field ? '(' + field + ' A)' : ''}] :derive [eq/Eq])`,
      '(export/struct (Outer A) [(nested (Inner A))] :derive [eq/Eq])',
    ].join('\n'))
    await compare(!field, field ? [cause, `  required by e/Eq for (r/Inner Key) (field ${field})`, outer + ' (field nested)'].join('\n') : undefined)
  }
  // A single specialization cannot supply the parent for every receiver.
  const key = '(struct (Key A) [(id A)] :derive [h/Hash])'
  for (const generic of [false, true]) {
    const impl = generic
      ? '(fn (same (A e/Eq)) [(x (Key A)) (y (Key A))] bool/T true) (impl e/Eq Key :params [A] (equal same))'
      : '(fn same [(x (Key i32/T)) (y (Key i32/T))] bool/T true) (impl e/Eq (Key i32/T) (equal same))'
    writeFileSync(file, [imports, key, impl].join('\n'))
    await compare(generic, generic ? undefined : `${file}:2:35: deriving h/Hash requires (Key A) to implement e/Eq`)
  }
}
async function checkGrowth() {
  // An unchanged generic caller must satisfy the current signature of its dependency.
  writeFileSync(file, '(import dep) (fn (wrap B) [(x B)] B (dep/id x))')
  for (const bounded of [false, true, false]) {
    writeFileSync(dep, `(import std/equal) (export/fn (id ${bounded ? '(A equal/Eq)' : 'A'}) [(x A)] A x)`)
    await compare(!bounded)
    if (bounded) {
      assert.equal((await request()).diagnostic, `${file}:1:38: 'dep/id' requires B to implement equal/Eq`)
    }
  }
  // Recheck unused bodies even when the imported entry point keeps its signature.
  writeFileSync(file, source)
  const helper = '(export/enum (Box A) (Wrap A)) (export/fn (id A) [(x A)] A x) '
  const valid = '(export/fn value [] i32/T (id 41))'
  for (const [body, ok, expected] of [
    [valid, true],
    ['(export/fn value [] i32/T (let x 42 (id x)))', true],
    ['(export/fn value [] i32/T false)', false],
    [valid, true],
    [valid + ' (fn (unused A) [(x A)] A 0)', false],
    [valid + ' (fn (grow A) [(x A)] unit/T (grow (variant (Box A) Wrap x)))', false, `${dep}:1:126: expanding generic call is unsupported`],
    [valid, true],
  ]) {
    writeFileSync(dep, helper + body)
    await compare(ok, expected)
  }
  // Changing an alias can turn a finite recursive layout into an unbounded one.
  // Detect it even when no function instantiates the declaration.
  for (const item of ['T', '(array/T T)', 'i32/T', 'T']) {
    writeFileSync(file, `(type/alias (Wrap T) ${item})\n(enum (Tree A) (Next (Tree (Wrap A))))`)
    const growing = item === '(array/T T)'
    await compare(!growing, growing ? `${file}:2:23: expanding generic layout for 'Tree'` : undefined)
  }
  // A change in the other namespace can complete or break a cycle at the same use site.
  const left = join(dir, 'left.dx')
  const right = join(dir, 'right.dx')
  writeFileSync(file, '(import left) (import right)')
  writeFileSync(left, '(import right :as r) (export/struct (A T) [(b (r/B (array/T T)))])', {flag: 'wx'})
  for (const arg of ['i32/T', 'U', 'bool/T']) {
    writeFileSync(right, `(import left :as l) (export/enum (B U) (Next (l/A ${arg})))`)
    await compare(arg !== 'U', arg === 'U' ? `${left}:1:48: expanding generic layout for 'r/B'` : undefined)
  }
  // Keep the caller unchanged while an imported private body selects different instances of the same generic.
  // The boolean instance triggers a growing default that cannot be detected by a symbolic check alone.
  writeFileSync(file, source)
  const dispatch = [
    '(export/trait Measure (read [Self] i32/T :default fallback))',
    '(export/struct (Box A) [(v A)])',
    '(impl Measure Box)',
    '(impl Measure bool/T)',
    '(export/fn plain [(x i32/T)] i32/T x)',
    '(impl Measure i32/T (read plain))',
    '(export/fn (fallback (A Measure)) [(x A)] i32/T (method Measure read (new Box x)))',
    '(export/fn (use (A Measure)) [(x A)] i32/T (method Measure read x))',
    '(export/fn value [] i32/T (local))',
  ].join('\n')
  for (const [arg, ok] of [['1', true], ['2', true], ['true', false], ['3', true]]) {
    writeFileSync(dep, dispatch + `\n(fn local [] i32/T (use ${arg}))`)
    await compare(ok, ok ? undefined : `${dep}:7:49: expanding generic method is unsupported`)
  }
}
async function checkAnnotations() {
  {
    // A writer using the parent view can replace the callback read through the child.
    writeFileSync(file, `(import dep :as p)
(type/alias Hook (FnRef i32/T :effects [p/read]))
(struct Child [(mut run Hook)] :wasm/parent p/Base)
(fn quiet [] i32/T 0)
(fn root [] i32/T :effects [p/read]
  (let child (new Child (ref/func quiet))
    (do
      (set (as p/Base child) slot (ref/func p/read))
      (apply (get child run)))))`)
    for (const bound of [' :effects [read]', ' :effects [tick]', '', ' :effects [read tick]', ' :effects [read]']) {
      writeFileSync(dep, `(export/import/fn read "env" "read" [] i32/T)
(export/import/fn tick "env" "tick" [] i32/T)
(export/struct Base [(mut slot (FnRef i32/T${bound}))] :wasm/open)`)
      const valid = bound === ' :effects [read]'
      await compare(valid, valid ? undefined :
        `${file}:3:21: mutable inherited callback field 'run' must preserve the parent effect bound`)
      if (valid) assert.deepEqual(await request('effects root'), {
        ok: true, effects: '(effects\n  (import/fn "env" "read" (path "root" "p/read")))',
      })
    }
  }
  {
    // Check every host bound, including examples without named documentation tests.
    const guides = fileURLToPath(new URL('../.claude/skills/dx/references/language/', import.meta.url))
    const entry = fileURLToPath(new URL('../tools/guide-example.dx', import.meta.url))
    const reader = join(dir, 'guide-example.wasm')
    execFileSync(dx, ['build', ...selected, entry, '-o', reader])
    const rows = execFileSync('wasmtime', ['run', '--dir', guides + '::.', reader, ':effects ['], {encoding: 'utf8'})
    assert.ok(rows.length, 'expected host-access examples in the language guide')
    for (const row of rows.trimEnd().split('\n')) {
      const {path, line, source} = JSON.parse(row)
      writeFileSync(file, source)
      const reply = await request()
      assert.equal(reply.ok, true, `language/${path}:${line}: ${reply.diagnostic}`)
    }

    // Recheck the nested element even when the imported alias keeps its name.
    writeFileSync(file, `(import dep :as api)
(fn use [(k (-> api/Data (-> api/Data api/Data) api/Data :effects [(row 1)]))
  (x api/Data) (f (-> api/Data api/Data))] api/Data
  :effects [(call f)]
  (k x f))`)
    for (const element of ['i32/T', '(-> i32/T)', 'any/T', 'text/T']) {
      writeFileSync(dep, `(export/type Data (array/T (immutable-array/T ${element})))`)
      const reply = await request()
      if (element === 'i32/T' || element === 'text/T') assert.deepEqual(reply, {ok: true})
      else assert.match(reply.diagnostic, /a callback row requires/)
    }

    // Follow a nested record from a written row through an imported enum.
    writeFileSync(file, `(import dep)
(fn use [(k (-> dep/Event (-> dep/Event dep/Event) dep/Event :effects [(row 1)]))
  (e dep/Event) (f (-> dep/Event dep/Event))] dep/Event
  :effects [(call f)]
  (k e f))`)
    for (const [record, eligible] of [
      ['struct Point [(x i32/T)]', true], ['struct/opaque Point [(x i32/T)]', false],
      ['struct Point [(mut x i32/T)]', true], ['struct Point [(mut x (-> i32/T))]', false],
      ['struct Point [(mut x any/T)]', false], ['struct Point [(x (-> i32/T))]', false],
      ['struct Point [(x i32/T)]', true],
    ]) {
      writeFileSync(dep, `(export/${record})\n(export/enum Event (Move Point))`)
      const reply = await request()
      if (eligible) assert.deepEqual(reply, {ok: true})
      else assert.match(reply.diagnostic, /a callback row requires/)
    }

    // Recheck both the shape and the use of the callback after a dependency edit.
    writeFileSync(file, `(import dep)
(import/fn read "env" "read" [] i32/T)
(fn root [(p dep/Point)] dep/Point :effects []
  (dep/use p (lambda [x] (do (read) x))))`)
    for (const [tag, body] of [
      ['struct', 'p'], ['struct', '(f p)'], ['struct', 'p'], ['struct/opaque', 'p'], ['struct', 'p'],
    ]) {
      writeFileSync(dep, `(export/${tag} Point [(x i32/T)])
(export/fn use [(p Point) (f (-> Point Point))] Point ${body})`)
      const reply = await request()
      if (tag === 'struct' && body === 'p') assert.deepEqual(reply, {ok: true})
      else assert.match(reply.diagnostic, /root -> read -> env.read/)
    }

    writeFileSync(file, `(import dep)
(import/fn read "env" "read" [] i32/T)
(fn root [] i32/T :effects [] (dep/use :f (lambda [] (read))))`)
    for (const body of ['0', '(match f ((Some g) (g)) ((None) 0))', '0']) {
      writeFileSync(dep, `(import std/option)
(export/fn use [(f (option/T (-> i32/T)) :optional)] i32/T ${body})`)
      const reply = await request()
      if (body === '0') assert.deepEqual(reply, {ok: true})
      else assert.match(reply.diagnostic, /root -> read -> env.read/)
    }

    // Returning the successful task does not invoke it.
    writeFileSync(file, `(import std/result)
(fn save [(task (result/T (-> i32/T) i32/T))] (-> i32/T)
  (match task
    ((Ok f) f)
    ((Err code) (lambda [] code))))`)
    assert.deepEqual(await request('type 2 5'), {
      ok: true, type: '(-> (result/T (-> i32/T :effects [(row 0)]) i32/T) (-> i32/T :effects [(row 0)]) :effects [])',
    })

    // Moving a callback between result cases changes the marked payload in the same session.
    for (const error of [true, false, true]) {
      const type = error ? '(result/T i32/T (-> i32/T))' : '(result/T (-> i32/T) i32/T)'
      const body = error ? '((Ok n) n) ((Err f) (f))' : '((Ok f) (f)) ((Err n) n)'
      writeFileSync(file, `(import std/result)
(fn use [(task ${type})] i32/T (match task ${body}))`)
      const marked = type.replace('(-> i32/T)', '(-> i32/T :effects [(row 0)])')
      assert.deepEqual(await request('type 2 5'), {ok: true, type: `(-> ${marked} i32/T :effects [(row 0)])`})
      writeFileSync(file, `(import std/result)
(fn defer [(f (-> i32/T))] ${type} (variant _ ${error ? 'Err' : 'Ok'} (lambda [] (f))))`)
      assert.deepEqual(await request('type 2 5'), {
        ok: true, type: `(-> (-> i32/T :effects [(row 0)]) ${marked} :effects [])`,
      })
    }

    for (const exit of [
      '(try/result (if flag (variant _ Err f) (variant (result/T i32/T (-> i32/T)) Ok 1)))',
      '(try/option (if flag (variant _ None) (variant (option/T i32/T) Some 1)) :error f)',
      '(try/option (if flag (variant _ None) (variant (option/T i32/T) Some 1)) :error (lambda [] (f)))',
    ]) {
      writeFileSync(file, `(import std/result) (import std/option)
(fn both [(flag bool/T) (f (-> i32/T)) (g (-> i32/T))] (result/T i32/T (-> i32/T))
  (let _ ${exit} (variant _ Err (lambda [] (g)))))`)
      assert.deepEqual(await request('type 2 5'), {
        ok: true, type: '(-> bool/T (-> i32/T :effects [(row 1)]) (-> i32/T :effects [(row 2)]) (result/T i32/T (-> i32/T :effects [(row 1) (row 2)])) :effects [])',
      })
    }

    // Changing a result payload must invalidate the delegated permission even when the callback is unchanged.
    writeFileSync(file, `(import dep)
(fn root [] i32/T :effects [] (dep/use (variant _ Ok (lambda [] 42))))`)
    for (const error of ['i32/T', '(-> i32/T)', 'i32/T']) {
      writeFileSync(dep, `(import std/result :as r)
(export/fn use [(task (r/T (-> i32/T :effects [(row E)]) ${error}))] i32/T
  :effects [(row E)]
  (match task ((Ok f) (f)) ((Err _) 0)))`)
      const reply = await request()
      if (error === 'i32/T') assert.deepEqual(reply, {ok: true})
      else assert.match(reply.diagnostic, /callback-free error type/)
    }

    // A change to just the second binder must invalidate the shared slot.
    for (const name of ['E', 'F', 'E']) {
      writeFileSync(dep, `(import std/result :as r)
(export/fn use [(task (r/T (-> i32/T :effects [(row E)]) (-> i32/T :effects [(row ${name})])))]
  i32/T :effects [(row E)]
  (match task ((Ok f) (f)) ((Err f) (f))))`)
      const reply = await request()
      if (name === 'E') assert.deepEqual(reply, {ok: true})
      else assert.match(reply.diagnostic, /use -> indirect call/)
    }

    // Swapping only the two row names must revoke the old case and restore it on undo.
    for (const [ok, err] of [['E', 'F'], ['F', 'E'], ['E', 'F']]) {
      writeFileSync(dep, `(import std/result)
(export/fn use [(task (result/T (-> i32/T :effects [(row ${ok})]) (-> i32/T :effects [(row ${err})])))]
  i32/T :effects [(row E)]
  (match task ((Ok f) (f)) ((Err _) 0)))`)
      const reply = await request()
      if (ok === 'E') assert.deepEqual(reply, {ok: true})
      else assert.match(reply.diagnostic, /use -> indirect call/)
    }

    // Recheck an unchanged reference after binder edits, body-only edits and removing a shared row.
    for (const [ok, err, active] of [
      ['E', 'F', 'Ok'], ['F', 'E', 'Err'], ['E', 'E', 'Ok'], ['E', 'F', 'Ok'],
      ['', '', 'Ok'], ['', '', 'Err'], ['E', 'E', 'Err'], ['', '', 'Err'],
    ]) {
      const mark = name => name ? ` :effects [(row ${name})]` : ''
      const body = active === 'Ok' ? '((Ok f) (f)) ((Err _) 0)' : '((Ok _) 0) ((Err g) (g))'
      writeFileSync(dep, `(import std/result)
(export/fn use [(task (result/T (-> i32/T${mark(ok)}) (-> i32/T${mark(err)})))]
  i32/T${mark(ok && 'E')}
  (match task ${body}))`)
      const row = tag => ok && ok === err ? '(row 0)' : `(row 0 ${tag})`
      const type = `(-> (result/T (-> i32/T :effects [${row('Ok')}]) (-> i32/T :effects [${row('Err')}])) i32/T :effects [${row(active)}])`
      assert.deepEqual(await request('type 2 32'), {ok: true, type})
    }

    // The generic declaration leaves A unresolved until the call selects a data type.
    writeFileSync(file, `(import std/result)
(fn (invoke A) [(task (result/T (-> A :effects [(row E)]) (-> A :effects [(row F)]))) (fallback A)]
  A :effects [(row E)]
  (match task ((Ok f) (f)) ((Err _) fallback)))
(fn run [] i32/T (invoke (variant _ Ok (lambda [] 7)) 0))`)
    const taskType = a => `(result/T (-> ${a} :effects [(row 0 Ok)]) (-> ${a} :effects [(row 0 Err)]))`
    assert.deepEqual(await request('type 2 6'), {ok: true, type: `(-> ${taskType('A')} A A)`})
    assert.deepEqual(await request('type 5 19'), {ok: true, type: `(-> ${taskType('i32/T')} i32/T i32/T :effects [(row 0 Ok)])`})

    const optionLayers = depth => (kind, value) => `(${kind} `.repeat(depth) + value + ')'.repeat(depth)
    // Change the helper's permission in an imported alias without touching its consumer.
    for (const depth of [0, 2]) {
      const wrap = optionLayers(depth)
      const input = wrap('option/T', '(result/T (-> i32/T) (-> i32/T))')
      const bound = wrap('option/T', '(result/T (-> i32/T :effects [(row E)]) (-> i32/T :effects [(row F)]))')
      writeFileSync(file, `(import dep)
(import std/option)
(import std/result)
(import/fn read "env" "read" [] i32/T)
(fn root [] i32/T :effects []
  (dep/use (lambda [t] (match t (${wrap('Some', '(Ok f)')} (f)) (_ 0))) ${wrap('variant _ Some', '(variant _ Err read)')}))`)
      for (const row of ['E', 'F', 'E']) {
        writeFileSync(dep, `(import std/option)
(import std/result)
(export/type Handler (-> ${bound} i32/T :effects [(row ${row})]))
(export/fn use [(k Handler) (t ${input})] i32/T :effects [(call t)] (k t))`)
        const reply = await request()
        if (row === 'F') assert.match(reply.diagnostic, /callback argument 'k' exceeds .*\(row 0 Err\).*indirect call/)
        else assert.deepEqual(reply, {ok: true})
      }
    }

    // Change only the imported handler and query the call site before rechecking the file.
    for (const depth of [0, 2]) {
      const wrap = optionLayers(depth)
      const arms = `(${wrap('Some', '(Ok f)')} (f)) (${wrap('Some', '(Err g)')} (g))`
      writeFileSync(file, `(import dep)
(fn root [] i32/T :effects [dep/tick]
  (dep/use (lambda [t] (match t ${arms}${depth ? ' (_ 0)' : ''}))))`)
      for (const [tag, grant] of [['Ok', 'tick'], ['Err', 'tick'], ['Ok', ''], ['Ok', 'tick']]) {
        const open = '(-> i32/T :effects [(row E)])'
        const fixed = `(-> i32/T :effects [${grant}])`
        const pair = tag === 'Ok' ? `${open} ${fixed}` : `${fixed} ${open}`
        writeFileSync(dep, `(import std/result) (import std/option)
(export/import/fn tick "env" "tick" [] i32/T)
(export/type Handler (-> ${wrap('option/T', `(result/T ${pair})`)} i32/T :effects [tick (row E)]))
(export/fn use [(k Handler)] i32/T :effects [tick] (k ${wrap('variant _ Some', '(variant _ Err tick)')}))`)
        const queries = ['type 3 5', 'check']
        const replies = freshReplies(queries)
        if (grant) {
          assert.deepEqual(replies[1], {ok: true})
          assert.ok(replies[0].type?.includes(`(row 0 ${tag})`), JSON.stringify(replies))
        } else assert.match(replies[1].diagnostic, /must be host-independent.*tick -> env.tick/)
        for (const [i, query] of queries.entries()) assert.deepEqual(await request(query), replies[i])
      }
    }

    // A changed nested input belongs to the imported declaration but the mismatch belongs to the alias here.
    writeFileSync(file, `(import dep)
(fn root [] i32/T
  (let (forward dep/Forward) dep/pass (forward dep/use)))`)
    for (const moved of [false, true, false]) {
      const open = '(-> i32/T :effects [(row E)])'
      const fixed = '(-> i32/T :effects [])'
      const handler = (a, b) => `(-> (result/T ${a} ${b}) i32/T :effects [(row E)])`
      writeFileSync(dep, `(import std/result)
(export/type Handler ${handler(open, fixed)})
(export/type Receiver (-> Handler i32/T))
(export/type Forward (-> (-> ${moved ? handler(fixed, open) : 'Handler'} i32/T) i32/T))
(export/fn use [(k Handler)] i32/T (k (variant _ Err (lambda [] 7))))
(export/fn pass [(run Receiver)] i32/T (run (lambda [t] (match t ((Ok f) (f)) ((Err g) (g))))))`)
      const queries = ['type 3 9', 'check']
      const replies = freshReplies(queries)
      if (moved) assert.ok(replies[1].diagnostic.startsWith(file + ':3:17: alias receiver input 0 must accept'), replies[1].diagnostic)
      else {
        assert.deepEqual(replies[1], {ok: true})
        assert.match(replies[0].type, /\(row 0 Ok\)/)
      }
      for (const [i, query] of queries.entries()) assert.deepEqual(await request(query), replies[i])
    }

    // Inference and explicit contracts agree across imports as the selected field changes.
    writeFileSync(file, `(import dep)
(import/fn read "env" "read" [] i32/T)
(fn root [] i32/T
  (apply (dep/save (new dep/Box (lambda [] 1) read))))`)
    for (const field of ['local', 'remote', 'local']) {
      let previous
      for (const bound of [` :effects [(call (get box ${field}))]`, '']) {
        writeFileSync(dep, `(export/struct Box [(local (-> i32/T)) (remote (-> i32/T))])
(export/fn save [(box Box)] (-> i32/T${bound}) :effects []
  (lambda [] (apply (get box ${field}))))`)
        const queries = ['check', 'type 4 11', 'effects root']
        const replies = freshReplies(queries)
        assert.deepEqual(replies[0], {ok: true})
        assert.equal(replies[1].type, `(-> dep/Box (-> i32/T :effects [(row (get 0 ${field}))]) :effects [])`)
        assert.equal(replies[2].effects, field === 'local' ? '(effects)'
          : '(effects\n  (import/fn "env" "read" (path "root" "read")))')
        if (previous) assert.deepEqual(replies, previous)
        for (const [i, query] of queries.entries()) assert.deepEqual(await request(query), replies[i])
        previous = replies
      }
    }

    // Keep the implementation pure while the declared upper bound moves between siblings.
    writeFileSync(file, `(import dep)
(import/fn read "env" "read" [] i32/T)
(fn root [] i32/T :effects []
  (apply (dep/save (new dep/Box (lambda [] 1) read))))`)
    for (const field of ['local', 'remote', 'local']) {
      writeFileSync(dep, `(export/struct Box [(local (-> i32/T)) (remote (-> i32/T))])
(export/fn save [(box Box)] (-> i32/T :effects [(call (get box ${field}))]) :effects []
  (lambda [] 0))`)
      const queries = ['check', 'type 4 11', 'effects root']
      const replies = freshReplies(queries)
      if (field === 'remote') assert.match(replies[0].diagnostic, /root -> read -> env\.read/)
      else {
        assert.deepEqual(replies[0], {ok: true})
        assert.equal(replies[1].type, '(-> dep/Box (-> i32/T :effects [(row (get 0 local))]) :effects [])')
        assert.equal(replies[2].effects, '(effects)')
      }
      for (const [i, query] of queries.entries()) assert.deepEqual(await request(query), replies[i])
    }

    // Change just the dependency in the returned contract, leaving the implementation pure.
    writeFileSync(file, `(import dep)
(import/fn read "env" "read" [] i32/T)
(fn root [] i32/T :effects []
  (apply (dep/save (variant _ Ok read))))`)
    for (const permission of ['row F', 'row E', 'row F', 'call task Err', 'call task Ok', 'call task Err']) {
      const task = permission.startsWith('row')
        ? '(result/T (-> i32/T :effects [(row E)]) (-> i32/T :effects [(row F)]))'
        : '(result/T (-> i32/T) (-> i32/T))'
      writeFileSync(dep, `(import std/result)
(export/fn save [(task ${task})]
  (-> i32/T :effects [(${permission})]) :effects []
  (lambda [] 0))`)
      const reply = await request()
      if (permission === 'row E' || permission === 'call task Ok') assert.match(reply.diagnostic, /root -> read -> env\.read/)
      else {
        assert.deepEqual(reply, {ok: true})
        assert.deepEqual(await request('type 4 11'), {
          ok: true, type: `(-> ${taskType('i32/T')} (-> i32/T :effects [(row 0 Err)]) :effects [])`,
        })
      }
    }

    // Keep the copied subject and the signature fixed while moving the call between cases.
    for (const tag of ['Err', 'Ok', 'Err']) {
      const other = tag === 'Ok' ? 'Err' : 'Ok'
      writeFileSync(dep, `(import std/result)
(export/fn save [(task (result/T (-> i32/T) (-> i32/T)))] (-> i32/T) :effects []
  (lambda []
    (let saved task
      (match saved ((${tag} f) (f)) ((${other} _) 0)))))`)
      const reply = await request()
      if (tag === 'Ok') assert.match(reply.diagnostic, /root -> read -> env\.read/)
      else {
        assert.deepEqual(reply, {ok: true})
        assert.deepEqual(await request('type 4 11'), {
          ok: true, type: `(-> ${taskType('i32/T')} (-> i32/T :effects [(row 0 Err)]) :effects [])`,
        })
      }
    }

    // The general callback row stays fixed when a dependency changes which tag invokes it.
    writeFileSync(file, `(import dep)
(import/fn read "env" "read" [i32/T] i32/T)
(fn apply-one [(f (-> i32/T i32/T))] i32/T (dep/use (variant _ Err 3) f))
(fn root [] i32/T :effects [] (apply-one read))`)
    for (const tag of ['Ok', 'Err', 'Ok']) {
      writeFileSync(dep, `(import std/result)
(export/fn use [(value (result/T i32/T i32/T)) (f (-> i32/T i32/T))] i32/T
  (match value ((${tag} n) (f n)) (_ 5)))`)
      const reply = await request()
      if (tag === 'Err') assert.match(reply.diagnostic, /root -> apply-one -> dep\/use -> read -> env\.read/)
      else {
        assert.deepEqual(reply, {ok: true})
        assert.deepEqual(await request('type 3 5'), {ok: true, type: '(-> (-> i32/T i32/T) i32/T :effects [])'})
      }
    }

    // The same inline closure can be skipped or invoked after an edit two calls away.
    writeFileSync(file, `(import dep)
(import/fn read "env" "read" [i32/T] i32/T)
(fn apply-one [(f (-> i32/T i32/T))] i32/T
  (dep/relay (variant _ Err 3) (lambda [n] (f n))))
(fn root [] i32/T :effects [] (apply-one read))`)
    for (const tag of ['Ok', 'Err', 'Ok']) {
      writeFileSync(dep, `(import std/result)
(export/fn relay [(value (result/T i32/T i32/T)) (f (-> i32/T i32/T))] i32/T
  (use :f f :value value))
(export/fn use [(value (result/T i32/T i32/T)) (f (-> i32/T i32/T))] i32/T
  (match value ((${tag} n) (f n)) (_ 5)))`)
      const reply = await request()
      if (tag === 'Err') assert.match(reply.diagnostic, /root -> apply-one -> dep\/relay -> dep\/use -> read -> env\.read/)
      else {
        assert.deepEqual(reply, {ok: true})
        assert.deepEqual(await request('type 3 5'), {ok: true, type: '(-> (-> i32/T i32/T) i32/T :effects [])'})
      }
    }

    // A saved transform can move between construction and invocation without changing its type.
    writeFileSync(file, `(import dep)
(import/fn read "env" "read" [] i32/T)
(fn build [] dep/T :effects []
  (let/* [
    (f (lambda [] (read)))
    (alias f)]
    (dep/wrap alias)))
(fn root [] i32/T (dep/next (build)))`)
    for (const setup of ['0', '(saved)', '0']) {
      writeFileSync(dep, `(export/struct/opaque T [(pull (-> i32/T))])
(export/fn wrap [(f (-> i32/T))] T
  (let saved f (do ${setup} (new T (lambda [] (saved))))))
(export/fn next [(item T)] i32/T (apply (get item pull)))`)
      const reply = await request()
      if (setup === '0') {
        assert.deepEqual(reply, {ok: true})
        assert.deepEqual(await request('effects build'), {ok: true, effects: '(effects)'})
        assert.deepEqual(await request('effects root'), {ok: true,
          effects: '(effects\n  (import/fn "env" "read" (path "root" "dep/next" "read")))'})
      } else assert.match(reply.diagnostic, /build -> read -> env\.read/)
    }

    // Retain the client and change only the function receiving its nested closure.
    writeFileSync(file, `(import dep)
(import/fn read "env" "read" [] i32/T)
(fn build [] dep/T :effects [] (dep/delay (lambda [] (read))))
(fn root [] i32/T (dep/next (build)))`)
    for (const eager of [false, true, false]) {
      writeFileSync(dep, `(export/struct/opaque T [(pull (-> i32/T))])
(export/fn wrap [(f (-> i32/T))] T
  ${eager ? '(let x (f) (new T (lambda [] x)))' : '(new T (lambda [] (f)))'})
(export/fn delay [(f (-> i32/T))] T (wrap (lambda [] (f))))
(export/fn next [(item T)] i32/T (apply (get item pull)))`)
      const reply = await request()
      if (eager) assert.match(reply.diagnostic, /build -> read -> env\.read/)
      else {
        assert.deepEqual(reply, {ok: true})
        assert.deepEqual(await request('effects root'), {ok: true,
          effects: '(effects\n  (import/fn "env" "read" (path "root" "dep/next" "read")))'})
      }
    }

    // A body-only edit can invalidate a deferred callback even when the helper signature stays fixed.
    writeFileSync(file, `(import dep)
(import/fn read "env" "read" [] i32/T)
(fn delay [(f (-> i32/T :effects [(row E)]))] (-> i32/T) :effects []
  (lambda [] (dep/relay f)))
(fn root [] i32/T :effects [] (let thunk (delay read) 0))`)
    const copied = '(let run f (let f run (f)))'
    for (const body of ['(f)', '(do (tick) (f))', copied, '(let unused (tick) (f))',
      '(relay f)', '(let f tick (f))', copied, '(f)']) {
      writeFileSync(dep, `(export/import/fn tick "env" "tick" [] i32/T)
(export/fn relay [(f (-> i32/T))] i32/T (forward f))
(export/fn forward [(f (-> i32/T))] i32/T ${body})`)
      const reply = await request()
      if (body === '(f)' || body === copied) {
        assert.deepEqual(reply, {ok: true})
        assert.deepEqual(await request('type 3 5'), {
          ok: true, type: '(-> (-> i32/T :effects [(row 0)]) (-> i32/T :effects [(row 0)]) :effects [])',
        })
      } else if (body === '(relay f)') {
        assert.deepEqual(reply, {ok: true})
        assert.deepEqual(await request('type 3 5'), {
          ok: true, type: '(-> (-> i32/T) (-> i32/T :effects []) :effects [])',
        })
      } else assert.match(reply.diagnostic, /delay -> dep\/relay -> dep\/forward -> dep\/tick -> env\.tick/)
    }

    // An edit to the supplied case changes whether the helper can invoke the host callback.
    writeFileSync(file, `(import dep)
(import/fn read "env" "read" [] i32/T)
(fn root [] i32/T :effects []
  (dep/use (lambda [arg] (match arg ((Ok f) (f)) ((Err n) n))) read))`)
    for (const value of ['Err 3', 'Ok read', 'Err 3']) {
      writeFileSync(dep, `(import std/result)
(export/fn use [(k (-> (result/T (-> i32/T) i32/T) i32/T :effects [(row 0)])) (read (-> i32/T))]
  i32/T :effects [(call read)]
  (k (variant _ ${value})))`)
      const reply = await request()
      if (value === 'Err 3') assert.deepEqual(reply, {ok: true})
      else assert.match(reply.diagnostic, /root -> dep\/use -> read -> env.read/)
    }

    // A shared row on the second input must not authorize an unlisted option payload.
    writeFileSync(file, `(import dep)
(import std/option)
(fn root [] i32/T :effects []
  (dep/use (lambda [x y] (match x ((Some g) (g)) ((None) (y))))))`)
    for (const include of [true, false, true]) {
      const mark = include ? ' :effects [(row E)]' : ''
      writeFileSync(dep, `(import std/option)
(export/fn use [(k (-> (option/T (-> i32/T${mark})) (-> i32/T :effects [(row E)]) i32/T :effects [(row E)]))] i32/T
  :effects []
  (k (variant _ None) (lambda [] 1)))`)
      const reply = await request()
      if (include) assert.deepEqual(reply, {ok: true})
      else assert.match(reply.diagnostic, /callback argument 'k' exceeds.*indirect call/)
    }

    // Editing only the body can change which callback slot the caller must account for.
    writeFileSync(file, `(import dep :as api)
(import/fn read "env" "read" [] i32/T)
(fn root [] i32/T :effects []
  (api/pick :y (lambda [] 1) :x (lambda [] (read))))`)
    for (const slot of ['y', 'x', 'y']) {
      writeFileSync(dep, `(export/fn pick [(x (-> i32/T)) (y (-> i32/T))] i32/T (${slot}))`)
      const reply = await request()
      if (slot === 'y') assert.deepEqual(reply, {ok: true})
      else assert.match(reply.diagnostic, /cannot verify :effects \[\]: root -> read -> env\.read$/)
      assert.deepEqual(await request(), reply)
    }

    // A discarded closure still has to type-check and honor contracts inside its body.
    for (const invoke of [
      value => `(apply (select (lambda [] 3) ${value} true))`,
      value => `(apply (get (select (new Box ${value}) (new Box (lambda [] 3)) false) run))`,
      value => `(match (select (variant Task Run (lambda [] 3)) (variant Task Run ${value}) true)
    ((Run call) (apply call)))`,
    ]) {
      for (const [operand, problem] of [
        ['(lambda [] (read))'],
        ['(do (read) (lambda [] 0))', /cannot verify :effects \[\]: root -> read -> env\.read$/],
        ['(lambda [] (use (lambda [] (read))))', /callback argument 'cb' must be host-independent/],
        ['(lambda [] true)', /lambda result expects i32\/T, got bool\/T/],
        ['(lambda [] (read))'],
      ]) {
        writeFileSync(file, `(import/fn read "env" "read" [] i32/T)
(struct Box [(run (-> i32/T))])
(enum Task (Run (-> i32/T)))
(fn use [(cb (-> i32/T :effects []))] i32/T (cb))
(fn root [] i32/T :effects [] ${invoke(operand)})`)
        const reply = await request()
        if (problem) assert.match(reply.diagnostic, problem)
        else assert.deepEqual(reply, {ok: true})
        assert.deepEqual(await request(), reply)
      }
    }

    // Changing only an imported row must invalidate the argument proof in the caller.
    writeFileSync(file, `(import dep :as api)
(fn both [(x (-> i32/T)) (n i32/T) (y (-> i32/T))] i32/T (+ n (+ (x) (y))))
(fn root [] i32/T (api/use both))`)
    const arrow = '(-> (-> i32/T) i32/T (-> i32/T) i32/T'
    for (const slots of [[2, 0], [0], [2], [0, 2]]) {
      const rows = slots.map(i => `(row ${i})`).join(' ')
      writeFileSync(dep, `(export/import/fn read "env" "read" [] i32/T)
(export/import/fn tick "env" "tick" [] i32/T)
(export/fn use [(k ${arrow} :effects [${rows}]))] i32/T :effects [read tick] (k read 3 tick))`)
      if (slots.length === 2) {
        assert.deepEqual(await request(), {ok: true})
        assert.deepEqual(await request('type 3 20'), {
          ok: true, type: `(-> ${arrow} :effects [(row 0) (row 2)]) i32/T)`,
        })
      } else {
        const {diagnostic} = await request()
        assert.ok(diagnostic.endsWith(`cannot verify :effects [${rows}]: root -> both -> indirect call`), diagnostic)
      }
    }

    // A stricter alias must survive a dependency edit without changing its initializer's type.
    const narrow = `(-> ${arrow} :effects [(row 0)]) i32/T)`
    writeFileSync(file, `(import dep :as api)
(fn root [] i32/T :effects []
  (let (safe ${narrow})
    api/use
    (safe (lambda [x n y] (+ n (x))))))`)
    for (const rows of ['(row 0) (row 2)', '(row 2)', '(row 0)']) {
      writeFileSync(dep, `(export/import/fn read "env" "read" [] i32/T)
(export/fn local [] i32/T 2)
(export/fn use [(k ${arrow} :effects [${rows}]))] i32/T (k local 3 read))`)
      if (rows === '(row 2)') {
        assert.match((await request()).diagnostic, /alias widens the permitted callback effects/)
      } else {
        assert.deepEqual(await request(), {ok: true})
        assert.deepEqual(await request('type 3 9'), {ok: true, type: narrow})
        assert.deepEqual(await request('type 4 5'), {ok: true, type: `(-> ${arrow} :effects [${rows}]) i32/T)`})
        assert.deepEqual(await request('type 5 6'), {ok: true, type: narrow})
      }
    }

    // The forwarding signature determines which helper the imported receiver must accept.
    writeFileSync(file, `(import dep :as api)
(fn pass [(run ${narrow})] i32/T
  (run (lambda [x n y] (+ n (x)))))
(fn root [] i32/T :effects [] (pass api/use))`)
    for (const [rows, left] of [['(row 0)', 'local'], ['(row 2)', 'local'], ['(row 0)', 'read'], ['(row 0) (row 2)', 'local']]) {
      writeFileSync(dep, `(export/import/fn read "env" "read" [] i32/T)
(export/fn local [] i32/T 2)
(export/fn use [(k ${arrow} :effects [${rows}]))] i32/T (k ${left} 3 read))`)
      if (rows === '(row 2)') {
        assert.match((await request()).diagnostic, /matching helper parameter/)
      } else if (left === 'read') {
        assert.match((await request()).diagnostic, /root -> pass -> api\/use -> api\/read -> env\.read/)
      } else {
        assert.deepEqual(await request(), {ok: true})
        assert.deepEqual(await request('type 3 4'), {ok: true, type: narrow})
        assert.deepEqual(await request('type 4 37'), {ok: true, type: `(-> ${arrow} :effects [${rows}]) i32/T)`})
      }
    }

    // Compare imports by identity even when they share a host field and a short name.
    const helper = names => `(-> (-> i32/T) i32/T :effects [${names} (row 0)])`
    const receiver = names => `(-> i32/T ${helper(names)} i32/T)`
    const forward = names => `(-> (-> i32/T ${helper(names)} i32/T :effects [(row 0)]) i32/T :effects [(row 0)])`
    writeFileSync(dep, `(export/import/fn log "env" "log" [] i32/T)
(export/fn pass [(run ${receiver('log')})] i32/T (run 3 (lambda [x] (+ (log) (x)))))`)
    for (const names of ['api/log log', 'log', 'api/log']) {
      writeFileSync(file, `(import dep :as api)
(import/fn log "env" "log" [] i32/T)
(fn local [] i32/T 3)
(fn use [(n i32/T) (k ${helper('api/log log')})] i32/T (+ n (k local)))
(fn root [] i32/T :effects [api/log]
  (let (forward (-> ${receiver(names)} i32/T))
    api/pass
    (forward use)))`)
      if (names === 'log') {
        const {diagnostic} = await request()
        assert.ok(diagnostic.endsWith(`:6:31: alias receiver input 1 must accept ${helper('api/log')} but declares ${helper('log')}`), diagnostic)
      } else {
        assert.deepEqual(await request(), {ok: true})
        assert.deepEqual(await request('type 6 9'), {ok: true, type: forward(names)})
        assert.deepEqual(await request('type 7 5'), {ok: true, type: forward('api/log')})
        assert.deepEqual(await request('type 8 6'), {ok: true, type: forward(names)})
        assert.deepEqual(await request('effects root'), {ok: true,
          effects: '(effects\n  (import/fn "env" "log" (path "root" "api/pass" "use" "api/log")))'})
      }
    }

    // A nested failure identifies both input positions in the caller's namespace.
    for (const names of ['api/log', 'log', 'api/log log']) {
      writeFileSync(file, `(import dep :as api)
(import/fn log "env" "log" [] i32/T)
(fn relay [(f (-> ${receiver(names)} i32/T))] i32/T 0)
(fn root [] i32/T (relay api/pass))`)
      if (names === 'log') {
        const {diagnostic} = await request()
        assert.ok(diagnostic.endsWith(`callback input 0.1 must accept ${helper('api/log')} but declares ${helper('log')}`), diagnostic)
      } else {
        assert.deepEqual(await request(), {ok: true})
      }
    }

    // Each input reverses the comparison, even across long runs of unary arrows.
    for (const depth of [2, 3, 127, 128]) {
      const nest = bound => '(-> '.repeat(depth) + `(-> i32/T :effects [${bound}])` + ' i32/T)'.repeat(depth)
      for (const valid of [false, true]) {
        const read = (depth % 2 === 0) === valid
        writeFileSync(file, `(import/fn read "env" "read" [] i32/T)
(fn pass [(x ${nest(read ? 'read' : '')})] i32/T 0)
(fn root [] i32/T (let (f (-> ${nest(read ? '' : 'read')} i32/T)) pass 3))`)
        if (valid) assert.deepEqual(await request(), {ok: true})
        else {
          const {diagnostic} = await request()
          const path = Array(depth).fill(0).join('.')
          assert.ok(diagnostic.endsWith(`alias receiver input ${path} must accept (-> i32/T :effects [read]) but declares (-> i32/T :effects [])`), diagnostic)
        }
      }
    }

    // Recheck the same forwarding closure when only the imported receiver changes.
    writeFileSync(file, `(import dep :as api)
(fn root [] i32/T :effects []
  (api/relay (lambda [r] (r (lambda [x] (x))))))`)
    for (const callback of ['local', 'read', 'local']) {
      writeFileSync(dep, `(export/import/fn read "env" "read" [] i32/T)
(export/fn local [] i32/T 3)
(export/fn use [(k (-> (-> i32/T) i32/T :effects [(row 0)]))] i32/T (k ${callback}))
(export/fn relay [(f (-> (-> (-> (-> i32/T) i32/T :effects [(row 0)]) i32/T) i32/T))] i32/T
  (f use))`)
      if (callback === 'read') {
        const {diagnostic} = await request()
        assert.ok(diagnostic.endsWith('root -> api/relay -> api/use -> api/read -> env.read'), diagnostic)
      } else {
        assert.deepEqual(await request(), {ok: true})
        assert.deepEqual(await request('effects root'), {ok: true, effects: '(effects)'})
      }
    }

    // The first checked use supplies the type for both arms of a local choice.
    const localType = '(-> (-> (-> (-> i32/T) i32/T :effects [(row 0)]) i32/T) i32/T)'
    for (const body of ['(x)', '(+ (read) (x))', '(x)']) {
      writeFileSync(file, `(import dep :as api)
(import/fn read "env" "read" [] i32/T)
(fn root [(flag bool/T)] i32/T :effects []
  (let h (if flag
      (lambda [r] (r (lambda [x] (x))))
      (lambda [r] (r (lambda [x] ${body}))))
    (api/relay h)))`)
      if (body !== '(x)') {
        assert.match((await request()).diagnostic, /callback argument 'r' exceeds its permitted effects/)
      } else {
        assert.deepEqual(await request(), {ok: true})
        assert.deepEqual(await request('type 4 8'), {ok: true, type: localType})
        assert.deepEqual(await request('type 7 16'), {ok: true, type: localType})
        assert.deepEqual(await request('definition 7 16'), {ok: true, definition: file + ':4:8'})
      }
    }

    // Adding an eager call changes construction without changing the result row.
    for (const setup of [false, true, false]) {
      writeFileSync(file, `(import/fn tick "env" "tick" [] i32/T)
(fn defer [(f (-> i32/T i32/T))] (-> i32/T i32/T)
  (do ${setup ? '(tick)' : '0'} (let g f (lambda [x] (g x)))))`)
      const callback = '(-> i32/T i32/T :effects [(row 0)])'
      assert.deepEqual(await request('type 2 5'), {
        ok: true, type: `(-> ${callback} ${callback} :effects [${setup ? 'tick' : ''}])`,
      })
      assert.deepEqual(await request('effects defer'), {
        ok: true, effects: setup ? '(effects\n  (import/fn "env" "tick" (path "defer" "tick")))' : '(effects)',
      })
    }

    // A saved alias and a later shadow have different callback slots.
    for (const target of ['h', 'f', 'h']) {
      writeFileSync(file, `(fn choose [(f (-> i32/T)) (g (-> i32/T))] (-> i32/T)
  (lambda []
    (let/* [
      (h f)
      (f g)]
      (${target}))))`)
      const type = target === 'h'
        ? '(-> (-> i32/T :effects [(row 0)]) (-> i32/T) (-> i32/T :effects [(row 0)]) :effects [])'
        : '(-> (-> i32/T) (-> i32/T :effects [(row 1)]) (-> i32/T :effects [(row 1)]) :effects [])'
      assert.deepEqual(await request('type 1 5'), {ok: true, type})
    }

    // Moving a call across the lambda boundary changes which row owns it.
    for (const eager of [false, true, false]) {
      const body = eager ? '(do (f) (lambda [] (g)))' : '(lambda [] (do (f) (g)))'
      writeFileSync(file, `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn both [(f (-> i32/T)) (g (-> i32/T))] (-> i32/T) ${body})
(fn discard [] i32/T (let _ (both read local) 0))`)
      const type = '(-> (-> i32/T :effects [(row 0)]) (-> i32/T :effects [(row 1)]) ' +
        (eager ? '(-> i32/T :effects [(row 1)]) :effects [(row 0)])'
          : '(-> i32/T :effects [(row 0) (row 1)]) :effects [])')
      assert.deepEqual(await request('type 3 5'), {ok: true, type})
      assert.deepEqual(await request('effects discard'), {
        ok: true, effects: eager ? '(effects\n  (import/fn "env" "read" (path "discard" "both" "read")))' : '(effects)',
      })
    }

    // An unknown early exit invalidates the whole result row, including the known tail.
    for (const known of [true, false, true]) {
      const early = known ? '(lambda [] (f))' : '(array/get (array/literal (-> i32/T) f) 0)'
      const type = known
        ? '(-> bool/T (-> i32/T :effects [(row 1)]) (-> i32/T :effects [(row 2)]) (-> i32/T :effects [(row 1) (row 2)]) :effects [])'
        : '(-> bool/T (-> i32/T) (-> i32/T) (-> i32/T) :effects [])'
      for (const body of [
        `(do (if flag (return ${early}) ()) (lambda [] (g)))`,
        `(let h (match flag (true (return ${early})) (false g)) (lambda [] (h)))`,
        `(let h (if flag (return ${early}) g) (lambda [] (h)))`,
      ]) {
        writeFileSync(file, `(fn choose [(flag bool/T) (f (-> i32/T)) (g (-> i32/T))] (-> i32/T) ${body})`)
        assert.deepEqual(await request('type 1 5'), {ok: true, type})
      }
    }

    // A changed result row can invalidate the producer or its consumer independently.
    writeFileSync(file, `(import dep :as api)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn root [] i32/T :effects [] (apply (api/keep local read)))`)
    for (const [bound, body] of [['f', 'f'], ['g', 'f'], ['g', 'g'], ['f', 'f']]) {
      writeFileSync(dep, `(export/fn keep [(f (-> i32/T)) (g (-> i32/T))] (-> i32/T :effects [(call ${bound})]) :effects [] (lambda [] (${body})))`)
      if (bound !== body) {
        assert.match((await request()).diagnostic, /returned callback exceeds .*keep -> indirect call/)
      } else if (bound === 'g') {
        assert.match((await request()).diagnostic, /root -> read -> env.read/)
      } else {
        assert.deepEqual(await request(), {ok: true})
        assert.deepEqual(await request('type 4 39'), {
          ok: true,
          type: '(-> (-> i32/T :effects [(row 0)]) (-> i32/T) (-> i32/T :effects [(row 0)]) :effects [])'
        })
      }
    }

    // Removing a redundant result bound preserves the type at the alias and both sides of specialization.
    writeFileSync(file, `(import dep :as api)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn root [] i32/T (let via api/keep (apply (via local read))))`)
    for (const slot of [0, 1, 0]) {
      const name = slot ? 'g' : 'f'
      const type = a => {
        const marked = `(-> ${a} :effects [(row ${slot})])`
        const plain = `(-> ${a})`
        return `(-> ${slot ? plain : marked} ${slot ? marked : plain} ${marked} :effects [])`
      }
      for (const bound of [` :effects [(call ${name})]`, '']) {
        writeFileSync(dep, `(export/fn (keep A) [(f (-> A)) (g (-> A))] (-> A${bound}) (let alias ${name} alias))`)
        for (const column of [24, 28, 45]) {
          assert.deepEqual(await request('type 4 ' + column), {ok: true, type: type(column === 45 ? 'i32/T' : 'A')})
        }
        const effects = slot ? '(effects\n  (import/fn "env" "read" (path "root" "read")))' : '(effects)'
        assert.deepEqual(await request('effects root'), {ok: true, effects})
      }
    }

    // A missing payload contributes no call, while an unknown one invalidates the whole result row.
    for (const known of [true, false, true]) {
      const other = known ? '(variant _ None)' : '(variant _ Some (array/get xs 0))'
      writeFileSync(file, `(import std/option)
(fn choose [(flag bool/T) (f (-> i32/T)) (xs (array/T (-> i32/T)))] (option/T (-> i32/T))
  (if flag (variant _ Some (lambda [] (f))) ${other}))`)
      const type = known
        ? '(-> bool/T (-> i32/T :effects [(row 1)]) (array/T (-> i32/T)) (option/T (-> i32/T :effects [(row 1)])) :effects [])'
        : '(-> bool/T (-> i32/T) (array/T (-> i32/T)) (option/T (-> i32/T)) :effects [])'
      assert.deepEqual(await request('type 2 5'), {ok: true, type})
    }

    // An optional argument can pass through unchanged to the returned option.
    writeFileSync(file, `(import std/option :as opt)
(type/alias Maybe (opt/T (-> i32/T)))
(import/fn read "env" "read" [] i32/T)
(fn keep [(v Maybe :optional)] Maybe v)
(fn skip [] i32/T :effects [] (match (keep) ((Some h) (h)) ((None) 0)))
(fn run [] i32/T (match (keep :v read) ((Some h) (h)) ((None) 0)))`)
    const payloadRow = '(opt/T (-> i32/T :effects [(row 0)]))'
    assert.deepEqual(await request('type 4 5'), {ok: true, type: `(-> ${payloadRow} ${payloadRow} :effects [])`})
    assert.deepEqual(await request('effects skip'), {ok: true, effects: '(effects)'})
    assert.deepEqual(await request('effects run'), {
      ok: true, effects: '(effects\n  (import/fn "env" "read" (path "run" "read")))',
    })

    // The outer option keeps the caller's spelling and the inner arrow owns the row.
    for (const kind of ['->', 'FnRef']) {
      const argument = name => kind === 'FnRef' ? `(ref/func ${name})` : name
      const library = `(import std/option :as o)
(export/type Callback (o/T (${kind} i32/T)))
(export/import/fn log "env" "log" [] i32/T)
(export/fn invoke [(n i32/T) (f Callback :optional)] i32/T
  (+ n (match f ((Some g) (+ (apply g) (apply g))) ((None) (log)))))`
      const client = `(import dep :as api)
(import std/option :as opt)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 1)
(export/fn omitted [] i32/T :effects [api/log] (api/invoke 2))
(export/fn pure [] i32/T :effects [api/log] (api/invoke 3 :f ${argument('local')}))
(export/fn host [] i32/T :effects [api/log read] (api/invoke 4 :f ${argument('read')}))`
      writeFileSync(dep, library)
      writeFileSync(file, client)
      const bytes = () => {
        const output = join(dir, 'optional-rows.wasm')
        const built = spawnSync(dx, ['build', ...selected, '--module', file, '-o', output])
        assert.equal(built.status, 0, built.stderr.toString())
        return readFileSync(output)
      }
      const original = bytes()
      const type = `(-> i32/T (opt/T (${kind} i32/T :effects [(row 1)])) i32/T :effects [api/log (row 1)])`
      for (const line of [5, 6, 7]) {
        const column = client.split('\n')[line - 1].indexOf('api/invoke') + 1
        assert.deepEqual(await request(`type ${line} ${column}`), {ok: true, type})
      }
      assert.deepEqual(await request('effects api/invoke'), {ok: true,
        effects: '(effects\n  (callback "f" (path "api/invoke"))\n  (import/fn "env" "log" (path "api/invoke" "api/log")))'})
      assert.deepEqual(bytes(), original)
      const trace = []
      const instance = new WebAssembly.Instance(new WebAssembly.Module(original), {env: {
        log() { trace.push('log'); return 10 },
        read() { trace.push('read'); return 20 },
      }})
      assert.equal(instance.exports.omitted(), 12)
      assert.equal(instance.exports.pure(), 5)
      assert.equal(instance.exports.host(), 44)
      assert.deepEqual(trace, ['log', 'read', 'read'])
      writeFileSync(file, client.replace('[api/log read]', '[api/log]'))
      assert.match((await request()).diagnostic, /host -> api\/invoke -> read -> env.read/)
      writeFileSync(dep, library.replace('(+ (apply g) (apply g))', '0'))
      assert.deepEqual(await request('type 5 50'), {ok: true, type: `(-> i32/T (opt/T (${kind} i32/T)) i32/T :effects [api/log])`})
      writeFileSync(dep, library)
      assert.match((await request()).diagnostic, /host -> api\/invoke -> read -> env.read/)
    }

    // A field edit can invalidate the inferred row without changing the helper signature.
    {
      const library = `(import std/option)
(export/struct (Event A) [(value A) (count i32/T)])
(export/fn (report A) [(x (Event A)) (f (option/T (-> (Event A) i32/T)) :optional)] i32/T
  (match f ((Some g) (g x)) ((None) 0)))`
      writeFileSync(file, `(import dep :as api)
(import std/option :as o)
(fn run [(x (api/Event i32/T))] i32/T (api/report x))`)
      for (const [field, eligible] of [
        ['count i32/T', true], ['mut count i32/T', true], ['work (-> A A)', false],
        ['mut work (-> A A)', false], ['mut count any/T', false], ['mut count A', true],
        ['count (option/T A)', true], ['count (option/T (-> A A))', false], ['count i32/T', true],
      ]) {
        writeFileSync(dep, library.replace('count i32/T', field))
        const row = eligible ? ' :effects [(row 1)]' : ''
        const type = `(-> (api/Event i32/T) (o/T (-> (api/Event i32/T) i32/T${row})) i32/T${row})`
        assert.deepEqual(await request('type 3 40'), {ok: true, type})
      }
    }

    // The caller cannot use a hidden representation as evidence about fields.
    {
      writeFileSync(file, `(import dep)
(import std/option)
(fn invoke [(x dep/Event) (f (option/T (-> dep/Event i32/T)) :optional)] i32/T
  (match f ((Some g) (g x)) ((None) 0)))
(struct Envelope [(data (immutable-array/T (option/T dep/Event)))])
(fn nested [(x Envelope) (f (option/T (-> Envelope i32/T)) :optional)] i32/T
  (match f ((Some g) (g x)) ((None) 0)))`)
      for (const tag of ['struct', 'struct/opaque', 'struct']) {
        writeFileSync(dep, `(export/${tag} Event [(x i32/T)])`)
        const row = tag === 'struct' ? ' :effects [(row 1)]' : ''
        for (const [line, input] of [[3, 'dep/Event'], [6, 'Envelope']]) {
          const type = `(-> ${input} (option/T (-> ${input} i32/T${row})) i32/T${row})`
          assert.deepEqual(await request(`type ${line} 5`), {ok: true, type})
        }
      }
    }

    // Specialize the same imported transform independently for visible and hidden results.
    {
      writeFileSync(dep, `(import std/option)
(export/fn (change A) [(x A) (f (option/T (-> A A)) :optional)] A
  (match f ((Some g) (g x)) ((None) x)))`)
      const client = `(import dep)
(import std/option)
(struct Point [(x i32/T)])
(struct Job [(work (-> i32/T))])
(fn move [(p Point)] Point (dep/change p))
(fn keep [(j Job)] Job (dep/change j))`
      for (const tag of ['struct', 'struct/opaque', 'struct']) {
        writeFileSync(file, client.replace('struct Point', tag + ' Point'))
        const row = tag === 'struct' ? ' :effects [(row 1)]' : ''
        assert.deepEqual(await request('type 5 29'), {ok: true,
          type: `(-> Point (option/T (-> Point Point${row})) Point${row})`})
        assert.deepEqual(await request('type 6 25'), {ok: true, type: '(-> Job (option/T (-> Job Job)) Job)'})
      }
    }

    // An added enum case can invalidate a row even when the client only constructs scalar cases.
    {
      const library = `(import std/option)
(export/enum Failure (Timeout) (Host i32/T))
(export/fn report [(failure Failure) (remaining i32/T) (notify (option/T (-> Failure i32/T unit/T)) :optional)] unit/T
  (match notify ((Some f) (f failure remaining)) ((None) ())))`
      const client = `(import dep :as api)
(import std/option :as o)
(import/fn log "env" "log" [i32/T] unit/T)
(fn notify [(failure api/Failure) (left i32/T)] unit/T (log left))
(fn run [] unit/T :effects [log] (api/report (variant api/Failure Timeout) 2 :notify notify))
(fn pure [] unit/T :effects [] (api/report (variant api/Failure Host 42) 1))`
      const row = '(-> api/Failure i32/T (o/T (-> api/Failure i32/T unit/T :effects [(row 2)])) unit/T :effects [(row 2)])'
      const plain = '(-> api/Failure i32/T (o/T (-> api/Failure i32/T unit/T)) unit/T)'
      writeFileSync(dep, library)
      writeFileSync(file, client)
      assert.deepEqual(await request('type 5 36'), {ok: true, type: row})
      writeFileSync(dep, library.replace('(Timeout)', '(Timeout) (Later (-> unit/T))'))
      assert.deepEqual(await request('type 5 36'), {ok: true, type: plain})
      writeFileSync(dep, library)
      assert.deepEqual(await request('type 5 36'), {ok: true, type: row})
      writeFileSync(file, client.replace(':effects [log]', ':effects []'))
      assert.match((await request()).diagnostic, /run -> api\/report -> notify -> log -> env.log/)
      writeFileSync(file, client)
      assert.equal((await request()).ok, true)
    }

    // Resolve the result payloads in the library and display them with the client's aliases.
    {
      writeFileSync(dep, `(import std/option)
(import std/result)
(export/fn (report A B) [(x A) (y B) (f (option/T (-> (result/T A B) unit/T)) :optional)] unit/T
  (match f ((Some g) (g (variant (result/T A B) Ok x))) ((None) ())))`)
      const client = `(import dep :as api)
(import std/option :as o)
(import std/result :as r)
(import/fn log "env" "log" [] unit/T)
(fn notify [(event (r/T i32/T bool/T))] unit/T (log))
(fn ignore [(event (r/T bool/T i32/T))] unit/T ())
(fn run [] unit/T :effects [log]
  (do (api/report true 1 :f ignore) (api/report 42 false :f notify)))
(fn pure [] unit/T :effects []
  (do (api/report 42 false) (api/report true 1 :f ignore)))`
      writeFileSync(file, client)
      for (const line of [8, 10]) {
        for (const [value, types] of [['true', 'bool/T i32/T'], ['42', 'i32/T bool/T']]) {
          const column = client.split('\n')[line - 1].indexOf('api/report ' + value) + 1
          const type = `(-> ${types} (o/T (-> (r/T ${types}) unit/T :effects [(row 2)])) unit/T :effects [(row 2)])`
          assert.deepEqual(await request(`type ${line} ${column}`), {ok: true, type})
        }
      }
      writeFileSync(file, client.replace(':effects [log]', ':effects []'))
      assert.match((await request()).diagnostic, /run -> api\/report -> notify -> log -> env.log/)
      writeFileSync(file, client)
      assert.equal((await request()).ok, true)
    }

    // Specializations share a declaration but must account for their own callback imports.
    {
      writeFileSync(dep, `(import std/option)
(export/fn (invoke A) [(n A) (f (option/T (-> A A)) :optional)] A
  (match f ((Some g) (g n)) ((None) n)))`)
      const client = `(import dep :as api)
(import std/option :as opt)
(import/fn read "env" "read" [i32/T] i32/T)
(fn flip [(b bool/T)] bool/T (! b))
(fn run [] i32/T :effects [read]
  (if (api/invoke false :f flip) (api/invoke 42 :f read) 0))
(fn pure [] i32/T :effects [] (api/invoke 42))
(fn label [] text/T :effects [] (api/invoke "ok" :f (lambda [x] x)))
(fn bytes [] byte-array/T :effects [] (api/invoke (byte-array/literal 255)))`
      writeFileSync(file, client)
      for (const [line, value, start] of [[6, 'i32/T', '42'], [8, 'text/T', '"ok"'], [6, 'bool/T', 'false'],
        [9, 'byte-array/T', '(byte-array/literal'], [7, 'i32/T', '42']]) {
        const row = client.split('\n')[line - 1]
        const column = row.indexOf('api/invoke ' + start) + 1
        const type = `(-> ${value} (opt/T (-> ${value} ${value} :effects [(row 1)])) ${value} :effects [(row 1)])`
        assert.deepEqual(await request(`type ${line} ${column}`), {ok: true, type})
      }
      writeFileSync(file, client.replace(':effects [read]', ':effects []'))
      assert.match((await request()).diagnostic, /run -> api\/invoke -> read -> env.read/)
      writeFileSync(file, client)
      assert.equal((await request()).ok, true)
    }

    // A text literal inside a returned closure contributes no construction effects.
    writeFileSync(file, `(import/fn read "env" "read" [] i32/T)
(fn consume [(s text/T)] text/T (do (read) s))
(fn make [(f (-> text/T text/T))] (-> text/T) (lambda [] (f "dx")))
(fn discard [] unit/T :effects [] (do (make consume) ()))
(fn run [] text/T :effects [read] (let g (make consume) (g)))`)
    assert.deepEqual(await request('type 3 5'), {
      ok: true, type: '(-> (-> text/T text/T :effects [(row 0)]) (-> text/T :effects [(row 0)]) :effects [])',
    })
    assert.deepEqual(await request('effects discard'), {ok: true, effects: '(effects)'})
    assert.deepEqual(await request('effects run'), {
      ok: true, effects: '(effects\n  (import/fn "env" "read" (path "run" "consume" "read")))',
    })

    // Vector constants and lane operations run when the closure is called.
    writeFileSync(file, `(import/fn read "env" "read" [] i32/T)
(fn delta [(x v128/T)] v128/T (i32x4/+ x (i32x4/splat (read))))
(fn make [(f (-> v128/T v128/T))] (-> i32/T)
  (lambda [] (i32x4/extract-lane (f (v128/literal [0 0 0 0 0 0 0 0 3 0 0 0 0 0 0 0])) 2)))
(fn discard [] unit/T :effects [] (do (make delta) ()))
(fn run [] i32/T :effects [read] (let g (make delta) (g)))`)
    assert.deepEqual(await request('type 3 5'), {
      ok: true, type: '(-> (-> v128/T v128/T :effects [(row 0)]) (-> i32/T :effects [(row 0)]) :effects [])',
    })
    assert.deepEqual(await request('effects discard'), {ok: true, effects: '(effects)'})
    assert.deepEqual(await request('effects run'), {
      ok: true, effects: '(effects\n  (import/fn "env" "read" (path "run" "delta" "read")))',
    })

    // Only the error declaration changes.
    // A hidden callback invalidates the success-only summary.
    writeFileSync(file, `(import dep :as api)
(import std/result :as r)
(import/fn read "env" "read" [] i32/T)
(fn make [(flag bool/T) (f (-> i32/T))] (r/T (-> i32/T) (api/Error i32/T))
  (if flag (variant _ Ok (lambda [] (f))) (variant _ Err (variant _ Missing))))
(fn discard [(flag bool/T)] i32/T (let _ (make flag read) 0))`)
    for (const [extra, hidden] of [
      ['', false], [' (Retry (-> i32/T))', true], [' (Again (Error A))', false],
      [' (Again (Error A)) (Retry (-> i32/T))', true], ['', false],
    ]) {
      writeFileSync(dep, `(export/enum (Error A) (Missing) (Status A)${extra})`)
      const callback = '(-> i32/T :effects [(row 1)])'
      const output = hidden ? '(-> i32/T)' : callback
      const type = `(-> bool/T ${callback} (r/T ${output} (api/Error i32/T)) :effects [${hidden ? '(row 1)' : ''}])`
      assert.deepEqual(await request('type 4 5'), {ok: true, type})
      const effects = hidden ? '(effects\n  (import/fn "env" "read" (path "discard" "make" "read")))' : '(effects)'
      assert.deepEqual(await request('effects discard'), {ok: true, effects})
    }

    // Unknown success targets prevent a partial row even when another arm is known.
    for (const known of [true, false, true]) {
      const other = known ? '(variant _ Err 5)' : '(variant _ Ok (array/get (array/literal (-> i32/T) f) 0))'
      writeFileSync(file, `(import std/result)
(type/alias R (result/T (-> i32/T) i32/T))
(fn make [(flag bool/T) (f (-> i32/T))] R
  (if flag (variant _ Ok (lambda [] (f))) ${other}))`)
      const type = known
        ? '(-> bool/T (-> i32/T :effects [(row 1)]) (result/T (-> i32/T :effects [(row 1)]) i32/T) :effects [])'
        : '(-> bool/T (-> i32/T) (result/T (-> i32/T) i32/T) :effects [])'
      assert.deepEqual(await request('type 3 5'), {ok: true, type})
    }

    // Editing only the factory must invalidate the success row without mixing the two calls.
    writeFileSync(file, `(import std/result)
(import dep :as api)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn run [(flag bool/T)] i32/T :effects [api/tick]
  (let/* [
    (via api/make)
    (_ (via flag read))
    (value (via flag local))]
    (match value ((Ok h) (h)) ((Err n) n))))`)
    for (const known of [true, false, true]) {
      const other = known ? '(variant _ Err (tick))' : '(variant _ Ok (array/get (array/literal (-> i32/T) f) 0))'
      writeFileSync(dep, `(import std/result)
(export/import/fn tick "env" "tick" [] i32/T)
(export/fn make [(flag bool/T) (f (-> i32/T))] (result/T (-> i32/T) i32/T)
  (if flag (variant _ Ok (lambda [] (f))) ${other}))`)
      if (known) {
        assert.deepEqual(await request(), {ok: true})
        assert.deepEqual(await request('type 7 11'), {
          ok: true, type: '(-> bool/T (-> i32/T :effects [(row 1)]) (result/T (-> i32/T :effects [(row 1)]) i32/T) :effects [api/tick])',
        })
      } else {
        assert.match((await request()).diagnostic, /run -> indirect call/)
      }
    }

    // Discarding a closure runs setup alone, even through an alias of its factory.
    for (const declared of [false, true]) {
      const bound = name => declared ? ` :effects [${name}]` : ''
      writeFileSync(dep, `(export/import/fn open "env" "open" [] i32/T)
(export/import/fn read "env" "read" [] i32/T)
(export/fn make [] (-> i32/T${bound('read')})${bound('open')}
  (do (open) (lambda [] (read))))`)
      const source = `(import dep :as api)
(export/fn discard [] i32/T :effects [api/open] (let job (api/make) 0))
(export/fn direct [] i32/T :effects [api/open api/read] (apply (api/make)))
(export/fn alias [] i32/T :effects [api/open api/read]
  (let via api/make (apply (via))))`
      writeFileSync(file, source)
      const type = '(-> (-> i32/T :effects [api/read]) :effects [api/open])'
      for (const [line, token] of [[3, 'api/make'], [5, 'via'], [5, 'api/make']]) {
        const column = source.split('\n')[line - 1].indexOf(token) + 1
        assert.deepEqual(await request(`type ${line} ${column}`), {ok: true, type})
      }
      const output = join(dir, 'factory.wasm')
      const built = spawnSync(dx, ['build', ...selected, '--module', file, '-o', output])
      assert.equal(built.status, 0, built.stderr.toString())
      const trace = []
      const instance = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(output)), {env: {
        open() { trace.push('open'); return 1 },
        read() { trace.push('read'); return 42 },
      }})
      assert.equal(instance.exports.discard(), 0)
      assert.deepEqual(trace.splice(0), ['open'])
      for (const name of ['direct', 'alias']) {
        assert.equal(instance.exports[name](), 42)
        assert.deepEqual(trace.splice(0), ['open', 'read'])
      }
      writeFileSync(file, source.replace('[api/open api/read]\n', '[api/open]\n'))
      assert.match((await request()).diagnostic, /alias -> api\/read -> env.read/)
      writeFileSync(file, source.replace('[api/open]', '[]'))
      assert.match((await request()).diagnostic, /discard -> api\/make -> api\/open -> env.open/)
    }

    // Resolve list helpers at each use and check that recursive calls retain the selected import.
    {
      const source = `(import std/list)
(import/fn read "env" "read" [i32/T] i32/T)
(import/fn write "env" "write" [i32/T] bool/T)
(fn values [] (list/T i32/T) (list/prepend 3 (list/prepend 7 (list/empty))))
(export/fn mapped [] i32/T :effects [read] (list/length (list/map (values) read)))
(export/fn filtered [] i32/T :effects [write] (list/length (list/filter (values) write)))
(export/fn local [] i32/T :effects [] (list/length (list/map (values) (lambda [x] (+ x 1)))))`
      writeFileSync(file, source)
      for (const [line, name, result] of [[5, 'map', 'i32/T'], [6, 'filter', 'bool/T'], [7, 'map', 'i32/T']]) {
        const column = source.split('\n')[line - 1].indexOf('list/' + name) + 1
        const type = `(-> (list/T i32/T) (-> i32/T ${result} :effects [(row 1)]) (list/T i32/T) :effects [(row 1)])`
        assert.deepEqual(await request(`type ${line} ${column}`), {ok: true, type})
      }
      assert.deepEqual(await request('effects local'), {ok: true, effects: '(effects)'})
      const output = join(dir, 'lists.wasm')
      const built = spawnSync(dx, ['build', ...selected, '--module', file, '-o', output])
      assert.equal(built.status, 0, built.stderr.toString())
      const trace = []
      const {exports} = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(output)), {env: {
        read(n) { trace.push(['read', n]); return n },
        write(n) { trace.push(['write', n]); return n === 3 },
      }})
      assert.equal(exports.local(), 2)
      assert.deepEqual(trace, [])
      assert.equal(exports.mapped(), 2)
      assert.deepEqual(trace.splice(0), [['read', 3], ['read', 7]])
      assert.equal(exports.filtered(), 1)
      assert.deepEqual(trace, [['write', 3], ['write', 7]])
      writeFileSync(file, source.replace('[write]', '[read]'))
      assert.match((await request()).diagnostic, /filtered -> list\/filter -> list\/filter-into -> write -> env.write/)
    }

    // Each use of the same imported helper instantiates its callback row independently.
    for (const row of ['', ' :effects [(row E)]']) {
      writeFileSync(dep, `(export/fn invoke [(f (-> i32/T${row}))] i32/T${row} (f))`)
      const source = `(import dep :as api)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(export/fn direct [] i32/T :effects [read tick]
  (+ (api/invoke read) (api/invoke tick)))
(export/fn alias [] i32/T :effects [read tick]
  (let via api/invoke
    (+ (via read) (via tick))))`
      writeFileSync(file, source)
      const type = '(-> (-> i32/T :effects [(row 0)]) i32/T :effects [(row 0)])'
      for (const at of ['5 7', '5 25', '7 8', '8 9', '8 20']) {
        assert.deepEqual(await request('type ' + at), {ok: true, type})
      }
      const output = join(dir, 'independent-rows.wasm')
      const built = spawnSync(dx, ['build', ...selected, '--module', file, '-o', output])
      assert.equal(built.status, 0, built.stderr.toString())
      const module = new WebAssembly.Module(readFileSync(output))
      const names = ['read', 'tick']
      assert.deepEqual(WebAssembly.Module.imports(module), names.map(name => ({module: 'env', name, kind: 'function'})))
      const trace = []
      const instance = new WebAssembly.Instance(module, {env: {
        read() { trace.push('read'); return 17 },
        tick() { trace.push('tick'); return 25 },
      }})
      for (const name of ['direct', 'alias']) {
        const paths = names.map(host => `  (import/fn "env" "${host}" (path "${name}" "api/invoke" "${host}"))`)
        assert.deepEqual(await request('effects ' + name), {ok: true, effects: `(effects\n${paths.join('\n')})`})
        assert.equal(instance.exports[name](), 42)
        assert.deepEqual(trace.splice(0), names)
      }
      writeFileSync(file, source.replace('[read tick]\n  (let', '[read]\n  (let'))
      assert.match((await request()).diagnostic, /cannot verify :effects \[read\]: alias -> api\/invoke -> tick -> env.tick/)
    }

    // Reuse one imported helper without carrying a previous callback's imports into a later call.
    for (const bound of ['', ' :effects [log (call f)]']) {
      writeFileSync(dep, `(export/import/fn log "env" "log" [] i32/T)
(export/fn invoke [(f (-> i32/T))] i32/T${bound} (+ (log) (f)))`)
      for (const [callback, allowRead] of [['local', false], ['read', true], ['read', false], ['api/log', false]]) {
        writeFileSync(file, `(import dep :as api)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 1)
(fn run [] i32/T :effects [api/log${allowRead ? ' read' : ''}]
  (let invoke api/invoke
    (+ (invoke local) (invoke ${callback}))))`)
        if (callback === 'read' && !allowRead) {
          assert.match((await request()).diagnostic, /cannot verify :effects \[api\/log\]: run -> api\/invoke -> read -> env.read/)
          continue
        }
        const type = '(-> (-> i32/T :effects [(row 0)]) i32/T :effects [api/log (row 0)])'
        for (const at of ['5 9', '5 18', '6 10', '6 25']) {
          assert.deepEqual(await request('type ' + at), {ok: true, type})
        }
        assert.deepEqual(await request('effects api/invoke'), {
          ok: true,
          effects: '(effects\n  (callback "f" (path "api/invoke"))\n  (import/fn "env" "log" (path "api/invoke" "api/log")))'
        })
        const read = allowRead ? '\n  (import/fn "env" "read" (path "run" "api/invoke" "read"))' : ''
        assert.deepEqual(await request('effects run'), {
          ok: true,
          effects: `(effects\n  (import/fn "env" "log" (path "run" "api/invoke" "api/log"))${read})`
        })
      }
    }

    // An implementation edit in a dependency can change the row without changing the arrow.
    writeFileSync(file, `(import dep :as api)
(fn root [] i32/T :effects [api/read]
  (let use api/invoke
    (+ ((use i32/T) api/local)
      ((use bool/T) api/local))))`)
    for (const flipped of [false, true, false]) {
      writeFileSync(dep, `(export/import/fn read "env" "read" [] i32/T)
(export/fn local [] i32/T 0)
(export/trait Source (value [] i32/T :static))
(impl Source i32/T (value ${flipped ? 'read' : 'local'}))
(impl Source bool/T (value ${flipped ? 'local' : 'read'}))
(export/fn (invoke (A Source)) [(f (-> i32/T))] i32/T
  (+ (f) (method/static Source value A)))`)
      assert.deepEqual(await request('type 3 8'), {ok: true, type: '(-> (-> i32/T) i32/T)'})
      for (const [at, reads] of [['4 10', flipped], ['5 9', !flipped]]) {
        const fixed = reads ? 'api/read ' : ''
        const type = `(-> (-> i32/T :effects [(row 0)]) i32/T :effects [${fixed}(row 0)])`
        assert.deepEqual(await request('type ' + at), {ok: true, type})
        assert.deepEqual(await request('definition ' + at), {ok: true, definition: file + ':3:8'})
      }
    }

    // Generic aliases disappear from the checked body before position queries run.
    writeFileSync(file, `(fn (invoke A) [(x A) (f (-> A A))] A (f x))
(fn add-one [(x i32/T)] i32/T (+ x 1))
(fn run [] i32/T
  (let alias invoke
    (alias 41 add-one)))`)
    for (const [at, t] of [['1 6', 'A'], ['4 8', 'A'], ['4 16', 'A'], ['5 6', 'i32/T']]) {
      assert.deepEqual(await request('type ' + at), {
        ok: true, type: `(-> ${t} (-> ${t} ${t} :effects [(row 1)]) ${t} :effects [(row 1)])`
      })
    }
    assert.deepEqual(await request('definition 5 6'), {ok: true, definition: file + ':4:8'})

    // A partial answer would hide the second operation from a caller reading the type.
    writeFileSync(file, `(struct Hooks [(method (-> i32/T))])
(fn probe [(f (-> i32/T)) (hooks Hooks)] i32/T
  (+ (f) (apply (get hooks method))))
(fn native [(f (-> i32/T)) (n (FnRef i32/T))] i32/T
  (+ (f) (apply n)))
(fn skip [(f (-> i32/T))] i32/T 42)
(fn missing [(f (-> i32/T)) (g (-> (-> i32/T)))] i32/T
  (+ (f) (apply (g))))`)
    for (const [line, type] of [
      [2, '(-> (-> i32/T :effects [(row 0)]) Hooks i32/T :effects [(row (get 1 method)) (row 0)])'],
      [4, '(-> (-> i32/T :effects [(row 0)]) (FnRef i32/T :effects [(row 1)]) i32/T :effects [(row 0) (row 1)])'],
      [6, '(-> (-> i32/T) i32/T :effects [])'],
      [7, '(-> (-> i32/T) (-> (-> i32/T)) i32/T)'],
    ]) {
      assert.deepEqual(await request(`type ${line} 6`), {ok: true, type})
    }
    assert.match((await request('effects missing')).effects, /unresolved "indirect call"/)

    // The imported signature owns its permission even when a local import has the same name.
    for (const [kind, argument, call] of [['->', 'd/read', '(f)'], ['FnRef', '(ref/func d/read)', '(apply f)']]) {
      writeFileSync(file, `(import dep :as d)
(import/fn read "env" "read" [] i32/T)
(fn run [] i32/T (d/use ${argument}))`)
      for (const name of ['read', 'tick', 'read']) {
        writeFileSync(dep, `(export/import/fn read "env" "read" [] i32/T)
(export/import/fn tick "env" "tick" [] i32/T)
(export/fn use [(f (${kind} i32/T :effects [${name}]))] i32/T ${call})`)
        if (name === 'tick') {
          assert.match((await request()).diagnostic, /cannot verify :effects \[d\/tick\]: run -> d\/read -> env.read/)
        } else {
          assert.deepEqual(await request('type 3 19'), {ok: true, type: `(-> (${kind} i32/T :effects [d/read]) i32/T)`})
          assert.deepEqual(await request('effects run'), {
            ok: true,
            effects: '(effects\n  (import/fn "env" "read" (path "run" "d/use" "d/read")))'
          })
        }
      }
    }

    // A dependency edit changes both the field type and the proof required at construction.
    writeFileSync(file, `(import dep :as api)
(fn run [] i32/T :effects [api/read] (apply (get (new api/Hooks api/read) run)))`)
    for (const bound of ['read', 'tick', 'read']) {
      writeFileSync(dep, `(export/import/fn read "env" "read" [] i32/T)
(export/import/fn tick "env" "tick" [] i32/T)
(export/struct Hooks [(run (-> i32/T :effects [${bound}]))])`)
      if (bound === 'tick') {
        assert.match((await request()).diagnostic, /callback field 'run' exceeds .*run -> api\/read -> env.read/)
      } else {
        assert.deepEqual(await request('type 2 76'), {ok: true, type: '(-> i32/T :effects [api/read])'})
        assert.deepEqual(await request('effects run'), {
          ok: true, effects: '(effects\n  (import/fn "env" "read" (path "run" "api/read")))'
        })
      }
    }

    // Widening the field invalidates a narrower forwarding site even though the initializer still fits.
    writeFileSync(file, `(import dep :as api)
(import std/option)
(fn pass [(v (option/T (-> i32/T :effects [api/read])))] i32/T :effects [api/read]
  (match v ((Some f) (f)) ((None) 0)))
(fn run [] i32/T :effects [api/read] (pass (get (new api/Hooks {run api/read}) run)))`)
    for (const bound of ['read', 'read tick', 'read']) {
      writeFileSync(dep, `(import std/option :as o)
(export/import/fn read "env" "read" [] i32/T)
(export/import/fn tick "env" "tick" [] i32/T)
(export/struct Hooks [(run (o/T (-> i32/T :effects [${bound}])) :optional)])`)
      if (bound === 'read tick') {
        assert.match((await request()).diagnostic, /callback argument 'v' exceeds .*run -> api\/tick -> env.tick/)
      } else {
        assert.deepEqual(await request('type 5 80'), {ok: true, type: '(option/T (-> i32/T :effects [api/read]))'})
        assert.deepEqual(await request('effects run'), {
          ok: true, effects: '(effects\n  (import/fn "env" "read" (path "run" "pass" "api/read")))'
        })
      }
    }

    // A saved callback and a saved receiver observe opposite sides of the same write.
    for (const checked of [false, true, false]) {
      const bound = checked ? ' :effects [read tick]' : ''
      writeFileSync(dep, `(export/import/fn read "env" "read" [] i32/T)
(export/import/fn tick "env" "tick" [] i32/T)
(export/struct Box [(mut task (-> i32/T${bound}))])
(export/fn defer [(h Box)] (-> i32/T) :effects [] (lambda [] (apply (get h task))))
(export/fn copy [(h Box)] (-> i32/T) :effects [] (get h task))`)
      const source = `(import dep)
(export/fn discard [] i32/T :effects []
  (let job (dep/defer (new dep/Box dep/read)) 0))
(export/fn run [] i32/T${checked ? ' :effects [dep/read dep/tick]' : ''}
  (let/* [
    (h (new dep/Box dep/read))
    (later (dep/defer h))
    (before (dep/copy h))]
    (do (set h task dep/tick) (+ (before) (later)))))`
      writeFileSync(file, source)
      assert.deepEqual(await request('effects discard'), {ok: true, effects: '(effects)'})
      const effects = checked
        ? '(effects\n  (import/fn "env" "read" (path "run" "dep/read"))\n  (import/fn "env" "tick" (path "run" "dep/tick")))'
        : '(effects\n  (unresolved "indirect call" (path "run")))'
      assert.deepEqual(await request('effects run'), {ok: true, effects})
      const output = join(dir, 'mutable-capture.wasm')
      const built = spawnSync(dx, ['build', ...selected, '--module', file, '-o', output])
      assert.equal(built.status, 0, built.stderr.toString())
      const trace = []
      const instance = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(output)), {env: {
        read() { trace.push('read'); return 12 },
        tick() { trace.push('tick'); return 30 },
      }})
      assert.equal(instance.exports.discard(), 0)
      assert.deepEqual(trace, [])
      assert.equal(instance.exports.run(), 42)
      assert.deepEqual(trace, ['read', 'tick'])
      writeFileSync(file, source.replace(/\(export\/fn run \[\] i32\/T.*/, '(export/fn run [] i32/T :effects [dep/read]'))
      assert.match((await request()).diagnostic, checked ? /run -> dep\/tick -> env.tick/ : /run -> indirect call/)
    }

    // Recheck assignments in a dependent file even when the changed field is never read.
    writeFileSync(file, `(import dep :as api)
(fn install [(h api/Hooks)] unit/T :effects []
  (let alias h (set alias run (lambda [] (api/read)))))`)
    for (const bound of ['read', 'tick', 'read']) {
      writeFileSync(dep, `(export/import/fn read "env" "read" [] i32/T)
(export/import/fn tick "env" "tick" [] i32/T)
(export/struct Hooks [(mut run (-> i32/T :effects [${bound}]))])`)
      if (bound === 'tick') {
        assert.match((await request()).diagnostic, /callback field 'run' exceeds .*install -> api\/read -> env.read/)
      } else {
        assert.deepEqual(await request('type 3 28'), {ok: true, type: '(-> i32/T :effects [api/read])'})
        assert.deepEqual(await request('effects install'), {ok: true, effects: '(effects)'})
      }
    }

    // Changing a case annotation invalidates both the construction proof and the pattern binder.
    writeFileSync(file, `(import dep :as api)
(fn run [] i32/T :effects [api/read]
  (match (variant api/Event Run 1 api/read)
    ((Run _ f) (f))
    ((Idle) 0)))`)
    for (const bound of ['read', 'tick', 'read tick', 'read']) {
      writeFileSync(dep, `(export/import/fn read "env" "read" [] i32/T)
(export/import/fn tick "env" "tick" [] i32/T)
(export/enum Event (Run i32/T (-> i32/T :effects [${bound}])) (Idle))`)
      if (bound === 'tick') {
        assert.match((await request()).diagnostic, /callback payload 'Run\[2\]' exceeds .*run -> api\/read -> env.read/)
      } else if (bound === 'read tick') {
        assert.match((await request()).diagnostic, /run -> api\/tick -> env.tick/)
      } else {
        assert.deepEqual(await request('type 4 13'), {ok: true, type: '(-> i32/T :effects [api/read])'})
        assert.deepEqual(await request('effects run'), {
          ok: true, effects: '(effects\n  (import/fn "env" "read" (path "run" "api/read")))'
        })
      }
    }

    // Both the declaration and each specialization need the imported case's current bound.
    for (const owner of ['api/Event', '(api/Event i32/T)']) {
      writeFileSync(file, `(import dep :as api)
(fn run [] i32/T :effects [api/read]
  (let/* [
    (make (variant/fn ${owner} Run))
    (alias make)
    (event (apply alias 2 api/read))]
    (match event ((Run n f) (+ n (f))) ((Idle) 0))))`)
      for (const bound of ['read', 'tick', 'read']) {
        writeFileSync(dep, `(export/import/fn read "env" "read" [] i32/T)
(export/import/fn tick "env" "tick" [] i32/T)
(export/enum (Event A) (Run A (-> i32/T :effects [${bound}])) (Idle))`)
        if (bound === 'tick') {
          assert.match((await request()).diagnostic, /callback argument 'alias' exceeds .*run -> api\/read -> env.read/)
        } else {
          const arrow = item => `(-> ${item} (-> i32/T :effects [api/read]) (api/Event ${item}))`
          assert.deepEqual(await request('type 5 7'), {ok: true, type: arrow(owner === 'api/Event' ? 'A' : 'i32/T')})
          assert.deepEqual(await request('type 6 20'), {ok: true, type: arrow('i32/T')})
          assert.deepEqual(await request('effects run'), {
            ok: true, effects: '(effects\n  (import/fn "env" "read" (path "run" "api/read")))'
          })
        }
      }
    }

    // Return permissions belong to the producer and must refresh in the importing namespace.
    for (const kind of ['->', 'FnRef']) for (const optional of [false, true]) {
      const call = optional ? '(match (api/make) ((Some f) (apply f)) ((None) 0))' : '(apply (api/make))'
      const wrap = type => optional ? `(option/T ${type})` : type
      writeFileSync(file, `(import dep :as api)
(import std/option)
(fn run [] i32/T :effects [api/read] ${call})`)
      for (const [bound, body] of [['read', 'read'], ['tick', 'tick'], ['read', 'tick'], ['read', 'read']]) {
        const target = kind === 'FnRef' ? `(ref/func ${body})` : `(lambda [] (${body}))`
        const value = optional ? `(variant _ Some ${target})` : target
        const result = wrap(`(${kind} i32/T :effects [${bound}])`)
        writeFileSync(dep, `(import std/option)
(export/import/fn read "env" "read" [] i32/T)
(export/import/fn tick "env" "tick" [] i32/T)
(export/fn make [] ${result} :effects [] ${value})`)
        if (bound !== body) {
          assert.match((await request()).diagnostic, /returned callback exceeds .*make -> tick -> env.tick/)
        } else if (bound === 'tick') {
          assert.match((await request()).diagnostic, /run -> api\/tick -> env.tick/)
        } else {
          const imported = wrap(`(${kind} i32/T :effects [api/read])`)
          assert.deepEqual(await request('type 3 48'), {ok: true, type: `(-> ${imported} :effects [])`})
          assert.deepEqual(await request('effects run'), {
            ok: true, effects: '(effects\n  (import/fn "env" "read" (path "run" "api/read")))'
          })
        }
      }
    }

    // Changing a nested requirement changes which helpers the caller can pass.
    writeFileSync(file, `(import dep)
(fn invoke [(f (-> i32/T :effects []))] i32/T (f))
(fn run [] i32/T (dep/pass invoke))`)
    for (const required of [true, false, true]) {
      const type = required ? '(-> i32/T :effects [])' : '(-> i32/T)'
      writeFileSync(dep, `(export/fn pass [(k (-> ${type} i32/T))] i32/T (k (lambda [] 42)))`)
      if (required) {
        assert.deepEqual(await request('type 3 19'), {ok: true, type: `(-> (-> ${type} i32/T :effects [(row 0)]) i32/T :effects [(row 0)])`})
      } else {
        assert.match((await request()).diagnostic, /must be called directly/)
      }
    }

    // Only the imported arm changes which callback it relies on.
    for (const choice of ['(if flag left dep/pick)', '(select left dep/pick flag)', '(match flag (true left) (_ dep/pick))']) {
      writeFileSync(file, `(import dep)
(fn local [] i32/T 42)
(fn left [(f (-> i32/T :effects [])) (g (-> i32/T))] i32/T (f))
(fn pass [(k (-> (-> i32/T :effects []) (-> i32/T) i32/T))] i32/T (k local local))
(fn run [(flag bool/T)] i32/T (pass ${choice}))`)
      for (const swap of [false, true, false]) {
        const inputs = ['(-> i32/T :effects [])', '(-> i32/T)']
        if (swap) inputs.reverse()
        writeFileSync(dep, `(export/fn pick [(f ${inputs[0]}) (g ${inputs[1]})] i32/T (g))`)
        if (swap) {
          assert.match((await request()).diagnostic, /must be called directly/)
        } else {
          assert.deepEqual(await request('effects run'), {ok: true, effects: '(effects)'})
        }
      }
    }

    // Changing only a dependency's callback guarantee must invalidate the caller.
    for (const [required, target] of [[false, 'read'], [true, 'read'], [true, 'local'], [false, 'read']]) {
      const type = required ? '(-> i32/T :effects [])' : '(-> i32/T)'
      writeFileSync(dep, `(export/fn invoke [(f ${type})] i32/T (f))`)
      writeFileSync(file, `(import dep)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn run [] i32/T (dep/invoke ${target}))`)
      if (required && target === 'read') {
        assert.match((await request()).diagnostic, /callback argument 'f' must be host-independent: .*run -> read -> env.read$/)
      } else {
        const inferred = '(-> (-> i32/T :effects [(row 0)]) i32/T :effects [(row 0)])'
        assert.deepEqual(await request('type 4 19'), {ok: true, type: required ? `(-> ${type} i32/T)` : inferred})
        assert.deepEqual(await request('effects run'), {
          ok: true,
          effects: required ? '(effects)' : '(effects\n  (import/fn "env" "read" (path "run" "dep/invoke" "read")))'
        })
      }
    }

    // Recheck a long alias chain after changes to the imported declaration alone.
    const chain = Array.from({length: 4000}, (_, i) => `    (a${i + 1} a${i})`).join('\n')
    writeFileSync(file, `(import dep)
(import/fn read "env" "read" [] i32/T)
(fn run [] i32/T
  (let/* [
    (a0 dep/invoke)
${chain}]
    (apply a4000 read)))`)
    for (const required of [false, true, false]) {
      const type = required ? '(-> i32/T :effects [])' : '(-> i32/T)'
      writeFileSync(dep, `(export/fn invoke [(f ${type})] i32/T (f))`)
      const reply = await request()
      assert.equal(reply.ok, !required, reply.diagnostic)
      if (required) assert.match(reply.diagnostic, /callback argument 'f' must be host-independent/)
    }

    // A long alias chain can also end in a checked argument.
    writeFileSync(file, `(import dep)
(fn local [] i32/T 42)
(fn pass [(k (-> (-> i32/T :effects []) i32/T))] i32/T (k local))
(fn run [] i32/T :effects []
  (pass (let/* [
    (a0 dep/invoke)
${chain}]
    (do 0 a4000))))`)
    for (const body of ['(f)', '(read)', '(f)']) {
      writeFileSync(dep, `(export/import/fn read "env" "read" [] i32/T)
(export/fn invoke [(f (-> i32/T :effects []))] i32/T ${body})`)
      const reply = await request()
      if (body === '(read)') {
        assert.match(reply.diagnostic, /run -> pass -> dep\/invoke -> dep\/read -> env.read/)
      } else {
        assert.equal(reply.ok, true, reply.diagnostic)
      }
    }

    // Repeated calls to one captured lambda must share its proof.
    const layers = Array.from({length: 2000}, (_, i) =>
      `  (f${i + 1} (lambda [] i32/T (+ (f${i}) (f${i}))))`).join('\n')
    for (const first of ['42', '(read)']) {
      writeFileSync(file, `(import/fn read "env" "read" [] i32/T)
(fn use [(f (-> i32/T :effects []))] i32/T :effects [] (f))
(fn run [] i32/T
  (let/* [
    (f0 (lambda [] i32/T ${first}))
${layers}]
    (use f2000)))`)
      const reply = await request()
      assert.equal(reply.ok, first === '42', reply.diagnostic)
      if (!reply.ok) assert.match(reply.diagnostic, /run -> read -> env.read$/)
    }

    // Editing only the nested field pattern must invalidate the previous callback selection.
    for (const field of ['local', 'remote', 'missing', 'local']) {
      writeFileSync(file, `(import std/option)
(import/fn read "env" "read" [] i32/T)
(type/alias Callback (option/T (-> i32/T)))
(struct Hooks [(local Callback :optional) (remote Callback :optional) (missing Callback :optional)])
(enum Action (Use Hooks) (Skip))
(fn pure [] i32/T 42)
(fn invoke [(action Action)] i32/T
  (match action ((Use {${field} (Some f)}) (f)) (_ 0)))
(fn run [] i32/T (invoke (variant Action Use (new Hooks {remote read local pure}))))`)
      assert.deepEqual(await request('effects run'), {
        ok: true,
        effects: field === 'remote' ? '(effects\n  (import/fn "env" "read" (path "run" "invoke" "read")))' : '(effects)'
      })
    }

    // An absent case and an unknown payload must stay distinct across edits.
    const imported = '\n  (import/fn "env" "read" (path "run" "invoke" "read"))'
    const unresolved = '\n  (unresolved "indirect call" (path "run" "invoke"))'
    for (const [binding, call] of [['{run f}', '(f)'], ['h', '(apply (get h run))']]) {
      for (const [first, branch, findings] of [
        ['(new Hook local read)', 'Skip', ''],
        ['(new Hook local read)', 'Second (new Hook read local)', imported],
        ['(new Hook local read)', 'Second (get box item)', unresolved],
        ['(get box item)', 'Second (new Hook read local)', imported + unresolved],
        ['(new Hook read local)', 'Second (get box item)', imported + unresolved],
        ['(new Hook local read)', 'Skip', ''],
      ]) {
        const effects = `(effects${findings})`
        writeFileSync(file, `(import/fn read "env" "read" [] i32/T)
(struct Hook [(run (-> i32/T)) (unused (-> i32/T))])
(struct Box [(mut item Hook)])
(enum Action (First Hook) (Second Hook) (Skip))
(fn local [] i32/T 42)
(fn invoke [(x Action)] i32/T
  (match x
    ((:or (First ${binding}) (Second ${binding})) ${call})
    ((Skip) 0)))
(fn run [(flag bool/T) (box Box)] i32/T
  (invoke
    (if flag
      (variant Action First ${first})
      (variant Action ${branch}))))`)
        assert.deepEqual(await request('effects run'), {ok: true, effects})
      }
    }

    // A text line cursor stores the input iterator inside another record.
    writeFileSync(file, readFileSync(new URL('../tests/fixtures/cli/read-integers.dx', import.meta.url)))
    const lines = await request('effects main')
    assert.equal(lines.ok, true)
    assert.doesNotMatch(lines.effects, /\(unresolved /)
    assert.deepEqual(Array.from(lines.effects.matchAll(/\(import\/fn "wasi_snapshot_preview1" "([^"]+)"/g),
      match => match[1]), ['fd_read', 'fd_write', 'proc_exit'])

    // Each tree has exponentially many paths but only one distinct child per level.
    // Build two independent copies so sharing within one expression cannot hide a slow comparison.
    const levels = 40
    const declarations = []
    const bindings = ['(a (new Hooks local))', '(b (new Hooks local))']
    let leftPath = 'root'
    for (let i = 1; i <= levels; i++) {
      const type = i === 1 ? 'Hooks' : 'Branch' + (i - 1)
      declarations.push(`(struct Branch${i} [(left ${type}) (right ${type})])`)
      for (const prefix of ['a', 'b']) {
        const child = i === 1 ? prefix : prefix + (i - 1)
        bindings.push(`(${prefix}${i} (new Branch${i} ${child} ${child}))`)
      }
      leftPath = `(get ${leftPath} left)`
    }
    writeFileSync(file, `(struct Hooks [(run (-> i32/T))])
(fn local [] i32/T 42)
${declarations.join('\n')}
(fn invoke [(root Branch${levels})] i32/T (apply (get ${leftPath} run)))
(fn run [] i32/T
  (let/* [
    ${bindings.join('\n    ')}]
    (+ (invoke a${levels}) (invoke b${levels}))))`)
    assert.deepEqual(await request('effects run'), {ok: true, effects: '(effects)'})

    // Joining the two trees must reuse the merged child as well as its type.
    for (const callback of ['local', 'read', 'local']) {
      const paths = [...bindings]
      paths[1] = `(b (new Hooks ${callback}))`
      writeFileSync(file, `(import/fn read "env" "read" [] i32/T)
(struct Hooks [(run (-> i32/T))])
(fn local [] i32/T 42)
${declarations.join('\n')}
(fn invoke [(root Branch${levels})] i32/T (apply (get ${leftPath} run)))
(fn run [(flag bool/T)] i32/T
  (let/* [
    ${paths.join('\n    ')}]
    (invoke (if flag a${levels} b${levels}))))`)
      assert.deepEqual(await request('effects run'), {
        ok: true,
        effects: callback === 'local' ? '(effects)' : '(effects\n  (import/fn "env" "read" (path "run" "invoke" "read")))'
      })
    }

    // Merging a parameter with a shared tree must only follow the requested path.
    const tree = [...bindings]
    tree[0] = '(a (new Hooks read))'
    const path = '\n  (callback "input"' + ' "left"'.repeat(levels) + ' "run" (path "run" "invoke"))'
    for (const other of [`b${levels}`, 'input', '(get box item)', `b${levels}`]) {
      writeFileSync(file, `(import/fn read "env" "read" [] i32/T)
(struct Hooks [(run (-> i32/T))])
(fn local [] i32/T 42)
${declarations.join('\n')}
(enum Tree (First Branch${levels}) (Second Branch${levels}))
(struct Box [(mut item Branch${levels})])
(fn invoke [(tree Tree)] i32/T
  (match tree
    ((:or (First root) (Second root)) (apply (get ${leftPath} run)))))
(fn run [(flag bool/T) (input Branch${levels}) (box Box)] i32/T
  (let/* [
    ${tree.join('\n    ')}]
    (invoke (if flag (variant Tree First a${levels}) (variant Tree Second ${other})))))`)
      const effects = `(effects${other === 'input' ? path : ''}${imported}${other === '(get box item)' ? unresolved : ''})`
      assert.deepEqual(await request('effects run'), {ok: true, effects})
    }

    // Each level uses the same summary twice, so naive expansion doubles at every step.
    // Only query effects here because executing the program really would do that work.
    const depth = 24
    const wrappers = Array.from({length: depth}, (_, i) =>
      `(fn make${i + 1} [(f (-> i32/T))] Hooks (let a (make${i} f) (make${i} (get a run))))`)
    for (const callback of ['local', 'read', 'local']) {
      writeFileSync(file, `(import/fn read "env" "read" [] i32/T)
(struct Hooks [(run (-> i32/T))])
(fn local [] i32/T 42)
(fn make0 [(f (-> i32/T))] Hooks (new Hooks f))
${wrappers.join('\n')}
(fn run [] i32/T (apply (get (make${depth} ${callback}) run)))`)
      assert.deepEqual(await request('effects run'), {
        ok: true,
        effects: callback === 'local' ? '(effects)' : '(effects\n  (import/fn "env" "read" (path "run" "read")))'
      })
    }

    writeFileSync(file, `(import dep :as api)
(fn run [] i32/T (api/helper))`)
    for (const host of [false, true, false]) {
      writeFileSync(dep, `(export/import/fn read "env" "read" [] i32/T)
(export/fn helper [] i32/T ${host ? '(read)' : '0'})`)
      assert.deepEqual(await request('effects run'), {
        ok: true,
        effects: host ? '(effects\n  (import/fn "env" "read" (path "run" "api/helper" "api/read")))' : '(effects)'
      })
    }
    assert.deepEqual(await request('effects missing'), {ok: false, diagnostic: 'unknown function missing'})

    // Editing only the helper changes the selected case and the concrete host call.
    writeFileSync(file, `(import dep :as api)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn run [(task api/Task)] i32/T (api/invoke task))
(fn root [(flag bool/T)] i32/T (run (if flag (variant _ Ok read) (variant _ Err tick))))`)
    for (const tag of ['Ok', 'Err', 'Ok']) {
      writeFileSync(dep, `(import std/result)
(export/type Task (result/T (-> i32/T) (-> i32/T)))
(export/fn invoke [(t Task)] i32/T (match t ((${tag} f) (f)) (_ 0)))`)
      const host = tag === 'Ok' ? 'read' : 'tick'
      const queries = ['effects run', 'effects root']
      const replies = freshReplies(queries)
      assert.deepEqual(replies, [
        {ok: true, effects: `(effects\n  (callback "task" (case "${tag}") (path "run" "api/invoke")))`},
        {ok: true, effects: `(effects\n  (import/fn "env" "${host}" (path "root" "run" "api/invoke" "${host}")))`},
      ])
      for (const [i, query] of queries.entries()) assert.deepEqual(await request(query), replies[i])
    }

    writeFileSync(file, `(import std/option)
(import/fn read "env" "read" [] i32/T)
(type/alias Hook (option/T (-> i32/T)))
(fn invoke [(o Hook)] i32/T :effects [(call o)] (match o ((Some f) (f)) ((None) 0)))
(struct Hooks [(other Hook)])
(fn run [(o Hook) (hooks Hooks) (flag bool/T)] i32/T
  (do (invoke (variant Hook None)) (invoke o)
    (invoke (if flag (variant Hook Some read) (get hooks other)))))`)
    assert.deepEqual(await request('definition 4 45'), {ok: true, definition: file + ':4:14'})
    assert.deepEqual(await request('type 4 45'), {ok: true, type: '(option/T (-> i32/T))'})
    assert.deepEqual(await request('effects invoke'), {
      ok: true, effects: '(effects\n  (callback "o" (path "invoke")))'
    })
    assert.deepEqual(await request('effects run'), {
      ok: true,
      effects: '(effects\n  (callback "hooks" "other" (path "run" "invoke"))' +
        '\n  (callback "o" (path "run" "invoke"))' +
        '\n  (import/fn "env" "read" (path "run" "invoke" "read")))'
    })

    // Editing only the field name must invalidate both the proof and editor queries.
    for (const field of ['run', 'other', 'run']) {
      writeFileSync(file, `(struct (H A) [(run (-> A)) (other (-> A))])
(fn (use A) [(h (H A))] A
  :effects [(call (get h ${field}))]
  (apply (get h run)))`)
      await compare(field === 'run')
      if (field === 'other') {
        assert.match((await request()).diagnostic, /\(call \(get h other\)\)\]: use -> indirect call$/)
      } else {
        for (const [column, type, location] of [[24, '(H A)', ':2:15'], [26, '(-> A)', ':1:17']]) {
          assert.deepEqual(await request('type 3 ' + column), {ok: true, type})
          assert.deepEqual(await request('definition 3 ' + column), {ok: true, definition: file + location})
        }
      }
    }
    // Recheck visibility and substitutions when only the declaring namespace changes.
    writeFileSync(file, `(import dep :as api)
(fn use [(h (api/Hooks i32/T))] i32/T
  :effects [(call (get h run))]
  (api/invoke h))`)
    for (const kind of ['struct', 'struct/opaque', 'struct']) {
      writeFileSync(dep, `(export/${kind} (Hooks A) [(run (-> A)) (unused (-> A))])
(export/fn (invoke A) [(h (Hooks A))] A :effects [(call (get h run))]
  (apply (get h run)))`)
      if (kind === 'struct/opaque') {
        assert.match((await request()).diagnostic, /opaque record '\(api\/Hooks i32\/T\)'$/)
      } else {
        assert.deepEqual(await request('type 3 26'), {ok: true, type: '(-> i32/T)'})
        assert.deepEqual(await request('definition 3 26'), {ok: true, definition: dep + ':1:28'})
        assert.deepEqual(await request('effects use'), {
          ok: true, effects: '(effects\n  (callback "h" "run" (path "use" "api/invoke")))'
        })
      }
    }
    // Changing only the grant must invalidate a previously checked body.
    for (const grant of ['Ok', 'Err', 'Ok']) {
      const annotation = `  :effects [(call (get box task) ${grant})]`
      writeFileSync(file, `(import std/result)
(struct Box [(task (result/T (-> i32/T) (-> i32/T)))])
(fn run [(box Box)] i32/T
${annotation}
  (match (get box task) ((Ok f) (f)) ((Err _) 0)))`)
      const column = annotation.indexOf('task') + 1
      const queries = grant === 'Ok' ? ['effects run', 'check', 'type 4 ' + column, 'definition 4 ' + column] : ['check']
      const replies = freshReplies(queries)
      if (grant === 'Ok') {
        assert.deepEqual(replies, [
          {ok: true, effects: '(effects\n  (callback "box" "task" (case "Ok") (path "run")))'},
          {ok: true}, {ok: true, type: '(result/T (-> i32/T) (-> i32/T))'},
          {ok: true, definition: file + ':2:15'},
        ])
      } else {
        assert.ok(replies[0].diagnostic.endsWith('cannot verify ' + annotation.trim() + ': run -> indirect call'))
      }
      for (const [i, query] of queries.entries()) assert.deepEqual(await request(query), replies[i])
    }

    // A case projection must not outlive a change to the field's visibility or mutability.
    writeFileSync(file, `(import dep :as api)
(struct Outer [(inner api/Box)])
(fn run [(o Outer)] i32/T (api/invoke (get o inner)))`)
    for (const [kind, field, tag] of [
      ['struct', 'task', 'Ok'], ['struct/opaque', 'task', 'Ok'],
      ['struct', 'task', 'Err'], ['struct', 'mut task', 'Err'], ['struct', 'task', 'Ok'],
    ]) {
      writeFileSync(dep, `(import std/result)
(export/${kind} Box [(${field} (result/T (-> i32/T) (-> i32/T)))])
(export/fn invoke [(box Box)] i32/T
  (match (get box task) ((${tag} f) (f)) (_ 0)))`)
      const query = 'effects run'
      const finding = kind === 'struct' && field === 'task'
        ? `callback "o" "inner" "task" (case "${tag}")`
        : 'unresolved "indirect call"'
      const expected = {ok: true, effects: `(effects\n  (${finding} (path "run" "api/invoke")))`}
      assert.deepEqual(freshReplies([query]), [expected])
      assert.deepEqual(await request(query), expected)
      const batch = 'effects api/invoke run api/invoke'
      const imported = await request('effects api/invoke')
      assert.equal(imported.ok, true)
      const entry = (name, tree) => `  (report "${name}" ${tree.replaceAll('\n', '\n  ')})`
      const first = entry('api/invoke', imported.effects)
      const reports = {ok: true, effects: `(reports\n${first}\n${entry('run', expected.effects)}\n${first})`}
      assert.deepEqual(await request(batch), reports)
      assert.deepEqual(await request('effects run missing api/invoke'), {ok: false, diagnostic: 'unknown function missing'})
      assert.deepEqual(await request(batch), reports)
      assert.deepEqual(freshReplies([batch]), [reports])
    }

    // A visible parent cannot expose the fields of an opaque child.
    for (const kind of ['struct', 'struct/opaque', 'struct']) {
      writeFileSync(dep, `(export/${kind} (Hook A) [(run (-> A))])
(export/fn (invoke A) [(h (Hook A))] A :effects [(call (get h run))]
  (apply (get h run)))`)
      const nested = `(import dep :as api)
(struct Box [(inner (api/Hook i32/T))])
(fn read [(box Box)] i32/T
  :effects [(call (get (get box inner) run))]
  (api/invoke (get box inner)))`
      writeFileSync(file, nested)
      if (kind === 'struct/opaque') {
        assert.match((await request()).diagnostic, /:4:40: opaque record '\(api\/Hook i32\/T\)'$/)
        writeFileSync(file, nested.replace(/  :effects .*\n/, ''))
        assert.deepEqual(await request('effects read'), {
          ok: true, effects: '(effects\n  (unresolved "indirect call" (path "read" "api/invoke")))'
        })
      } else {
        for (const [column, type, definition] of [
          [29, 'Box', file + ':3:12'],
          [33, '(api/Hook i32/T)', file + ':2:15'],
          [40, '(-> i32/T)', dep + ':1:27'],
        ]) {
          assert.deepEqual(await request('type 4 ' + column), {ok: true, type})
          assert.deepEqual(await request('definition 4 ' + column), {ok: true, definition})
        }
        assert.deepEqual(await request('effects read'), {
          ok: true, effects: '(effects\n  (callback "box" "inner" "run" (path "read" "api/invoke")))'
        })
      }
    }
    // Editing only the selected index changes the abstract row and each caller independently.
    writeFileSync(file, `(import dep)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn left [] i32/T (dep/pick (immutable-array/literal (-> i32/T) read tick)))
(fn right [] i32/T (dep/pick (immutable-array/literal (-> i32/T) tick read)))`)
    for (const i of [0, 1, 0]) {
      for (const grant of ['', ` :effects [(call (immutable-array/get xs ${i}))]`]) {
        writeFileSync(dep, `(import std/immutable-array)
(export/fn pick [(xs (immutable-array/T (-> i32/T)))] i32/T${grant}
  (match (immutable-array/maybe-get xs ${i}) ((Some f) (f)) ((None) 0)))`)
        assert.deepEqual(await request('check'), {ok: true})
        const expected = `(-> (immutable-array/T (-> i32/T)) i32/T :effects [(row (immutable-array/get 0 ${i}))])`
        assert.deepEqual(await request('type 4 20'), {ok: true, type: expected})
        for (const [name, target] of [['left', i ? 'tick' : 'read'], ['right', i ? 'read' : 'tick']]) {
          assert.deepEqual(await request('effects ' + name), {
            ok: true, effects: `(effects\n  (import/fn "env" "${target}" (path "${name}" "dep/pick" "${target}")))`,
          })
        }
      }
    }
    writeFileSync(file, `(import dep)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn root [] i32/T (apply (dep/save (immutable-array/literal (-> i32/T) local read))))`)
    for (const i of [0, 1]) {
      const save = grant => `(export/fn save [(xs (immutable-array/T (-> i32/T)))] (-> i32/T${grant}) :effects []
  (lambda [] (apply (immutable-array/get xs ${i}))))`
      const permit = j => ` :effects [(call (immutable-array/get xs ${j}))]`
      writeFileSync(dep, save(permit(1 - i)))
      assert.match((await request('check')).diagnostic, /returned callback exceeds its permitted effects/)
      for (const grant of [permit(i), '']) {
        writeFileSync(dep, save(grant))
        assert.deepEqual(await request('check'), {ok: true})
        const type = `(-> (immutable-array/T (-> i32/T)) (-> i32/T :effects [(row (immutable-array/get 0 ${i}))]) :effects [])`
        assert.deepEqual(await request('type 4 27'), {ok: true, type})
        const effects = i ? '(effects\n  (import/fn "env" "read" (path "root" "read")))' : '(effects)'
        assert.deepEqual(await request('effects root'), {ok: true, effects})
      }
    }
    // Keep the array fixed and alternate the forwarded argument in an imported helper.
    writeFileSync(file, `(import dep)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn root [] i32/T :effects []
  (dep/relay (immutable-array/literal (-> i32/T) read local) 0 1))`)
    for (const key of ['second', 'first', '(+ second 0)', 'second']) {
      writeFileSync(dep, `(export/type Table (immutable-array/T (-> i32/T)))
(export/fn run [(xs Table) (i i32/T)] i32/T (apply (immutable-array/get xs i)))
(export/fn relay [(xs Table) (first i32/T) (second i32/T)] i32/T (run :i ${key} :xs xs))`)
      const reply = await request('check')
      if (key === 'second') assert.deepEqual(reply, {ok: true})
      else assert.match(reply.diagnostic, /root -> dep\/relay -> dep\/run -> read -> env\.read/)
    }
    // Change only the second call to a closure over the same array.
    for (const key of ['1', '0', '1']) {
      writeFileSync(file, `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn root [] i32/T :effects []
  (let/* [
    (items (immutable-array/literal (-> i32/T) read local))
    (pick (lambda [(key i32/T)] (apply (immutable-array/get items key))))]
    (do (pick 1) (pick ${key}))))`)
      const reply = await request('check')
      if (key === '1') assert.deepEqual(reply, {ok: true})
      else assert.match(reply.diagnostic, /root -> read -> env\.read/)
    }
    // Keep the call unchanged while the local copy switches to a shadowing literal.
    for (const init of ['k', '0', '(+ k 0)', 'k']) {
      writeFileSync(file, `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn root [] i32/T :effects []
  (let/* [
    (items (immutable-array/literal (-> i32/T) read local))
    (pick (lambda [(k i32/T)]
      (let k ${init} (apply (immutable-array/get items k)))))]
    (pick 1)))`)
      const reply = await request('check')
      if (init === 'k') assert.deepEqual(reply, {ok: true})
      else assert.match(reply.diagnostic, /root -> read -> env\.read/)
    }
    // Each alias shares both predecessors, so expanding a tree here would take exponential work.
    const choices = Array.from({length: 24}, (_, i) => `    (p${i + 1} (if flag p${i} p${i}))`).join('\n')
    for (const key of ['1', '0', '1']) {
      writeFileSync(file, `(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn root [(flag bool/T)] i32/T :effects []
  (let/* [
    (items (immutable-array/literal (-> i32/T) read local))
    (p0 (lambda [(key i32/T)] (apply (immutable-array/get items key))))
${choices}]
    (p24 ${key})))`)
      const reply = await request('check')
      if (key === '1') assert.deepEqual(reply, {ok: true})
      else assert.match(reply.diagnostic, /root -> read -> env\.read/)
    }
    // Reordering the supplier's callbacks changes the caller without changing either signature.
    writeFileSync(file, `(import dep)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn root [] i32/T (apply (immutable-array/get (dep/table read local) 0)))`)
    for (const [body, callsRead] of [
      ['(immutable-array/literal (-> i32/T) f g)', true],
      ['(immutable-array/literal (-> i32/T) g f)', false],
      ['(immutable-array/literal (-> i32/T) f g)', true],
      ['(immutable-array/repeat f 0)', false],
      ['(immutable-array/repeat f 1)', true],
      ['(immutable-array/repeat g 1)', false]
    ]) {
      writeFileSync(dep, `(export/fn table [(f (-> i32/T)) (g (-> i32/T))] (immutable-array/T (-> i32/T))
  ${body})`)
      const effects = callsRead ? '(effects\n  (import/fn "env" "read" (path "root" "read")))' : '(effects)'
      assert.deepEqual(await request('effects root'), {ok: true, effects})
    }
    // An index edit in a returned closure changes its invocation independently of construction.
    writeFileSync(file, `(import dep)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn root [] i32/T (apply (dep/make read local)))`)
    for (const index of [0, 1, 0]) {
      writeFileSync(dep, `(export/fn make [(f (-> i32/T)) (g (-> i32/T))] (-> i32/T)
  (lambda []
    (let items (immutable-array/literal (-> i32/T) f g)
      (apply (immutable-array/get items ${index})))))`)
      const effects = index === 0 ? '(effects\n  (import/fn "env" "read" (path "root" "read")))' : '(effects)'
      assert.deepEqual(await request('effects root'), {ok: true, effects})
    }
    // A library alias must resolve both intrinsic constructors and source-defined folds.
    for (const fallible of [false, true]) {
      const fold = fallible ? 'try-fold' : 'fold'
      const type = fallible ? '(result/T i32/T i32/T)' : 'i32/T'
      const step = fallible ? '(variant result/T Ok (+ n (tick)))' : '(+ n (tick))'
      const source = `(import std/immutable-array :as fixed)
(import std/result)
(import/fn tick "env" "tick" [] i32/T)
(fn step [(_ i32/T) (n i32/T)] ${type} ${step})
(fn root [] ${type} (fixed/${fold} (fixed/literal i32/T 42) 0 step))`
      writeFileSync(file, source)
      assert.deepEqual(await request('effects root'), {
        ok: true, effects: `(effects\n  (import/fn "env" "tick" (path "root" "fixed/${fold}" "fixed/${fold}-from" "step" "tick")))`
      })
      writeFileSync(file, source.replace('(fixed/', ':effects [] (fixed/'))
      assert.match((await request()).diagnostic, /cannot verify :effects \[\]: root -> fixed\/.* -> step -> tick -> env.tick$/)
      writeFileSync(file, source.replace('(tick)', '1'))
      assert.deepEqual(await request('effects root'), {ok: true, effects: '(effects)'})
    }
    // The imported helper and array stay unchanged as the selected position moves.
    for (const index of ['0', '1', '2', 'i', '-1', '0']) {
      writeFileSync(file, `(import std/immutable-array :as fixed)
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 42)
(fn root [(i i32/T)] i32/T
  (match (fixed/maybe-get (fixed/literal (-> i32/T) local read) ${index})
    ((Some f) (f))
    ((None) -1)))`)
      const effects = index === '1' || index === 'i'
        ? '(effects\n  (import/fn "env" "read" (path "root" "read")))' : '(effects)'
      assert.deepEqual(await request('effects root'), {ok: true, effects})
    }
    const batch = spawnSync(dx, ['effects', ...selected, 'std/iter.dx', 'next', 'fold'], {encoding: 'utf8'})
    assert.equal(batch.status, 0, batch.stderr)
    assert.equal(batch.stdout, `(reports
  (report "next" (effects
    (callback "items" "pull" (path "next"))))
  (report "fold" (effects
    (callback "items" "pull" (path "fold" "next"))
    (callback "step" (path "fold")))))
`)
    const byForm = spawnSync(dx, ['effects', ...selected, 'std/iter.dx', '--select',
      '(any (form export/fn fold) (form export/fn next) (form export/fn fold))'], {encoding: 'utf8'})
    assert.equal(byForm.status, 0, byForm.stderr)
    assert.equal(byForm.stdout, batch.stdout)
    for (const [args, status] of [[[], 2], [['(form fn)', 'extra'], 2], [['(form fn'], 1], [['(atom fold)'], 1]]) {
      const rejected = spawnSync(dx, ['effects', ...selected, 'std/iter.dx', '--select', ...args], {encoding: 'utf8'})
      assert.equal(rejected.status, status, rejected.stderr)
      assert.equal(rejected.stdout, '')
    }
    // Reusing a query across edits must refresh both its matches and their host paths.
    const query = 'effects --select (enclosing (form fn) (atom read))'
    for (const name of ['first', 'last', null, 'first']) {
      writeFileSync(file, `(import/fn read "env" "read" [] i32/T)
(fn first [] i32/T ${name === 'first' ? '(read)' : '0'})
(fn last [] i32/T ${name === 'last' ? '(read)' : '0'})`)
      const expected = {ok: true, effects: name
        ? `(reports\n  (report "${name}" (effects\n    (import/fn "env" "read" (path "${name}" "read")))))`
        : '(reports)'}
      assert.deepEqual(await request(query), expected)
      assert.deepEqual(freshReplies([query]), [expected])
      assert.equal((await request('effects --select (form fn')).ok, false)
      assert.deepEqual(await request(query), expected)
    }
    const missing = spawnSync(dx, ['effects', ...selected, 'std/iter.dx', 'next', 'missing', 'fold'], {encoding: 'utf8'})
    assert.equal(missing.status, 1)
    assert.equal(missing.stdout, '')
    assert.match(missing.stderr, /unknown function missing/)
    const fold = spawnSync(dx, ['effects', ...selected, 'std/iter.dx', 'fold'], {encoding: 'utf8'})
    assert.equal(fold.status, 0, fold.stderr)
    assert.equal(fold.stdout, '(effects\n  (callback "items" "pull" (path "fold" "next"))' +
      '\n  (callback "step" (path "fold")))\n')
    writeFileSync(file, `(import std/iter)
(fn sum [(items (iter/T i32/T))] i32/T
  (iter/fold items 0 (lambda [a b] (+ a b))))`)
    assert.deepEqual(await request('effects iter/fold'), {
      ok: true,
      effects: '(effects\n  (callback "step" (path "iter/fold"))' +
        '\n  (unresolved "indirect call" (path "iter/fold" "iter/next")))'
    })
    writeFileSync(file, `(import std/iter)
(fn sum [(items (iter/T i32/T))] i32/T :effects [(call (get items pull))]
  (iter/fold items 0 (lambda [a b] (+ a b))))`)
    assert.match((await request()).diagnostic, /opaque record '\(iter\/T i32\/T\)'$/)
  }
  // Reuse a checked caller while the dependency switches between identically typed imports.
  {
    writeFileSync(file, `(import dep :as api)
(fn run [] i32/T :effects [api/read] (api/helper))`)
    for (const name of ['read', 'tick', 'read']) {
      writeFileSync(dep, `(export/import/fn read "env" "read" [] i32/T)
(export/import/fn tick "env" "tick" [] i32/T)
(export/fn helper [] i32/T (${name}))`)
      await compare(name === 'read')
      if (name === 'read') {
        assert.deepEqual(await request('type 2 31'), {ok: true, type: '(-> i32/T)'})
      } else {
        assert.match((await request()).diagnostic, /run -> api\/helper -> api\/tick -> env\.tick$/)
      }
    }
    // Editing only the bound must select the right slot even when the signatures match.
    for (const name of ['f', 'g', 'f']) {
      const params = '(fn invoke [(f (-> i32/T)) (g (-> i32/T))] i32/T'
      const bound = `  :effects [(call ${name})]`
      writeFileSync(file, [params, bound, '  (f))'].join('\n'))
      await compare(name === 'f')
      if (name === 'f') {
        const at = '2 ' + (bound.lastIndexOf('f') + 1)
        assert.deepEqual(await request('definition ' + at),
          {ok: true, definition: file + ':1:' + (params.indexOf('(f (') + 2)})
        assert.deepEqual(await request('type ' + at), {ok: true, type: '(-> i32/T)'})
      } else {
        assert.match((await request()).diagnostic, /:effects \[\(call g\)\]: invoke -> indirect call$/)
      }
    }
  }
  // Only the closest ascription supplies the literal's element.
  for (const [inner, element, inferred] of [
    ['_', '_', null], ['_', 'bool/T', 'bool/T'], ['_', '_', null], ['i32/T', '_', 'i32/T'],
  ]) {
    writeFileSync(file, `(fn run [] i32/T
  (let (xs (array/T _))
    (as (array/T ${inner})
      (array/literal ${element}))
    (array/length xs)))`)
    await compare(inferred !== null)
    if (inferred) {
      assert.deepEqual(await request('type 2 21'), {ok: true, type: inferred})
      assert.deepEqual(await request(inner === '_' ? 'type 3 18' : 'type 4 22'), {ok: true, type: inferred})
      assert.deepEqual(await request('type 5 19'), {ok: true, type: `(array/T ${inferred})`})
    } else {
      assert.equal((await request()).diagnostic, `${file}:3:18: cannot infer '_' in type ascription`)
    }
  }
  const local = "cannot infer '_' in the type of local 'xs'"
  const literal = "cannot infer array element type, replace '_' with an element type"
  writeFileSync(dep, [
    '(export/type (Tail A B) (array/T B))',
    '(export/struct (Entry A B) [(a A) (b B)])',
    '(export/type (Fixed A) (Entry A bool/T))',
    '(export/type (Row A) (array/T (array/T A)))',
    '(export/type Flag bool/T)',
    '(export/type (Reverse A B) (Entry B A))',
  ].join('\n'))
  for (const [body, message] of [
    ['(let (xs (|d/Fixed _)) (new d/Entry 1 2) 0)', "type argument 'd/Fixed' expects bool/T, got i32/T"],
    ['(let xs (as (|d/Row _) (array/literal _ 42)) 0)', "type argument 'd/Row' expects array/T, got i32/T"],
    ['(let (xs (d/Reverse |d/Flag _)) (as (d/Entry i32/T i32/T) (new d/Entry 1 2)) 0)',
      "type argument 'd/Flag' expects bool/T, got i32/T"],
    ['(let (xs (array/T |_)) (return 42) 0)', local],
    ['(let (xs (d/Tail _ |_)) (array/literal _) 0)', local],
    ['(let (xs (d/Tail |_ _)) (array/literal _ 42) 0)', local],
    ['(let (xs (array/T _)) (do (array/literal |_) (array/literal _ 42)) 0)', literal],
    ['(let (xs (array/T (|array/T _))) (array/literal _ 42) 0)', 'expected array/T in type argument, got i32/T'],
    ['(let xs (as (array/T |_) (trap)) 0)', "cannot infer '_' in type ascription"],
  ]) {
    writeFileSync(file, '(import dep :as d)\n(fn run [] i32/T\n  ' + body.replace('|', '') + ')')
    await compare(false)
    assert.equal((await request()).diagnostic, `${file}:3:${body.indexOf('|') + 3}: ${message}`)
  }
  // A resolved type can change without moving the caller's partial annotation.
  const slots = [
    '(export/type Flag bool/T)',
    '(export/struct (Entry A B) [(a A) (b B)])',
    '(export/type (Reverse B A) (Entry A B))',
    '(export/fn (keep T) [(x T)] T x)',
  ].join('\n')
  const nested = [
    '(import dep :as d)',
    '(fn run [] i32/T',
    '  (let x ((d/keep (d/Reverse',
    '    d/Flag _)) (new d/Entry 1 "oops")) 0))',
  ].join('\n')
  writeFileSync(dep, slots)
  writeFileSync(file, nested)
  await compare(false)
  assert.equal((await request()).diagnostic, `${file}:4:5: type argument 'd/Flag' expects bool/T, got text/T`)
  writeFileSync(dep, slots.replace('bool/T', 'text/T'))
  await compare(true)
  writeFileSync(file, nested.replace('    d/Flag', '      d/Flag'))
  writeFileSync(dep, slots)
  await compare(false)
  assert.equal((await request()).diagnostic, `${file}:4:7: type argument 'd/Flag' expects bool/T, got text/T`)
  const binding = '(import dep :as d)\n(fn run [] i32/T\n  (let (x (d/Reverse\n    d/Flag _)) (new d/Entry 1 "oops") 0))'
  writeFileSync(file, binding)
  await compare(false)
  assert.equal((await request()).diagnostic, `${file}:4:5: type argument 'd/Flag' expects bool/T, got text/T`)
  writeFileSync(dep, slots.replace('bool/T', 'text/T'))
  await compare(true)
  writeFileSync(file, '(fn run [] i32/T (let (xs (array/T\n    _)) (array/literal _) 0))')
  await compare(false)
  assert.equal((await request()).diagnostic, `${file}:2:5: cannot infer '_' in the type of local 'xs'`)
  const ascribed = '(import dep :as d)\n(fn run [] i32/T\n  (let x (as (d/Reverse\n    d/Flag _) (new d/Entry 1 "oops")) 0))'
  writeFileSync(file, ascribed)
  await compare(true)
  writeFileSync(dep, slots)
  await compare(false)
  assert.equal((await request()).diagnostic, `${file}:4:5: type argument 'd/Flag' expects bool/T, got text/T`)
  writeFileSync(file, '(fn run [] i32/T (array/length (as (array/T\n    _) (array/literal _))))')
  await compare(false)
  assert.equal((await request()).diagnostic, `${file}:2:5: cannot infer '_' in type ascription`)
}

async function checkDiagnosticNames() {
  {
    // A local alias named text must not acquire the standard formatter's special handling.
    writeFileSync(dep, '(export/fn format [] i32/T 42)')
    writeFileSync(file, '(import dep :as text) (fn f [] i32/T (text/format))')
    await compareLauncher(true)
    writeFileSync(file, '(import std/text :as t) (fn (render (A t/Display)) [(x A)] text/T (t/format "got " x)) (fn answer [] text/T (render 42))')
    await compareLauncher(true)
    // The alias reverses the parameters and each field supplies evidence missing from the other.
    writeFileSync(file, [
      '(import std/pair :as p) (import dep)',
      '(fn run [] i32/T',
      '  (let r (new (dep/Reversed _ _)',
      '    {right (p/make (do () (array/literal _)) (array/literal _ true))',
      '      left (p/make (dep/values) (array/literal _))})',
      '    (array/length (get (get r right) first))))',
    ].join('\n'))
    for (const type of ['i32/T', 'text/T']) {
      writeFileSync(dep, [
        '(import std/pair :as p)',
        '(export/struct (Rows A B) [(left (p/T A B)) (right (p/T A B))])',
        '(export/type (Reversed B A) (Rows A B))',
        `(export/fn values [] (array/T ${type}) (array/literal _))`,
      ].join('\n'))
      await compare(true)
      assert.deepEqual(await request('type 3 29'), {ok: true, type: '(array/T bool/T)'})
      assert.deepEqual(await request('type 3 31'), {ok: true, type: `(array/T ${type})`})
      assert.deepEqual(await request('type 4 42'), {ok: true, type})
      assert.deepEqual(await request('type 5 48'), {ok: true, type: 'bool/T'})
    }
    // Changing one parser can make a previously required handler argument optional.
    for (const [first, second, type] of [
      ['(command/required-option "input")', '(command/option-or "format" "csv")', null],
      ['(command/option "input")', '(command/option-or "format" "csv")', '(option/T text/T) text/T'],
      ['(command/required-option "input")', '(command/option "format")', 'text/T (option/T text/T)'],
      ['(command/required-option "input")', '(command/option-or "format" "csv")', null],
    ]) {
      const line = `  (command/combine ${first} ${second} size))`
      writeFileSync(file, ['(import std/command)', '(fn size [(path text/T) (format text/T)] i32/T 0)',
        '(fn parser [] (command/Parser i32/T)', line].join('\n'))
      const result = await request()
      if (type) {
        assert.equal(result.diagnostic, `${file}:4:${line.indexOf('size') + 1}: argument 3 of 'command/combine' ` +
          `expects (-> ${type} i32/T), got (-> text/T text/T i32/T)`)
      } else assert.deepEqual(result, {ok: true})
    }
    // Reuse one session as the standard imports and their inferred types change.
    for (const [source, diagnostic] of [
      ['(import std/cli) (fn f [] text/T (text/format 1))',
        ":1:35: unbound name 'text/format'"],
      ['(import std/text :as t)\n(struct Token []) (fn bad [] text/T\n  (t/format "ok" 1 ; value\r\n    (new Token)))',
        ":4:5: 't/format' requires Token to implement t/Display"],
      ['(import std/text :as t)\n(fn (bad A) [(v A)] text/T\n  (t/format "ok" 1 ; value\r\n    v))',
        ":4:5: 't/format' requires A to implement t/Display"],
      ["(import std/text :as t) (fn inspect [(b t/Builder)] unit/T (do (get b fragments) ()))",
        ":1:71: opaque record 't/Builder'"],
      ["(import std/json :as j) (fn f [] text/T (j/quote 42))",
        ":1:50: argument 1 of 'j/quote' expects text/T, got i32/T"],
      ["(import std/json) (fn name [(m json/Member)] text/T (get m value))",
        ":1:53: function result expects text/T, got json/T"],
      ['(import std/wasm :as w) (fn read [] unit/T (do (w/source-map-url "main.wasm") ()))',
        ":1:66: argument 1 of 'w/source-map-url' expects byte-array/T, got text/T"],
      ["(import std/array) (struct Key []) (struct Item [(key Key)]) " +
        "(fn search [(items (array/T Item)) (key Key)] i32/T (array/upper-bound-by items key (lambda [item] (get item key))))",
        ":1:115: 'array/upper-bound-by' requires Key to implement order/Ord"],
      ["(import std/set :as s)\r\n(struct Key [])\r\n(fn f [(xs (s/T Key))] (array/T Key)\r\n  (do \"🙂 s/values\" (s/values xs)))",
        ":4:21: 's/values' requires Key to implement order/Ord"],
      ["(import std/set :as s)\r\n(struct Key [])\r\n(fn f [(xs (s/T Key))] (array/T Key)\r\n  ((s/values Key) xs))",
        ":4:5: 's/values' requires Key to implement order/Ord"],
      ["(import std/set :as s)\r\n(struct Key [])\r\n(fn f [(xs (s/T Key))] (array/T Key)\r\n  (s/values (do \"🙂 s/values\" missing)))",
        ":4:30: unbound name 'missing'"],
      ["(import std/set :as s) (struct Key [])\n(fn f [] (-> (s/T Key) (array/T Key)) s/values)",
        ":2:39: 's/values' requires Key to implement order/Ord"],
      ["(import std/list :as items)\n(fn f [] i32/T (let x (if true (items/empty) (items/empty)) 0))",
        ":2:33: cannot infer type argument 'Item' for 'items/empty'"],
      ["(import std/list :as items)\n(fn f [] i32/T (let unused (items/empty) 0))",
        ":2:29: cannot infer type argument 'Item' for 'items/empty'"],
      ["(import std/hash :as h) (import std/pair :as p) (struct Key [])\n(fn f [] i32/T (h/of (p/make 1 (new Key))))",
        ":2:17: 'h/of' requires Key to implement h/Hash\n  required by h/Hash for (p/T i32/T Key) (field second)"],
      ["(import std/equal :as e)\n(struct Key [])\n(fn bad [(k Key)] bool/T\n  (method e/Typo equal k k))",
        ":4:11: unknown trait 'e/Typo'"],
      ["(import std/equal :as e)\n(struct Key [])\n(fn bad [(k Key)] bool/T\n  (method e/Eq typo k k))",
        ":4:16: unknown method 'typo' in trait 'e/Eq'"],
      ["(import std/equal :as e)\n(struct Key [])\n(fn bad [(k Key)] bool/T\n  (method e/Eq equal k k))",
        ":4:16: method equal requires Key to implement e/Eq"],
      ["(import std/equal :as e)\n(struct Key [])\n(fn bad [(k Key)] bool/T\n  (method e/Eq equal))",
        ":4:16: method equal expects 2 arguments, got 0"],
      ["(import std/equal :as e)\n(struct Key [])\n(fn bad [(k Key)] bool/T\n  (method e/Eq equal 1 true))",
        ":4:24: argument 2 of 'equal' expects i32/T, got bool/T"],
      ["(import std/equal :as e)\n(struct Key [])\n(fn bad [(k Key)] bool/T\n  (method e/Eq equal 1 unknown))",
        ":4:24: unbound name 'unknown'"],
      ["(import std/iter :as it) (fn chars [] (it/T i32/T) (it/of-text 42))",
        ":1:64: argument 1 of 'it/of-text' expects text/T, got i32/T"],
      ["(import std/iter :as it) (fn rest [(xs (it/T text/T))] (it/T text/T) (it/skip xs false))",
        ":1:82: argument 2 of 'it/skip' expects i32/T, got bool/T"],
      ["(import std/iter :as it) (fn join [(xs (it/T text/T)) (ys (it/T i32/T))] (it/T text/T) (it/chain xs ys))",
        ":1:101: argument 2 of 'it/chain' expects (it/T text/T), got (it/T i32/T)"],
      ["(import std/iter :as it) (fn expand [(xs (it/T i32/T))] (it/T bool/T) (it/flat-map xs (lambda [_] true)))",
        ":1:99: lambda result expects (it/T bool/T), got bool/T"],
      ["(import std/cli) (fn bad [(w cli/Writer)] unit/T (do (cli/read-file w) ()))",
        ":1:69: argument 1 of 'cli/read-file' expects cli/File, got cli/Writer"],
      ["(import std/iter :as it) (fn span [] (it/T i32/T) (it/range (i64/from-i32 0) 3))",
        ":1:61: argument 1 of 'it/range' expects i32/T, got i64/T"],
      ["(import std/iter :as it) (fn span [] (it/T i32/T) (it/range 0 (i64/from-i32 3)))",
        ":1:63: argument 2 of 'it/range' expects i32/T, got i64/T"],
      ["(import std/iter :as it) (struct Item [(value i64/T)]) (fn value [(x Item)] i64/T (get x value)) (fn check [(xs (it/T Item))] bool/T (it/any xs value))",
        ":1:145: argument 2 of 'it/any' expects (-> Item bool/T), got (-> Item i64/T)"],
      ["(import std/iter :as it) (struct Item [(value i64/T)]) (fn value [(x Item)] i64/T (get x value)) (fn check [(xs (it/T Item))] bool/T (it/all xs value))",
        ":1:145: argument 2 of 'it/all' expects (-> Item bool/T), got (-> Item i64/T)"],
      ["(import std/result) (result/value-or (variant (result/T i32/T text/T) Err false) 0)",
        ":1:75: argument 1 of 'Err' expects text/T, got bool/T"],
      ["(import std/order) (struct Key [(n i32/T)]) (fn cmp [(a Key) (b Key)] order/T (order/compare a b))",
        ":1:80: 'order/compare' requires Key to implement order/Ord"],
      ["(import std/map :as m) (struct Key []) (import std/hash) (fn code [(k Key)] i32/T 0) (impl hash/Hash Key (hash code))",
        ":1:92: 'hash/Hash' requires Key to implement equal/Eq"],
      ["(import std/map :as m) (struct Key []) (fn make [] (m/T Key i32/T) (m/create))",
        ":1:69: 'm/create' requires Key to implement hash/Hash"],
      ["(import std/map :as m) (struct Key []) (fn keys [(t (m/T Key i32/T))] (array/T Key) (m/keys t))",
        ":1:86: 'm/keys' requires Key to implement order/Ord"],
      ["(import std/queue) (import std/iter) (fn bad [] (queue/T bool/T) (queue/of-iter (iter/range 0 3)))",
        ":1:66: function result expects (queue/T bool/T), got (queue/T i32/T)"],
      ["(import std/queue) (fn fake [] (queue/T i32/T) (variant queue/T Empty))",
        ":1:57: opaque enum '(queue/T i32/T)'"],
      ["(import std/queue) (import std/equal) (struct Key []) (fn test [(q (queue/T Key))] bool/T (equal/same q q))",
        ":1:92: 'equal/same' requires Key to implement equal/Eq\n  required by equal/Eq for (queue/T Key)"],
      ["(import std/queue) (import std/order) (struct Key []) (fn test [(q (queue/T Key))] order/T (order/compare q q))",
        ":1:93: 'order/compare' requires Key to implement order/Ord\n  required by order/Ord for (queue/T Key)"],
      ["(import std/pair) (struct Lookalike [(first i32/T) (second i32/T)]) (fn test [] i32/T (let [[x _] [_ x]] unknown x))",
        ":1:102: duplicate binding 'x'"],
      ["(import std/pair) (struct Lookalike [(first i32/T) (second i32/T)]) (fn test [] i32/T (let [a [b]] unknown a))",
        ":1:95: pair pattern expects two entries, got 1. Use [left right]"],
      ["(import std/pair) (struct Lookalike [(first i32/T) (second i32/T)]) (fn test [] i32/T (let [[a b] _] (pair/make true 1) a))",
        ":1:93: pattern expects pair/T, got bool/T"],
      ["(import std/pair) (struct Lookalike [(first i32/T) (second i32/T)]) (fn test [] i32/T (let [_ [a b]] (pair/make 0 (new Lookalike 1 2)) a))",
        ":1:95: pattern expects pair/T, got Lookalike"],
      ["(import std/vector :as v) (import std/equal) (struct Token []) (fn bad [(xs (v/T Token))] bool/T (equal/same xs xs))",
        ":1:99: 'equal/same' requires Token to implement equal/Eq\n  required by equal/Eq for (v/T Token)"],
      ["(import std/vector :as v) (import std/order) (struct Token []) (fn bad [(xs (v/T Token))] order/T (order/compare xs xs))",
        ":1:100: 'order/compare' requires Token to implement order/Ord\n  required by order/Ord for (v/T Token)"],
      ["(import std/vector :as v) (fn bad [(xs (v/T i32/T))] unit/T (v/push xs true))",
        ":1:72: argument 2 of 'v/push' expects i32/T, got bool/T"],
      ["(import std/vector :as v) (fn bad [(xs (v/T i32/T))] i32/T (get xs size))",
        ":1:68: opaque record '(v/T i32/T)'"],
      ["(import std/iter :as cursor) (import std/array :as arrays) " +
        "(fn (collect A) [(source (cursor/T A))] (array/T A) (arrays/of-iter source)) " +
        "(fn bad [(xs (cursor/T bool/T))] (array/T i32/T) (collect xs))",
        ":1:186: function result expects (array/T i32/T), got (array/T bool/T)"],
      ["(import std/array) (struct Item [(key i32/T)]) (fn search [(items (array/T Item)) (key Item)] i32/T (array/lower-bound items key))",
        ":1:102: 'array/lower-bound' requires Item to implement order/Ord"],
      ["(import std/pair) (import std/equal) (struct X []) (fn f [] bool/T (equal/same (pair/make 1 (new X)) (pair/make 1 (new X))))",
        ":1:69: 'equal/same' requires X to implement equal/Eq\n  required by equal/Eq for (pair/T i32/T X) (field second)"],
      ["(import std/equal) (import std/option) (import std/result) (struct Key []) (fn compare [(x (option/T Key))] bool/T (equal/same x x))",
        ":1:117: 'equal/same' requires Key to implement equal/Eq\n  required by equal/Eq for (option/T Key) (field Some[1])"],
      ["(import std/equal) (import std/option) (import std/result) (struct Key []) (fn compare [(x (result/T Key i32/T))] bool/T (equal/same x x))",
        ":1:123: 'equal/same' requires Key to implement equal/Eq\n  required by equal/Eq for (result/T Key i32/T) (field Ok[1])"],
      ["(import std/equal) (import std/option) (import std/result) (struct Key []) (fn compare [(x (result/T i32/T Key))] bool/T (equal/same x x))",
        ":1:123: 'equal/same' requires Key to implement equal/Eq\n  required by equal/Eq for (result/T i32/T Key) (field Err[1])"],
      ["(import std/equal) (struct Box [(value i32/T)]) (fn same [(left Box) (right Box)] bool/T (equal/same left right))",
        ":1:91: 'equal/same' requires Box to implement equal/Eq"],
      ["(import std/equal) (struct OnlyEq [] :derive [equal/Eq]) (import std/array) (fn f [(xs (array/T i32/T))] (array/T i32/T) (array/sorted-by xs (lambda [x] (new OnlyEq))))",
        ":1:123: 'array/sorted-by' requires OnlyEq to implement order/Ord"],
      ["(import std/equal) (struct OnlyEq [] :derive [equal/Eq]) (import std/array) (fn f [] (array/T OnlyEq) (array/sorted (array/literal OnlyEq (new OnlyEq))))",
        ":1:104: 'array/sorted' requires OnlyEq to implement order/Ord"],
      ["(import std/iter) (fn bad [(items (iter/T i32/T))] (iter/T i32/T) (iter/take items true))",
        ":1:84: argument 2 of 'iter/take' expects i32/T, got bool/T"],
      ["(import std/iter) (fn bad [(xs (iter/T i32/T))] bool/T (iter/fold xs true (lambda [acc item] item)))",
        ":1:94: lambda result expects bool/T, got i32/T"],
      ["(import std/iter) (import std/option) (fn bad [(xs (iter/T i32/T))] (-> (option/T i32/T)) (get xs pull))",
        ":1:99: opaque record '(iter/T i32/T)'"],
      ["(import std/pair) (import std/hash) (struct Key []) (fn bad [] i32/T (hash/of (pair/make 1 (new Key))))",
        ":1:71: 'hash/of' requires Key to implement hash/Hash\n  required by hash/Hash for (pair/T i32/T Key) (field second)"],
      ["(import std/set) (struct Key []) (fn bad [(xs (set/T Key))] (array/T Key) (set/values xs))",
        ":1:76: 'set/values' requires Key to implement order/Ord"],
      ["(import std/set) (fn bad [(xs (set/T text/T))] (set/T text/T) (set/union xs true))",
        ":1:77: argument 2 of 'set/union' expects (set/T text/T), got bool/T"],
      ["(import std/set) (fn bad [(s (set/T text/T))] bool/T (get s members))",
        ":1:61: opaque record '(set/T text/T)'"],
      ["(import std/set) (fn bad [(s (set/T text/T))] bool/T (set/insert s 42))",
        ":1:68: argument 2 of 'set/insert' expects text/T, got i32/T"],
      ["(import std/list) (import std/equal) (struct Missing []) (fn bad [(xs (list/T Missing))] bool/T (equal/same xs xs))",
        ":1:98: 'equal/same' requires Missing to implement equal/Eq\n  required by equal/Eq for (list/T Missing)"],
      ["(import std/equal) (struct OnlyEq [] :derive [equal/Eq]) (import std/list) (import std/order) (fn bad [(xs (list/T OnlyEq))] order/T (order/compare xs xs))",
        ":1:135: 'order/compare' requires OnlyEq to implement order/Ord\n  required by order/Ord for (list/T OnlyEq)"],
      ["(import std/equal) (struct Missing []) (fn f [] (-> Missing Missing bool/T) equal/same)",
        ":1:77: 'equal/same' requires Missing to implement equal/Eq"],
      ["(import std/list) (fn bad [] (list/T bool/T) (list/filter-map ((list/empty i32/T)) (lambda [x] x)))",
        ":1:96: lambda result expects (option/T bool/T), got i32/T"],
      ["(import std/list) (fn bad [] (list/T i32/T) (list/zip-with ((list/empty i32/T)) ((list/empty bool/T)) (lambda [(a bool/T) (b bool/T)] i32/T 1)))",
        ":1:115: expected i32/T for lambda parameter 1, got bool/T"],
      ["(import std/list) (list/partition ((list/empty i32/T)) (lambda [n] (+ n 1)))",
        ":1:68: lambda result expects bool/T, got i32/T"],
      ["(import std/result) (fn f [] (result/T i32/T bool/T) (result/and-then (variant (result/T i32/T bool/T) Err false) (lambda [(n i32/T)] (result/T i32/T i32/T) (variant (result/T i32/T i32/T) Ok n))))",
        ":1:135: lambda result expects (result/T i32/T bool/T), got (result/T i32/T i32/T)"],
      ["(import std/result) (fn f [] (result/T i32/T bool/T) (result/map-error (variant (result/T i32/T bool/T) Ok 1) (lambda [(n text/T)] bool/T true)))",
        ":1:123: expected bool/T for lambda parameter 1, got text/T"],
      ["(import std/result) (fn gather [(xs (array/T (result/T text/T bool/T)))] (result/T (array/T text/T) i32/T) (result/collect xs))",
        ":1:108: function result expects (result/T (array/T text/T) i32/T), got (result/T (array/T text/T) bool/T)"],
    ]) {
      writeFileSync(file, source)
      assert.deepEqual(await request(), {ok: false, diagnostic: file + diagnostic})
    }
  }
  writeFileSync(dep, [
    '(import std/option :as inner)',
    '(export/struct (Entry A) [(value (inner/T A))])',
    '(export/fn value [(n (inner/T i32/T))] i32/T 0)',
    '(export/fn read [] (inner/T i32/T) (variant inner/T None))',
  ].join('\n'))
  const local = join(dir, 'other-option.dx')
  writeFileSync(local, '(struct T [])', {flag: 'wx'})
  try {
    for (const [imports, label] of [
      ['', 'option/T'],
      ['(import std/option)', 'option/T'],
      ['(import std/option :as maybe)', 'maybe/T'],
      ['(import std/option :as std)', 'std/T'],
      ['(import other-option :as option)', 'std/option/T'],
      ['(import other-option :as option) (import std/option :as maybe)', 'maybe/T'],
    ]) {
      for (const [line, anchor, message] of [
        ['(fn (wrap A) [(value A)] (d/Entry A) (new {:value}))', ':value',
          `field 'value' of record '(d/Entry A)' expects (${label} A), got A`],
        ['(fn run [] i32/T (d/value :n 7))', '7',
          `argument :n of 'd/value' expects (${label} i32/T), got i32/T`],
        ['(fn run [] i32/T (d/read))', '(d/read)',
          `function result expects i32/T, got (${label} i32/T)`],
      ]) {
        writeFileSync(file, `(import dep :as d)\n${imports}\n${line}`)
        const diagnostic = `${file}:3:${line.indexOf(anchor) + 1}: ${message}`
        await compare(false, diagnostic)
      }
    }
  } finally {
    rmSync(local)
  }
}

async function checkLibraryRebinding(manifest) {
  const providers = ['left', 'right', 'bridge']
  for (const name of providers) mkdirSync(join(dir, name))
  const write = (path, text) => writeFileSync(join(dir, path), text, {flag: 'wx'})
  writeFileSync(manifest, '(library "app" (depend a (path "left")) (depend b (path "right")) (depend c (path "bridge")))')
  writeFileSync(file, '(import a/api :as a) (import b/api :as b) (import c/api :as c) (fn main [] i32/T (c/read))')
  write('left/lib.dx', '(library "left" (expose api))')
  write('right/lib.dx', '(library "right" (expose api))')
  write('left/api.dx', '(export/fn value [] i32/T 1)')
  write('right/api.dx', '(export/fn value [] bool/T true)')
  // Both providers stay loaded while only the bridge manifest changes.
  for (const body of [
    '(fn inferred [] _ (api/value)) (export/fn read [] i32/T (inferred))',
    '(export/fn read [] i32/T (api/value))',
  ]) {
    write('bridge/api.dx', '(import chosen/api) ' + body)
    for (const name of ['left', 'right', 'left']) {
      write('bridge/lib.dx', `(library "bridge" (expose api) (depend chosen (path "../${name}")))`)
      await compare(name === 'left')
      if (name === 'right') assert.match((await request()).diagnostic, /expects i32\/T, got bool\/T/)
      rmSync(join(dir, 'bridge/lib.dx'))
    }
    rmSync(join(dir, 'bridge/api.dx'))
  }
  for (const name of providers) rmSync(join(dir, name), {recursive: true})
}

async function checkProjectEdits() {
  {
    const manifest = join(dir, 'lib.dx')
    const lock = join(dir, 'dx.lock')
    writeFileSync(file, '(fn main [] unit/T ())')
    writeFileSync(manifest, '(library "app")')
    await compare(true)
    writeFileSync(lock, 'stale')
    await compare(false)
    assert.match((await request()).diagnostic, /stale dx.lock/)
    rmSync(lock)
    await compare(true)
    await checkLibraryRebinding(manifest)
    rmSync(manifest)
    writeFileSync(file, source)
    writeFileSync(dep, '(export/fn value [] i32/T false)')
    await compareLauncher(false)
    const first = await request()
    writeFileSync(dep, '(export/fn value [] i32/T (missing))')
    await compareLauncher(false)
    assert.notDeepEqual(await request(), first)
    writeFileSync(dep, '(export/fn value [] i32/T 7)')
    await compareLauncher(true)
    rmSync(dep)
    await compareLauncher(false)
    writeFileSync(dep, '(export/fn value [] i32/T 8)')
    await compareLauncher(true)
  }
  {
    const body = '(export/fn add [(x i32/T)] i32/T (+ x 1))'
    const caller = '(fn use [] i32/T (m/add 41))'
    const inline = `(namespace math :as m\n  ${body})\n${caller}`
    const math = join(dir, 'math.dx')
    const definition = () => request('definition 3 19')
    writeFileSync(file, inline)
    await compare(true)
    assert.deepEqual(await definition(), {ok: true, definition: file + ':2:14'})
    assert.deepEqual(await request('type 2 14'), {ok: true, type: '(-> i32/T i32/T)'})
    writeFileSync(file, inline.replace('(+ x 1)', 'false'))
    await compare(false)
    writeFileSync(math, body, {flag: 'wx'})
    writeFileSync(file, '(import math :as m)\n\n' + caller)
    assert.deepEqual(await definition(), {ok: true, definition: math + ':1:12'})
    await compare(true)
    writeFileSync(math, '\n' + body)
    assert.deepEqual(await definition(), {ok: true, definition: math + ':2:12'})
    writeFileSync(math, body.replace('(+ x 1)', 'false'))
    await compare(false)
    writeFileSync(file, inline)
    assert.deepEqual(await definition(), {ok: true, definition: file + ':2:14'})
    await compare(true)
    rmSync(math)
    rmSync(file)
  }
  await compare(false)
  writeFileSync(file, source)
  writeFileSync(dep, '(export/fn value [] i32/T 42)')
  await compare(true)
  await compare(true)
  writeFileSync(file, '(import dep :as d)\n(fn main [] unit/T (let x (d/value) ()))')
  const query = () => request('type 2 25')
  assert.deepEqual(await query(), {ok: true, type: 'i32/T'})
  assert.deepEqual(await query(), {ok: true, type: 'i32/T'})
  assert.deepEqual(await request('type 2 26'), {ok: true, type: null})
  assert.deepEqual(await query(), {ok: true, type: 'i32/T'})
  writeFileSync(dep, '(export/fn value [] bool/T true)')
  assert.deepEqual(await query(), {ok: true, type: 'bool/T'})
  writeFileSync(dep, '(export/fn value [] bool/T 1)')
  const failed = await query()
  assert.equal(failed.ok, false)
  assert.deepEqual(failed, await request())
  writeFileSync(dep, '(export/fn value [] i32/T 42)')
  assert.deepEqual(await query(), {ok: true, type: 'i32/T'})
  assert.deepEqual(await request('type 2 26'), {ok: true, type: null})
  writeFileSync(file, '(import dep :as d)\n(fn main [] unit/T (let xy false ()))')
  await compare(true)
  assert.deepEqual(await request('type 2 26'), {ok: true, type: 'bool/T'})
  assert.deepEqual(await query(), {ok: true, type: 'bool/T'})
  assert.equal((await request('type 2 0')).ok, false)
  await compare(true)
  for (const [expression, expected] of [
    ['(+ (+ 1 2) (+ 4 false))', "19: argument 2 of '+' expects i32/T, got bool/T"],
    ['(+ 42 (= 1 2))', "9: argument 2 of '+' expects i32/T, got bool/T"],
    ['(i32/count-ones false)', "19: argument 1 of 'i32/count-ones' expects i32/T, got bool/T"],
    ['(+ 1)', "4: '+' expects 2 arguments, got 1"],
    ['(i64/+ 1 2)', "10: argument 1 of 'i64/+' expects i64/T, got i32/T"],
    ['(+ (i32/count-ones 1 2) 3)', "7: 'i32/count-ones' expects 1 argument, got 2"],
    ['(+ 1 (i32/* false 2))', "15: argument 1 of 'i32/*' expects i32/T, got bool/T"]
  ]) {
    writeFileSync(file, `(fn bad [] i32/T\n  ${expression})`)
    await compare(false)
    assert.equal((await request()).diagnostic, `${file}:2:${expected}`)
  }
  // Same use, same type, different binding after renaming the inner binder.
  for (const [name, target] of [['y', '1:11'], ['x', '2:8'], ['y', '1:11']]) {
    writeFileSync(file, `(fn run [(x i32/T)] i32/T
  (let ${name} x x))`)
    assert.deepEqual(await request('definition 2 10'), {ok: true, definition: file + ':1:11'})
    assert.deepEqual(await request('type 2 12'), {ok: true, type: 'i32/T'})
    assert.deepEqual(await request('definition 2 12'), {ok: true, definition: file + ':' + target})
  }
  // Moving a field changes its definition even when its type stays fixed.
  writeFileSync(file, '(import dep :as m)\n(fn read [(r (m/T i32/T))] i32/T\n  (get r value))')
  for (const [fields, target] of [
    ['(value A) (flag bool/T)', '1:24'],
    ['(flag bool/T)\n  (mut value A)', '2:8'],
    ['(flag bool/T)', null],
    ['(value A)', '1:24'],
  ]) {
    writeFileSync(dep, `(export/struct (T A) [${fields}])`)
    if (target) {
      assert.deepEqual(await request('type 3 10'), {ok: true, type: 'i32/T'})
      assert.deepEqual(await request('definition 3 10'), {ok: true, definition: dep + ':' + target})
    } else {
      const error = await request('definition 3 10')
      assert.equal(error.ok, false)
      assert.deepEqual(error, await request())
    }
  }
  // Keep the spelled alias even if it expands to the same nominal type.
  writeFileSync(file, '(import dep :as m)\n(fn keep [(x m/Box)] m/Box x)')
  for (const [declaration, target] of [
    ['(export/struct Box [])', '1:16'],
    ['(export/struct T [])\n(export/type Box T)', '2:14'],
    ['(export/type Box T)\n(export/struct T [])', '1:14'],
    ['(export/enum Box (Empty))', '1:14'],
  ]) {
    writeFileSync(dep, declaration)
    assert.deepEqual(await request('definition 2 14'), {ok: true, definition: dep + ':' + target})
    assert.deepEqual(await request('definition 2 22'), {ok: true, definition: dep + ':' + target})
    assert.deepEqual(await request(), {ok: true})
  }
  // Moving a contract to a parent leaves the written trait and signature intact.
  writeFileSync(file, '(import dep :as m)\n(fn (read (T m/Read)) [(x T)] i32/T\n  (method m/Read value x))')
  for (const [declaration, target] of [
    ['(export/trait Read (value [Self] i32/T))', '1:21'],
    ['(export/trait Read :extends Base)\n(export/trait Base (value [Self] i32/T))', '2:21'],
    ['(export/trait Read (other [Self] i32/T))', null],
    ['(export/trait Read (value [Self] i32/T))', '1:21'],
  ]) {
    writeFileSync(dep, declaration)
    if (target) {
      assert.deepEqual(await request('definition 3 11'), {ok: true, definition: dep + ':1:15'})
      assert.deepEqual(await request('definition 3 18'), {ok: true, definition: dep + ':' + target})
    } else {
      const error = await request('definition 3 18')
      assert.equal(error.ok, false)
      assert.deepEqual(error, await request())
    }
  }
  // A cached call site follows the dependency's current nominal signature.
  writeFileSync(file, '(import dep :as model)\n(fn run [] unit/T (let x (model/make) ()))')
  const signature = () => request('type 2 27')
  writeFileSync(dep, '(export/struct T []) (export/fn make [] T (new T))')
  assert.deepEqual(await signature(), {ok: true, type: '(-> model/T)'})
  const definition = () => request('definition 2 27')
  assert.deepEqual(await definition(), {ok: true, definition: dep + ':1:33'})
  assert.deepEqual(await signature(), {ok: true, type: '(-> model/T)'})
  assert.deepEqual(await request('definition 2 1'), {ok: true, definition: null})
  writeFileSync(dep, '(export/struct T [])\n(export/fn make [] T (new T))')
  assert.deepEqual(await definition(), {ok: true, definition: dep + ':2:12'})
  assert.deepEqual(await definition(), {ok: true, definition: dep + ':2:12'})
  writeFileSync(dep, '(export/fn make [] bool/T true)')
  assert.deepEqual(await signature(), {ok: true, type: '(-> bool/T)'})
  writeFileSync(dep, '(export/fn make [] bool/T 1)')
  await compare(false)
  assert.deepEqual(await definition(), await request())
  assert.deepEqual(await signature(), await request())
  writeFileSync(dep, '(export/fn make [] i32/T 42)')
  assert.deepEqual(await signature(), {ok: true, type: '(-> i32/T)'})
  // A warm query still needs the entry's symbolic body.
  // A changed dependency must also recheck its unused generic declarations.
  const forwarded = '(fn (forward B) [(x B)] B (d/id x))'
  writeFileSync(file, '(import dep :as d)\n' + forwarded)
  const genericSource = '(export/fn (id A) [(x A)] A x) (export/fn (unused A) [(v A)] A v)'
  writeFileSync(dep, genericSource)
  await compare(true)
  const symbolic = () => request('type 2 ' + (forwarded.indexOf('d/id') + 1))
  assert.deepEqual(await symbolic(), {ok: true, type: '(-> B B)'})
  writeFileSync(dep, genericSource.replace('A v)', 'A false)'))
  const rejected = await symbolic()
  assert.equal(rejected.ok, false)
  assert.deepEqual(rejected, await request())
  await compare(false)
  writeFileSync(dep, genericSource)
  assert.deepEqual(await symbolic(), {ok: true, type: '(-> B B)'})
  const matchCase = '(fn run [(v (m/T bool/T))] unit/T (match v ((Item _) ())))'
  writeFileSync(file, '(import dep :as m)\n' + matchCase)
  const caseType = () => request('type 2 ' + (matchCase.indexOf('Item') + 1))
  writeFileSync(dep, '(export/enum (T A) (Item A))')
  assert.deepEqual(await caseType(), {ok: true, type: '(-> bool/T (m/T bool/T))'})
  writeFileSync(dep, '(export/enum (T A) (Item text/T))')
  assert.deepEqual(await caseType(), {ok: true, type: '(-> text/T (m/T bool/T))'})
  writeFileSync(dep, '(export/enum (T A) (Changed A))')
  const missingCase = await caseType()
  assert.deepEqual(missingCase, {ok: false, diagnostic:
    `${file}:2:${matchCase.indexOf('Item') + 1}: unknown case 'Item' for (m/T bool/T)`})
  assert.deepEqual(missingCase, await request())
  writeFileSync(dep, '(export/enum (T A) (Item A))')
  assert.deepEqual(await caseType(), {ok: true, type: '(-> bool/T (m/T bool/T))'})
  writeFileSync(dep, '(export/enum (T A) (Item A A) (Empty))')
  for (const [body, token, reason] of [
    ['(variant m/T Item 42 false)', 'false', "argument 2 of 'Item' expects i32/T, got bool/T"],
    ['(variant m/T Missing)', 'Missing', "unknown case 'Missing' for m/T"],
    ['(variant m/T Item 1)', 'Item', "'Item' expects 2 arguments, got 1"],
  ]) {
    const line = `(fn run [] unit/T (let v ${body} ()))`
    writeFileSync(file, '(import dep :as m)\n' + line)
    await compare(false)
    assert.equal((await request()).diagnostic, `${file}:2:${line.indexOf(token) + 1}: ${reason}`)
  }
  for (const [pattern, token, reason] of [
    ['(:or (Empty) (Item _))', 'Item', "'Item' expects 2 arguments, got 1"],
    ['(:or (Empty) (Missing))', 'Missing', "unknown case 'Missing' for (m/T bool/T)"],
  ]) {
    const line = `(fn run [(v (m/T bool/T))] unit/T (match v (${pattern} ())))`
    writeFileSync(file, '(import dep :as m)\n' + line)
    await compare(false)
    assert.equal((await request()).diagnostic, `${file}:2:${line.indexOf(token) + 1}: ${reason}`)
  }
  const inferred = '(fn run [] (m/T i32/T) (variant _ Item 42))'
  writeFileSync(file, '(import dep :as m)\n' + inferred)
  writeFileSync(dep, '(export/enum (T A) (Item A))')
  const inferredType = () => request('type 2 ' + (inferred.indexOf('Item') + 1))
  assert.deepEqual(await inferredType(), {ok: true, type: '(-> i32/T (m/T i32/T))'})
  writeFileSync(dep, '(export/enum (T A) (Item bool/T))')
  await compare(false)
  assert.equal((await inferredType()).diagnostic,
    `${file}:2:${inferred.indexOf('42') + 1}: argument 1 of 'Item' expects bool/T, got i32/T`)
  writeFileSync(file, '(fn f [] bool/T (variant _ Item true))')
  await compare(false)
  assert.equal((await request()).diagnostic, `${file}:1:26: expected an enum type for '_', got bool/T`)
  writeFileSync(file, '(enum Flag (Set))\n(fn f [] unit/T (let v (variant _ Set) ()))')
  await compare(false)
  assert.equal((await request()).diagnostic, `${file}:2:33: cannot infer enum type, replace '_' with an enum name`)
  // A parameter rename changes the labels accepted by an unchanged generic caller.
  writeFileSync(file, '(import dep :as d)\n(fn (unused A) [(x A)] A (d/value :item x))')
  writeFileSync(dep, '(export/fn (value A) [(item A)] A item)')
  await compare(true)
  writeFileSync(dep, '(export/fn (value A) [(data A)] A data)')
  await compare(false)
  assert.match((await request()).diagnostic, /unknown argument label :item/)
  writeFileSync(dep, '(export/fn (value A) [(item A)] A item)')
  await compare(true)
  // A label still names the same parameter after a dependency changes order.
  writeFileSync(file, '(import dep :as d) (fn run [] i32/T (d/value :n 42 :active true))')
  writeFileSync(dep, '(export/fn value [(n i32/T) (active bool/T)] i32/T n)')
  await compare(true)
  writeFileSync(dep, '(export/fn value [(active bool/T) (n i32/T)] i32/T n)')
  await compare(true)
  writeFileSync(dep, '(export/fn value [(active bool/T) (n bool/T)] i32/T 0)')
  await compare(false)
  assert.match((await request()).diagnostic, /argument :n of 'd\/value' expects bool\/T, got i32\/T/)
  writeFileSync(dep, '(export/fn value [(active bool/T) (n i32/T)] i32/T n)')
  await compare(true)
  writeFileSync(dep, '(export/fn (choose T) [(flag bool/T) (fallback T) (step i32/T :default 1)] T fallback)')
  for (const [call, token, reason] of [
    ['((d/choose i32/T) :fallback false :flag true)', 'false', "argument :fallback of 'd/choose' expects i32/T, got bool/T"],
    ['(d/choose :fallback 42 :flag 0)', '0', "argument :flag of 'd/choose' expects bool/T, got i32/T"],
    ['(d/choose :flag true 42 :step false)', 'false', "argument :step of 'd/choose' expects i32/T, got bool/T"],
    ['((d/choose i32/T) :flag true false)', 'false', "argument 2 of 'd/choose' expects i32/T, got bool/T"],
    ['(d/choose :flag true :flag false)', ':flag', "'d/choose': argument :flag supplied twice"],
    ['(d/choose :flag true)', 'd/choose', "'d/choose': missing required argument :fallback"],
    ['(d/choose :step 1 :flag true)', ':step', "'d/choose': missing required argument :fallback"],
    ['(d/choose :other true 42)', ':other', "'d/choose': unknown argument label :other"],
    ['(d/choose true 42 :step (if 0 1 2))', '0', "argument 1 of 'if' expects bool/T, got i32/T"]
  ]) {
    const line = '(fn run [] i32/T ' + call + ')'
    writeFileSync(file, '(import dep :as d)\n' + line)
    await compare(false)
    assert.equal((await request()).diagnostic, `${file}:2:${line.lastIndexOf(token) + 1}: ${reason}`)
  }
  writeFileSync(file, '(import dep :as d) (fn run [] i32/T (d/choose :fallback 42 :flag true))')
  await compare(true)
  // Default values belong to the signature, including for unused generic callers.
  writeFileSync(file, '(import dep :as d)\n(fn (unused A) [(x A)] i32/T (d/value))')
  writeFileSync(dep, '(export/fn value [(n i32/T :default 42)] i32/T n)')
  await compare(true)
  writeFileSync(dep, '(export/fn value [(n i32/T)] i32/T n)')
  await compare(false)
  writeFileSync(dep, '(export/fn value [(n i32/T :default false)] i32/T n)')
  await compare(false)
  assert.match((await request()).diagnostic, /dep.dx:1:28: default for 'n' expects i32\/T, got bool\/T/)
  writeFileSync(dep, '(export/fn value [(n i32/T :default 43)] i32/T n)')
  await compare(true)
  // An edit to an enum can invalidate a default without changing the function.
  const modes = [
    '(export/enum Mode (Full) (Quick))',
    '(export/type Choice Mode)',
    '(export/fn pick [(mode Choice :default (variant _ Quick))] Mode mode)',
  ].join('\n')
  writeFileSync(file, '(import dep :as d) (fn run [] d/Mode (d/pick))')
  writeFileSync(dep, modes)
  await compare(true)
  writeFileSync(dep, modes.replace('(Quick)', '(Quick i32/T)'))
  await compare(false)
  assert.equal((await request()).diagnostic,
    `${dep}:3:31: case 'Quick' in default for 'mode' requires a payload`)
  writeFileSync(dep, modes.replace('(Quick)', '(Slow)'))
  await compare(false)
  assert.equal((await request()).diagnostic,
    `${dep}:3:31: unknown case 'Quick' in default for 'mode'`)
  writeFileSync(dep, modes.replace('(Full) (Quick)', '(Quick) (Full)'))
  await compare(true)
  // Forward references must use the current enum after a dependency edit.
  const jobs = [
    '(export/struct (Job A) [(item A) (mode Choice',
    '  :default (variant _ Quick))])',
    '(export/type Choice Mode)',
    '(export/enum Mode (Full) (Quick))',
  ].join('\n')
  writeFileSync(file, '(import dep :as d) (fn run [] (d/Job i32/T) (new d/Job {item 42}))')
  writeFileSync(dep, jobs)
  await compare(true)
  writeFileSync(dep, jobs.replace('(Quick)', '(Quick i32/T)'))
  await compare(false)
  assert.equal((await request()).diagnostic,
    `${dep}:2:3: case 'Quick' in default for 'mode' requires a payload`)
  writeFileSync(dep, jobs.replace('(Quick)', '(Slow)'))
  await compare(false)
  assert.equal((await request()).diagnostic,
    `${dep}:2:3: unknown case 'Quick' in default for 'mode'`)
  writeFileSync(dep, jobs.replace('(Full) (Quick)', '(Quick) (Full)'))
  await compare(true)
  // A default may depend on the outer shape of an imported generic alias.
  const batches = [
    '(export/type (Items A) (array/T A))',
    '(export/struct (Batch A) [(seed A) (values (Items A)',
    '    :default (array/literal _))])',
    '(export/fn (fresh A) [(items (Items A)',
    '    :default (array/literal _))] (Items A) items)',
  ].join('\n')
  const buildBatch = '(import dep :as d)\n(fn run [] (d/Batch i32/T) (new d/Batch {seed 42}))'
  writeFileSync(file, buildBatch)
  writeFileSync(dep, batches)
  await compare(true)
  writeFileSync(dep, batches.replace('(array/T A)', 'A'))
  await compare(false)
  assert.match((await request()).diagnostic, /dep.dx:3:5: empty array default for 'values' needs an array type/)
  writeFileSync(dep, batches)
  writeFileSync(file, '(import dep :as d)\n(fn run [] i32/T (array/length (d/fresh)))')
  await compare(false)
  assert.equal((await request()).diagnostic, `${file}:2:33: cannot infer type argument 'A' for 'd/fresh'`)
  writeFileSync(file, '(import dep :as d)\n(fn run [] (array/T i32/T) (d/fresh))')
  await compare(true)
  // Imported field defaults are part of a generic constructor's contract.
  writeFileSync(file, '(import dep :as d) (fn (unused A) [(x A)] (d/Box A) (new {item x}))')
  const box = '(export/struct (Box A) [(mut n i32/T :default 3) (item A)])'
  writeFileSync(dep, box)
  await compare(true)
  writeFileSync(dep, box.replace(' :default 3', ''))
  await compare(false)
  writeFileSync(dep, box.replace('3)', 'false)'))
  await compare(false)
  assert.match((await request()).diagnostic, /dep.dx:1:38: default for 'n' expects i32\/T, got bool\/T/)
  writeFileSync(dep, box)
  await compare(true)
  // A positional field remains checked when the command reads only its sibling.
  for (const [value, valid] of [['3', true], ['false', false], ['4', true]]) {
    const line = `(fn answer [] i32/T (get (new d/Box ${value} 42) item))`
    writeFileSync(file, '(import dep :as d)\n' + line)
    await compare(valid)
    if (!valid) assert.equal((await request()).diagnostic,
      `${file}:2:${line.indexOf(value) + 1}: field 'n' of record 'd/Box' expects i32/T, got bool/T`)
  }
  // A missing field has no label to anchor.
  // Keep each brace distinct through module rewriting, including an earlier valid initializer on the same line.
  writeFileSync(dep, '(import std/option) (export/struct (Box A) [(n i32/T :default 3) (note (option/T A) :optional) (item A)])')
  const recordHeader = '(import dep :as d)\n(fn (edit A) [(item A)] (d/Box A)\n  (let b (new d/Box {:item}) '
  const recordType = '(d/Box A)'
  for (const [expr, anchor, message] of [
    ['(new {:item})'],
    ['(new {})', '{', `record '${recordType}' requires field 'item'`],
    ['(new {n 1 note item})', '{', `record '${recordType}' requires field 'item'`],
    ['(new {item item :item})', ':item', `field 'item' supplied twice for record '${recordType}'`],
    ['(with b {n 1 n 2})', 'n 2', `field 'n' supplied twice for record '${recordType}'`],
    ['(with b {:item :item})', ':item', `field 'item' supplied twice for record '${recordType}'`],
    ['(new {typo item})', 'typo', `record '${recordType}' has no field 'typo'`],
    ['(with b {:item})'],
  ]) {
    const source = recordHeader + expr + '))'
    writeFileSync(file, source)
    await compare(!message)
    if (message) {
      const col = source.split('\n')[2].lastIndexOf(anchor) + 1
      assert.deepEqual(await request(), {ok: false, diagnostic: `${file}:3:${col}: ${message}`})
    }
  }
  // Constructors accept optional payloads.
  // Copies require the stored option.
  const typedHeader = '(import dep :as d) (import std/option :as o)\n(fn change [(b (d/Box i32/T)) (item bool/T)] (d/Box i32/T)\n  '
  for (const [expr, message] of [
    ['(new {item 1})'],
    ['(new {item 1 n false})', "16: field 'n' of record '(d/Box i32/T)' expects i32/T, got bool/T"],
    ['(new {note true item 1})', "9: field 'note' of record '(d/Box i32/T)' expects i32/T, got bool/T"],
    ['(new {note (variant o/T Some 1) item 1})', "9: field 'note' of record '(d/Box i32/T)' expects i32/T, got (o/T i32/T)"],
    ['(with b {note 1})', "12: field 'note' of record '(d/Box i32/T)' expects (o/T i32/T), got i32/T"],
    ['(with b {note (variant o/T Some 1)})'],
    ['(with b {:item})', "12: field 'item' of record '(d/Box i32/T)' expects i32/T, got bool/T"],
    ['(new {:item})', "9: field 'item' of record '(d/Box i32/T)' expects i32/T, got bool/T"],
    ['(let q (new d/Box {item 1 note true}) b)', "29: field 'note' of record 'd/Box' expects i32/T, got bool/T"],
    ['(new {item (if true 1 false)})', "25: argument 3 of 'if' expects i32/T, got bool/T"],
    ['(let q (new d/Box {note (array/literal _) item (array/literal i32/T)}) b)'],
  ]) {
    writeFileSync(file, typedHeader + expr + ')')
    await compare(!message)
    if (message) assert.deepEqual(await request(), {ok: false, diagnostic: `${file}:3:${message}`})
  }
  // Resolving a shorthand against an imported field depends on name and visibility.
  writeFileSync(file, '(import dep :as d)\n(fn read [(row d/Row)] i32/T\n  (let {:id} row id))')
  writeFileSync(dep, '(export/struct Row [(id i32/T)])')
  await compare(true)
  writeFileSync(dep, '(export/struct Row [(key i32/T)])')
  await compare(false)
  assert.match((await request()).diagnostic, /main.dx:3:9: .*id/)
  writeFileSync(dep, '(export/struct/opaque Row [(id i32/T)])')
  await compare(false)
  writeFileSync(dep, '(export/struct Row [(id i32/T)])')
  await compare(true)
  // The packed marker survives type resolution, generic validation and derivation.
  for (const path of [file, dep]) {
    if (path === dep) writeFileSync(file, '(import dep :as d)\n(fn main [] i32/T 0)')
    const packed = '(import std/equal)\n(struct (Box A) [\n  (tag i32/T :packed 8)\n  (value A)] :derive [equal/Eq])'
    writeFileSync(path, packed)
    await compare(true)
    for (const [replacement, column, message] of [
      ['i32/T :packed 7', 14, "packed field 'tag' expects a width of 8 or 16"],
      ['i32/T :packed', 14, "packed field 'tag' expects a width of 8 or 16"],
      ['i32/T :packed true', 14, "packed field 'tag' expects a width of 8 or 16"],
      ['i32/T :packed 8 :packed 16', 24, "duplicate :packed on field 'tag'"],
      ['i32/T :default 0 :packed 8', 25, "put :packed before :default on field 'tag'"],
      ['A :packed 8', 10, "packed field 'tag' requires i32/T"],
      ['bool/T :packed 8', 15, "packed field 'tag' requires i32/T"],
    ]) {
      writeFileSync(path, packed.replace('i32/T :packed 8', replacement))
      await compare(false)
      assert.deepEqual(await request(), {ok: false, diagnostic: `${path}:3:${column}: ${message}`})
    }
    writeFileSync(path, packed.replace('(value A)', '(mut tag A)'))
    await compare(false)
    assert.deepEqual(await request(), {ok: false, diagnostic: `${path}:4:8: duplicate field 'tag'`})
    writeFileSync(path, packed.replace(':packed 8', ':packed 16'))
    await compare(true)
  }
  // The stored field type stays the same when the optional marker changes.
  const entry = '(import std/option :as o)\n(export/struct (Entry A) [(value (o/T A) :optional)])'
  writeFileSync(file, '(import dep :as d) (fn (wrap A) [(value A)] (d/Entry A) (new {:value}))')
  writeFileSync(dep, entry)
  await compare(true)
  writeFileSync(dep, entry.replace(' :optional', ''))
  await compare(false)
  writeFileSync(dep, entry.replace('(o/T A)', 'i32/T'))
  await compare(false)
  assert.match((await request()).diagnostic, /dep.dx:2:40: optional field 'value' expects/)
  writeFileSync(dep, entry)
  await compare(true)
  // Direct calls depend on optional wrapping even when the Wasm signature stays the same.
  const optional = '(import std/option :as o) (export/fn value [(n (o/T i32/T) :optional)] i32/T (o/value-or n 0))'
  writeFileSync(dep, optional)
  writeFileSync(file, '(import dep :as d)\n(fn (unused A) [(x A)] i32/T (d/value :n 7))')
  await compare(true)
  writeFileSync(dep, optional.replace(' :optional', ''))
  await compare(false)
  writeFileSync(dep, optional)
  await compare(true)
  writeFileSync(file, '(import dep :as d)\n(fn main [] i32/T (d/value :n\n  false))')
  await compare(false)
  assert.match((await request()).diagnostic, /main.dx:3:3: argument :n of 'd\/value' expects i32\/T, got bool\/T/)
  // An alias can change the payload, or stop being an option entirely.
  const aliases = '(import std/option :as o)\n(export/type (Maybe A) (o/T A))\n(export/type Count (Maybe i32/T))'
  const caller = '(import dep :as d)\n(fn value [(n d/Count :optional)] i32/T 0)\n(fn main [] i32/T (+ (value) (value :n 7)))'
  writeFileSync(dep, aliases)
  writeFileSync(file, caller)
  await compare(true)
  writeFileSync(dep, aliases.replace('i32/T', 'bool/T'))
  await compare(false)
  assert.match((await request()).diagnostic, /main.dx:3:40: argument :n of 'value' expects bool\/T, got i32\/T/)
  writeFileSync(dep, aliases.replace('(o/T A)', 'A'))
  await compare(false)
  assert.match((await request()).diagnostic, /main.dx:2:23: optional parameter 'n' expects/)
  writeFileSync(dep, aliases)
  writeFileSync(file, caller.replace('d/Count', '(d/Maybe i32/T bool/T)'))
  await compare(false)
  writeFileSync(file, caller)
  await compare(true)
  const shadow = [
    '(import dep :as d)',
    '(struct Item [(n i32/T)])',
    '(type/alias Default (d/Maybe Item))',
    '(fn (take Item) [(x Item) (y Default :optional)] i32/T 0)',
    '(fn main [] i32/T (take true (new {n 42})))',
  ].join('\n')
  writeFileSync(file, shadow)
  await compare(true)
  writeFileSync(file, shadow.replace('(new {n 42})', 'false'))
  await compare(false)
  assert.match((await request()).diagnostic, /main.dx:5:30: argument 2 of 'take' expects Item, got bool\/T/)
  writeFileSync(file, shadow)
  await compare(true)
  // A generic alias must follow signature and visibility changes in its owner.
  const keepDecl = '(export/fn (keep A) [(x A)] A x)'
  writeFileSync(dep, keepDecl)
  writeFileSync(file, '(import dep :as d)\n(fn run [] i32/T\n  (let pass d/keep (if (pass true) (pass 42) 0)))')
  await compare(true)
  writeFileSync(dep, '(export/fn keep [(x bool/T)] bool/T x)')
  await compare(false)
  writeFileSync(dep, keepDecl.replace('(export/fn ', '(fn '))
  await compare(false)
  writeFileSync(dep, keepDecl)
  await compare(true)
  // A dependency edit can remove the only constraint for a placeholder.
  const generic = '(export/fn (take A B) [(item A) (flag B)] A item)'
  const partial = '(import dep :as d)\n(fn run [] i32/T\n  ((d/take i32/T\n    _) :flag true :item 42))'
  writeFileSync(dep, generic)
  writeFileSync(file, partial)
  await compare(true)
  writeFileSync(dep, generic.replace('flag B', 'flag bool/T'))
  await compare(false)
  assert.match((await request()).diagnostic, /main.dx:4:5: cannot infer type argument 'B' for 'd\/take'/)
  writeFileSync(file, partial.replace('    _)', '      _)'))
  await compare(false)
  assert.match((await request()).diagnostic, /main.dx:4:7: cannot infer type argument 'B'/)
  writeFileSync(dep, generic)
  await compare(true)
  const rows = '(export/enum (Reply A E) (Ok A) (Err E))\n(export/type (Rows A) (array/T (Reply A bool/T)))'
  const items = '(import dep :as d)\n(fn run [] i32/T (array/length (as (d/Rows _) (array/literal _ (variant d/Reply Ok 1)\n    (variant d/Reply Err true)))))'
  writeFileSync(dep, rows)
  writeFileSync(file, items)
  await compare(true)
  writeFileSync(dep, rows.replace('bool/T', 'text/T'))
  await compare(false)
  assert.equal((await request()).diagnostic, `${file}:3:26: argument 1 of 'Err' expects text/T, got bool/T`)
  writeFileSync(file, items.replace('Err true', 'Err "changed"'))
  await compare(true)
  const measure = '(export/fn (measure A) [(items (array/T A)) (seed A)] i32/T (array/length items))'
  writeFileSync(dep, measure)
  writeFileSync(file, '(import dep :as d)\n(fn run [] i32/T (d/measure (array/literal\n    _) 42))')
  await compare(true)
  writeFileSync(dep, measure.replace('seed A', 'seed i32/T'))
  await compare(false)
  assert.equal((await request()).diagnostic, `${file}:3:5: cannot infer array element type, replace '_' with an element type`)
  writeFileSync(dep, measure)
  await compare(true)
  // A field or variant may stop constraining a slot without changing its arity.
  for (const [declaration, expression] of [
    ['(export/struct (T A B) [(value B)])', '(new (d/T bool/T\n    _) 1)'],
    ['(export/enum (T A B) (Item B))', '(variant (d/T bool/T\n    _) Item 1)'],
  ]) {
    writeFileSync(dep, declaration)
    const source = '(import dep :as d)\n(fn run [] i32/T (let item ' + expression + ' 0))'
    writeFileSync(file, source)
    await compare(true)
    writeFileSync(dep, declaration.replace(/(Item|value) B/, '$1 i32/T'))
    await compare(false)
    assert.match((await request()).diagnostic, /main.dx:3:5: cannot infer type argument 'B' for 'd\/T'/)
    const bare = source.replace('(d/T bool/T\n    _)', 'd/T')
    writeFileSync(file, bare)
    await compare(false)
    const column = bare.split('\n')[1].indexOf('d/T') + 1
    assert.equal((await request()).diagnostic, `${file}:2:${column}: cannot infer type argument 'A' for 'd/T'`)
    writeFileSync(dep, declaration)
    writeFileSync(file, source)
    await compare(true)
  }
  // The alias can change which slot is observable without changing the enum.
  const choice = '(export/enum (Choice A B) (Left A) (Right B))\n(export/type (Reply Item) (Choice Item i32/T))'
  writeFileSync(dep, choice)
  writeFileSync(file, '(import dep :as d)\n(fn run [] i32/T (let item (variant (d/Reply\n    _) Left 1) 0))')
  await compare(true)
  writeFileSync(dep, choice.replace('Choice Item i32/T', 'Choice i32/T Item'))
  await compare(false)
  assert.match((await request()).diagnostic, /main.dx:3:5: cannot infer type argument 'Item' for 'd\/Reply'/)
  writeFileSync(dep, choice)
  await compare(true)
  // Bare constructors have no underscore.
  // Point at the written owner.
  const bareAlias = '(import dep :as model)\n(fn run [] i32/T (let item (variant ; unresolved\n    model/Reply Left 1) 0))'
  writeFileSync(file, bareAlias)
  await compare(true)
  writeFileSync(dep, choice.replace('Choice Item i32/T', 'Choice i32/T Item'))
  await compare(false)
  assert.match((await request()).diagnostic, /main.dx:3:5: cannot infer type argument 'Item' for 'model\/Reply'/)
  writeFileSync(file, bareAlias.replaceAll('model', 'm').replace('    m/', '      m/'))
  await compare(false)
  assert.match((await request()).diagnostic, /main.dx:3:7: cannot infer type argument 'Item' for 'm\/Reply'/)
  writeFileSync(dep, choice)
  await compare(true)
  // Directory-as-file diagnostics depend on the WASI host.
  await checkImportEdits(file, dep, compareLauncher)
  for (const edit of ['(import ../dep)', '\ufeff' + source]) {
    writeFileSync(file, edit)
    await compare(false)
  }
  writeFileSync(file, '(import dep :as local)\n(fn (unused T) [(x (local/Gone T))] T x)')
  await compare(false)
  assert.deepEqual(await request(), {ok: false, diagnostic: file + ":2:21: unknown type 'local/Gone'"})
  writeFileSync(dep, '(export/struct T []) (export/fn use [(x T)] i32/T 1)')
  for (const label of ['model', 'other']) {
    writeFileSync(file, `(import dep :as ${label}) (import std/json :as j)\n(fn run [(v j/T)] i32/T\n  (${label}/use v))`)
    await compareLauncher(false)
    const col = label.length + 9
    assert.deepEqual(await request(), {ok: false,
      diagnostic: `${file}:3:${col}: argument 1 of '${label}/use' expects ${label}/T, got j/T`})
  }
  // Editing a derived implementation in a dependency invalidates callers.
  writeFileSync(file, '(import dep :as d) (import std/text :as t)\n(fn show [(v d/Row)] text/T (t/of v))')
  const displayRow = '(import std/text :as fmt)\n(export/struct Row [(value i32/T)] :derive [fmt/Display])'
  for (const [model, ok] of [
    [displayRow, true],
    [displayRow.replace(' :derive [fmt/Display]', ''), false],
    [displayRow.replace('i32/T', '(-> i32/T)'), false],
    [displayRow, true],
  ]) {
    writeFileSync(dep, model)
    await compare(ok)
  }
  for (const [model, eq] of [['model', 'e'], ['data', 'compare']]) {
    writeFileSync(dep, '(export/struct Key [])')
    writeFileSync(file, [
      `(import dep :as ${model})`, `(import std/equal :as ${eq})`,
      '(import std/list :as xs)', '(import std/pair :as p)',
      `(fn same [(v (xs/T (p/T i32/T ${model}/Key)))] bool/T`,
      `  (${eq}/same v v))`,
    ].join('\n'))
    const failure = suffix => [
      `${file}:6:4: '${eq}/same' requires ${model}/Key to implement ${eq}/Eq`,
      `  required by ${eq}/Eq for (p/T i32/T ${model}/Key)${suffix}`,
      `  required by ${eq}/Eq for (xs/T (p/T i32/T ${model}/Key))`,
    ].join('\n')
    await compare(false, failure(' (field second)'))
    assert.deepEqual(await request(), {ok: false, diagnostic: failure(' (field second)')})
    writeFileSync(dep, '(import std/equal) (export/struct Key [] :derive [equal/Eq])')
    await compare(true)
  }
  // Recheck a generic method contract and its callers after dependency edits.
  writeFileSync(file, [
    '(import dep :as d)',
    '(fn run [] bool/T (method d/Keep keep 0 true))',
  ].join('\n'))
  for (const [result, ok] of [['B', true], ['bool/T', false], ['B', true]]) {
    writeFileSync(dep, [
      '(export/trait Keep ((keep A) [Self A] A))',
      `(export/fn (pick B) [(n i32/T) (b B)] ${result} ${ok ? 'b' : 'true'})`,
      '(impl Keep i32/T (keep pick))',
    ].join('\n'))
    await compare(ok)
    if (ok) assert.deepEqual(await request('type 2 34'), {ok: true, type: '(-> i32/T bool/T bool/T)'})
  }
  writeFileSync(file, [
    '(import dep :as d)', '(trait Read (read [Self] i32/T :default ; target',
    '  d/value))', '(fn ok [(v i32/T)] i32/T v)', '(impl Read i32/T (read ok))',
  ].join('\n'))
  writeFileSync(dep, '(export/fn (value T) [(x T)] bool/T true)')
  await compare(false)
  assert.deepEqual(await request(), {ok: false, diagnostic:
    `${file}:3:3: 'd/value' cannot implement 'read' of trait 'Read': expected result i32/T, got bool/T`})
  writeFileSync(dep, '(export/fn (value T) [(x T)] i32/T 42)')
  await compare(true)
  // Exercise the concrete body cache across multiple edits, a newly specialized dependency, a broken import and its repair.
  const library = '(export/fn (id A) [(v A)] A v) (export/fn value [] i32/T 7)'
  writeFileSync(dep, library)
  for (const [left, right, ok] of [
    ['1', '(f)', true], ['(+ 1 2)', '(+ (f) 1)', true],
    ['false', '(f)', false], ['1', 'false', false],
    ['(dep/id 2)', '(f)', true], ['(dep/id false)', '(f)', false],
    ['(dep/value)', '(f)', true],
  ]) {
    writeFileSync(file, `(import dep)\n(fn f [] i32/T ${left})\n(fn g [] i32/T ${right})`)
    await compare(ok)
  }
  writeFileSync(dep, library.replace('i32/T 7', 'i32/T false'))
  await compare(false)
  writeFileSync(dep, library)
  await compare(true)
  writeFileSync(dep, '(export/fn value [] i32/T 43)')
  writeFileSync(file, source)
  assert.equal((await request('unknown')).ok, false)
  await compare(true)
  proc.stdin.end('check\r\ninvalid\ncheck')
  const remaining = []
  for await (const line of lines) remaining.push(JSON.parse(line))
  assert.deepEqual(remaining, [{ok: true}, {ok: false, diagnostic: 'expected check, check-source JSON, check-import PATH_JSON SOURCE_JSON, check-entry PATH_JSON SOURCE_JSON, bindings [--origins], calls [--bindings], effects NAME [NAME ...] or --select QUERY, references POSITION, rename POSITION NAME, patch EDIT ... or type/definition with LINE COLUMN, --offset N, --offsets N ... or --select QUERY'}, {ok: true}])
}
function freshReplies(queries, {launcher = false} = {}) {
  const layout = sourceLayout(file)
  const input = queries.join('\n') + '\n'
  const direct = compiled && !launcher && !layout.library
  const fresh = direct ? freshCommand(layout, ['session', 'check', layout.root, dirname(standard)], input)
    : spawnSync(dx, ['check', ...selected, '--stdio', file], {input, encoding: 'utf8'})
  if (fresh.error) throw fresh.error
  assert.equal(fresh.status, 0, fresh.stderr.toString())
  const expected = fresh.stdout.toString().trim().split('\n').map((line, i) => {
    const reply = JSON.parse(line)
    return direct ? displaySessionReply(queries[i], reply, layout) : reply
  })
  assert.equal(expected.length, queries.length)
  return expected
}

// Compare mixed resident requests with an independent compiler for each revision.
async function checkReuse() {
  const queries = ['check', 'type 2 21', 'definition 2 21', 'effects run', 'bindings', 'calls', 'calls --bindings', 'bindings --origins']
  async function revision(ok, first = 'check') {
    const expected = freshReplies(queries)
    assert.equal(expected[0].ok, ok)
    if (ok) {
      assert.equal(expected[1].type, '(-> i32/T)')
      assert.match(expected[2].definition, /dep\.dx:/)
      assert.ok(expected[3].ok)
    }
    for (const report of expected.slice(4)) {
      assert.equal(report.ok, ok)
      if (!ok) assert.deepEqual(Object.keys(report).sort(), ['diagnostic', 'ok'])
    }
    for (const query of [first, ...queries.filter(q => q !== first), ...queries.toReversed()]) {
      assert.deepEqual(await request(query), expected[queries.indexOf(query)])
    }
    return expected.slice(4)
  }
  writeFileSync(file, '(import dep)\n(fn run [] i32/T (dep/value))')
  const body = '(export/fn value [] i32/T 1)'
  const prefix = ';' + 'x'.repeat(4093) + '🌍\n'
  writeFileSync(dep, prefix + '; @returns-unit ms\n' + body)
  const reports = await revision(true)
  for (const [i, query] of queries.slice(4).entries()) {
    const [command, ...flags] = query.split(' ')
    const fresh = spawnSync(dx, [command, ...selected, ...flags, file], {encoding: 'utf8'})
    assert.equal(fresh.status, 0, fresh.stderr)
    assert.equal(fresh.stdout, reports[i][command] + '\n')
  }
  for (const bad of ['bindings extra', 'bindings --origins extra', 'calls --other', 'calls --bindings extra']) {
    assert.equal((await request(bad)).ok, false)
  }
  writeFileSync(dep, prefix + '; @returns-unit ns\n' + body)
  const edited = await revision(true)
  assert.deepEqual(edited[0], reports[0])
  assert.notEqual(edited[1].calls, reports[1].calls)
  assert.notEqual(edited[2].calls, reports[2].calls)
  writeFileSync(file, '(import dep)\n(fn run [] i32/T (dep/value))\n(fn other [(x i32/T)] i32/T x)')
  const withParameter = await revision(true)
  assert.notDeepEqual(withParameter[0], edited[0])
  assert.match(withParameter[3].bindings, /\(bind 0 "x" \d+ \d+ parameter\)/)
  for (let i = 1; i <= 20; i++) await request('type 2 ' + i)
  await revision(true)
  // Change only the final byte of an identifier in an already invalid dependency.
  for (const name of ['missingA', 'missingB']) {
    writeFileSync(dep, prefix + body.replace('1)', name + ')'))
    await revision(false)
    assert.ok((await request('check')).diagnostic.includes(name))
  }
  rmSync(dep)
  await revision(false)
  writeFileSync(dep, body)
  await revision(true)
  writeFileSync(dep, body + '\n(fn extra [] i32/T missing)')
  await revision(false)
  writeFileSync(dep, body)
  await revision(true)
  writeFileSync(dep, Buffer.concat([Buffer.from(body), Buffer.from([255])]))
  await revision(false)
  rmSync(dep)
  await revision(false)
  writeFileSync(dep, '(export/import/fn value "io" "read" [] i32/T)', {flag: 'wx'})
  await revision(true)
  writeFileSync(file, '(import dep)\n(fn run [] i32/T 0)')
  assert.doesNotMatch((await request('effects run')).effects, /read/)

  // A private edit can shift the public declaration and call site below it.
  const stable = join(dir, 'stable.dx')
  writeFileSync(stable, '(export/fn (id A) [(x A)] A x) (export/import/fn tick "clock" "tick" [] i32/T)', {flag: 'wx'})
  writeFileSync(file, '(import dep)\n(fn run [] i32/T (dep/value))')
  const helper = (expr, type = 'i32/T') =>
    `(import stable)\n(fn helper [] ${type} ${expr}) (export/fn value [] i32/T :effects [] (helper))`
  for (const [expr, problem] of [
    ['1'], ['(stable/id 200)'], ['badA', /badA/], ['badB', /badB/],
    ['(stable/tick)', /clock/], ['(stable/id false)', /bool\/T/], ['(stable/id 3)'],
  ]) {
    writeFileSync(dep, helper(expr))
    await revision(!problem)
    if (problem) assert.match((await request()).diagnostic, problem)
    else assert.equal((await request('definition 2 21')).definition,
      `${dep}:2:${helper(expr).split('\n')[1].indexOf('value') + 1}`)
  }
  writeFileSync(dep, helper('false', 'bool/T'))
  await revision(false)
  writeFileSync(dep, helper('1'))
  await revision(true)
  // A later edit uses the shifted public body while the independent baseline still has both original bodies.
  const pair = (a, b) => `(import stable)\n(fn helper [] i32/T ${a}) (export/fn value [] i32/T ${b})`
  for (const [a, b, first, ok, host] of [
    ['1', '(helper)', 'check', true, false],
    ['(stable/id 234)', '(helper)', 'definition 2 21', true, false],
    ['(stable/id 234)', '(+ (helper) (stable/tick))', 'effects run', true, true],
    ['(stable/id 234)', '(+ (helper) false)', 'type 2 21', false, false],
    ['12', '(stable/id (helper))', 'calls --bindings', true, false],
  ]) {
    writeFileSync(dep, pair(a, b))
    await revision(ok, first)
    if (ok) assert.equal((await request('effects run')).effects.includes('clock'), host)
    else assert.match((await request()).diagnostic, /bool\/T/)
  }
  // Changing a public body can add a host effect through an unchanged import chain.
  const provider = join(dir, 'provider.dx')
  const library = expr => `(import stable) (export/fn read [] i32/T ${expr})`
  writeFileSync(provider, library('0'), {flag: 'wx'})
  // Edit both ends of an import cycle before the next request.
  for (const [read, value, first, ok, tick] of [
    ['1', '(provider/read)', 'check', true, false],
    ['(stable/tick)', '(+ (provider/read) 2)', 'effects run', true, true],
    ['false', '(+ (provider/read) 3)', 'type 2 21', false, false],
    ['(stable/id 42)', '(stable/id (provider/read))', 'definition 2 21', true, false],
  ]) {
    writeFileSync(provider, `(import dep) ${library(read)}`)
    writeFileSync(dep, `(import provider) (import stable) (export/fn value [] i32/T ${value})`)
    await revision(ok, first)
    if (ok) assert.equal((await request('effects run')).effects.includes('clock'), tick)
  }
  writeFileSync(provider, library('0'))
  for (const bounded of [true, false]) {
    writeFileSync(dep, `(import provider) (export/fn value [] i32/T ${bounded ? ':effects [] ' : ''}(provider/read))`)
    await revision(true)
    for (const first of ['type 2 21', 'effects run', 'calls --bindings', 'check']) {
      writeFileSync(provider, library('(stable/tick)'))
      await revision(!bounded, first)
      if (bounded) assert.match((await request('check')).diagnostic, /dep\.dx:.*clock/s)
      else assert.match((await request('effects run')).effects, /clock/)
      writeFileSync(provider, library('(stable/id 42)'))
      await revision(true, 'definition 2 21')
      assert.doesNotMatch((await request('effects run')).effects, /clock/)
    }
  }
  // Revalidate specialization growth and declared effects even when the generic header stays fixed.
  for (const [expr, first, problem] of [
    ['(stable/id 1)', 'check'],
    ['(read (variant (Box A) Wrap x))', 'type 2 21', /expanding generic call/],
    ['42', 'calls --bindings'],
    ['(stable/tick)', 'effects run', /clock/],
    ['(stable/id 7)', 'definition 2 21'],
    ['(stable/tick)', 'check', /clock/],
    ['(read (variant (Box A) Wrap x))', 'check', /expanding generic call/],
    ['200', 'type 2 21'],
  ]) {
    writeFileSync(dep, [
      '(import stable) (export/enum (Box A) (Wrap A))',
      `(export/fn (read A) [(x A)] i32/T :effects [] ${expr})`,
      '(export/fn value [] i32/T (read true))',
    ].join('\n'))
    await revision(!problem, first)
    if (problem) assert.match((await request('check')).diagnostic, problem)
  }
  // Alternate cursor-first and check-first requests through a nested result error and repair.
  for (const [expr, ok, first] of [
    ['1', true, 'check'], ['(stable/id 42)', true, 'type 2 21'], ['false', false, 'check'],
    ['(stable/id 7)', true, 'check'], ['bad', false, 'definition 2 21'], ['200', true, 'type 2 21'],
  ]) {
    writeFileSync(dep, [
      '(import stable) (import std/option)',
      `(fn helper [] (option/T (option/T i32/T)) (variant _ Some (variant _ Some ${expr})))`,
      '(export/fn value [] i32/T (option/value-or (option/value-or (helper) (variant _ None)) 0))',
    ].join('\n'))
    await revision(ok, first)
  }
  // An inline namespace shares the entry source even when only its sibling imports the dependency.
  const inline = '(namespace local (export/fn pass [(x i32/T)] i32/T (i32/+ x 1)))'
  const proxy = '(fn proxy [] _ (d/value))'
  writeFileSync(file, ['(import dep :as d)', inline, proxy, '(fn run [] i32/T (local/pass (proxy)))'].join('\n'))
  const localType = 'type 2 ' + (inline.lastIndexOf('x') + 1)
  const definition = 'definition 3 ' + (proxy.indexOf('d/value') + 1)
  const mixed = ['check', localType, 'type 3 6', definition, 'effects run', 'calls --bindings', 'bindings']
  for (const [expr, first] of [
    ['1', 'check'], ['(stable/id 200)', localType], ['bad', 'check'], ['300', 'calls --bindings'],
    ['(stable/id 42)', definition], ['2', 'effects run'], ['10000', 'bindings'],
  ]) {
    writeFileSync(dep, helper(expr))
    const replies = freshReplies(mixed, {launcher: true})
    assert.equal(replies[0].ok, expr !== 'bad')
    if (replies[0].ok) {
      assert.equal(replies[1].type, 'i32/T')
      assert.equal(replies[2].type, '(-> i32/T)')
      assert.equal(replies[3].definition, `${dep}:2:${helper(expr).split('\n')[1].indexOf('value') + 1}`)
    }
    for (const query of [first, ...mixed]) {
      assert.deepEqual(await request(query), replies[mixed.indexOf(query)])
    }
  }
  writeFileSync(file, '(import dep)\n(fn run [] i32/T (dep/value))')
  writeFileSync(stable, '(export/fn (id A) [(x A)] A missing)')
  writeFileSync(dep, helper('invalid'))
  await revision(false)
  assert.match((await request()).diagnostic, /stable\.dx:.*missing/)
}
try {
  const groups = {overlay: checkOverlay, reuse: checkReuse, names: checkDiagnosticNames, suggestions: checkNameSuggestions, items: checkItems, propagation: checkPropagation,
    callbacks: checkCallbacks, calls: checkIndirectCalls, patterns: checkPatterns, exits: checkExits, growth: checkGrowth, constructors: checkConstructors,
    bindings: checkBindings, annotations: checkAnnotations, results: checkPrivateResults, derivations: checkDerivations}
  const names = Object.keys(groups).filter(name => options[name])
  if (!names.length && !options.project) {
    names.push(...Object.values(standaloneEditGroups).flat())
  }
  for (const name of names) {
    if (name !== 'project') await groups[name]()
  }
  // The protocol framing check sends a final request without a newline and closes stdin.
  if (options.project || names.includes('project')) await checkProjectEdits()
  else proc.stdin.end()
  assert.deepEqual(await closed, [0, null])
} finally {
  proc.kill()
  rmSync(dir, {recursive: true, force: true})
}
