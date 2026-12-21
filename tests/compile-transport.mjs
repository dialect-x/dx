import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {answerScalar, compilerArgs, compileStandalone, sourceLayout} from '../tools/standalone.mjs'
import {standaloneSession} from '../tools/standalone-session.mjs'

const compiler = process.argv[2]
const dx = fileURLToPath(new URL('../dx', import.meta.url))
const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'dx scalar 🙂-')))
// No compiler or application should inherit the ambient marker.
const env = {...process.env, DX_COMPILER: compiler, DX_CACHE_DIR: join(cwd, 'cache'), DX_SCALAR_HOST: 'replay', DX_COMPILE_PROBE: 'yes'}
const file = name => join(cwd, name)
function save(name, source) {
  writeFileSync(file(name), source, {flag: 'wx'})
  return file(name)
}
function invoke(args, input, status = 0) {
  const result = spawnSync(dx, args, {cwd, env, input, timeout: 30000})
  assert.equal(result.status, status, String(result.stderr || result.error))
  if (status) assert.equal(result.stdout.length, 0)
  return status ? result.stderr.toString() : result.stdout
}
function module(bytes) {
  return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
}

const forms = '(fn/private fib [(n i32/T)] i32/T (if (< n 2) n (+ (fib (- n 1)) (fib (- n 2)))))\n' +
  '(fn answer [] i32/T (compile (fib 20)))\n'
const many = forms +
  '(fn large [] i64/T (compile (i64/literal "-9007199254740993")))\n' +
  '(global/private enabled bool/T (compile (> 21 5)))\n' +
  '(fn flag [] bool/T (global/get enabled))\n' +
  '(test "values" (and (flag) (= 6765 (answer)) (i64/= (large) (i64/literal "-9007199254740993"))))\n'
const failing = '(fn answer [] i32/T (compile (i32/div 1 0)))\n'
const command = '\n(import std/cli)\n(fn main [] unit/T (cli/println (answer)))\n'
const compiled = source => invoke(['build', '--module', '-'], source)

try {
  const entry = save('value "α".dx', many)
  const bytes = invoke(['build', '--module', entry, '-o', '-'])
  assert.deepEqual(compiled(many), bytes)
  const value = module(bytes)
  assert.equal(value.answer(), 6765)
  assert.equal(value.large(), -9007199254740993n)
  assert.equal(value.flag(), 1)
  assert.deepEqual(compiled(forms), compiled('(fn answer [] i32/T 6765)'))
  assert.match(String(invoke(['test', '--stdin-file', entry], many)), /1 passed/)
  assert.match(String(invoke(['test', '-'], many)), /1 passed/)
  const first = save('first.dx', '(test "first" true)')
  const last = save('last.dx', '(test "last" true)')
  assert.match(String(invoke(['test', '--jobs', '2', first, entry, last])), /3 passed/)

  // Substitution uses the ordinary literal pool and leaves no runtime helper or host dependency.
  const message = value => '(global/private label text/T ' + value + ') (fn label-text [] text/T (global/get label))'
  const badge = '(import std/text) (fn/private badge [(n i32/T)] text/T (text/format "🌍" n)) '
  assert.deepEqual(compiled(badge + message('(compile (badge (compile (+ 40 2))))')), compiled(message('"🌍42"')))
  const oversized = '(fn/private skipped [] text/T (compile (ref/cast text/T (u16-array/repeat 65 129))))'
  invoke(['check', '-'], oversized)
  assert.match(invoke(['build', '--module', '-'], oversized + forms, 1),
    /^<stdin>:1:\d+: expected at most 128 compile-time UTF-16 code units/)

  const defaults = compiled('(import std/default)\n' +
    '(fn zero [] i32/T (compile (default/value)))\n' +
    '(fn wide [] i64/T (compile (default/value)))\n' +
    '(fn flag [] bool/T (compile (default/value)))\n' +
    '(fn blank [] text/T (compile (default/value)))\n' +
    '(fn empty [] bool/T (ref/same (blank) ""))')
  const standard = module(defaults)
  assert.deepEqual([standard.zero(), standard.wide(), standard.flag()], [0, 0n, 0])
  assert.equal(standard.empty(), 1)

  const main = save('main.dx', '(fn answer [] i32/T 7)' + command)
  const output = file('output.wasm')
  assert.equal(String(invoke(['run', main])), '7\n')
  // A direct proof refresh must hand a newly staged entry back to the host.
  writeFileSync(main, forms + command)
  for (let i = 0; i < 2; i++) assert.equal(String(invoke(['run', main])), '6765\n')
  assert.equal(String(invoke(['run', '--source-map', main])), '6765\n')
  invoke(['build', '--source-map', main, '-o', output])
  assert.equal(JSON.parse(readFileSync(output + '.map')).version, 3)
  const saved = invoke(['build', main, '-o', '-'])
  assert.equal(String(invoke(['build', '--stdio', main, '-o', output], 'build\nbuild\n')),
    '{"ok":true}\n{"ok":true}\n')
  assert.deepEqual(readFileSync(output), saved)

  // A private reply must finish before a queued public request can enter the same stream.
  const session = standaloneSession(compiler, entry)
  try {
    const [a, check, b] = await Promise.all([session.build(true), session.check(), session.build(true)])
    assert.equal(check.ok, true)
    for (const reply of [a, b]) assert.deepEqual(Buffer.from(reply.wasm, 'base64'), bytes)
    writeFileSync(entry, failing)
    assert.match((await session.build(true)).diagnostic, /compile-time expression trapped/)
    assert.equal((await session.check()).ok, true)
    writeFileSync(entry, failing + '(test "call 42" (= (answer) 42))\n(test "other" true)\n')
    // A listing checks the tests without evaluating the trapping computation during emission.
    const report = JSON.parse(compileStandalone(compiler, entry, 'test-list'))
    const [before, full, selected, after, live] = await Promise.all([
      session.request('test-list'), session.request('tests'), session.request('tests --filter "call 42"'),
      session.request('test-list'), session.check(),
    ])
    assert.deepEqual(before, {ok: true, ...report})
    assert.deepEqual(after, before)
    assert.match(full.diagnostic, /^value "α"\.dx:1:\d+: compile-time expression trapped/)
    assert.deepEqual(selected, full)
    assert.equal(live.ok, true)
    writeFileSync(entry, forms)
    assert.equal(module(Buffer.from((await session.build(true)).wasm, 'base64')).answer(), 6765)
  } finally {
    session.close()
  }

  writeFileSync(main, failing + command + '(test "bad" (= 1 (answer)))\n')
  invoke(['check', main])
  assert.match(String(invoke(['test', '--list', main])), /bad/)
  assert.match(invoke(['build', '--module', '-'], failing, 1), /^<stdin>:1:\d+: compile-time expression trapped/)
  const operands = '(global/private two i32/T (+\n  (compile (i32/div 1 0))\n  (compile (i32/div 2 0))))\n'
  assert.match(invoke(['build', '--module', '-'], operands + forms, 1), /^<stdin>:2:4: compile-time expression trapped/)
  assert.match(invoke(['build', main, '-o', output], undefined, 1), /main\.dx:1:\d+: compile-time expression trapped/)
  assert.deepEqual(readFileSync(output), saved)
  const replies = String(invoke(['test', '--stdio', main], 'list\ntest\nlist\n')).trim().split('\n').map(JSON.parse)
  assert.deepEqual(replies.map(reply => reply.status), [0, 1, 0])
  assert.match(replies[1].stderr, /compile-time expression trapped/)

  const direct = '(test "isolated" (compile (= 6 (* 2 3))))'
  assert.match(String(invoke(['test', '--filter', 'isolated', '-'], direct)), /1 passed/)
  const spin = '(fn/private spin [] i32/T (spin))\n(fn answer [] i32/T (compile (spin)))'
  assert.match(invoke(['build', '--module', '-'], spin, 1), /^<stdin>:2:22: compile-time fuel exhausted/)
  assert.deepEqual(compiled(forms), compiled('(fn answer [] i32/T 6765)'))

  // The same grant reaches the runtime program but cannot authorize a build-time read.
  const sample = '(match (cli/env "DX_COMPILE_PROBE") ((Some _) true) (_ false))'
  const report = expr => '(import std/cli) (fn main [] unit/T (if ' + expr + ' (cli/println "ok") (trap)))'
  const granted = save('grant.dx', report(sample))
  const run = ['run', '--env', 'DX_COMPILE_PROBE', granted]
  assert.equal(String(invoke(run)), 'ok\n')
  writeFileSync(granted, report('(compile ' + sample + ')'))
  assert.match(invoke(run, undefined, 1), /grant\.dx:1:42: compile cannot depend on a host import/)

  mkdirSync(file('app'))
  mkdirSync(file('api'))
  save('app/dx.lib', '(library "app" (depend dep (path "../api")))')
  save('api/dx.lib', '(library "api" (expose math))')
  const leaf = save('api/math.dx', '(fn n [] i32/T 41)')
  const client = save('app/client.dx', '(import dep/math)\n(fn answer [] i32/T (compile (+ 1 (math/n))))')
  const args = ['build', '--workspace', cwd, '--module', client, '-o', '-']
  assert.equal(module(invoke(args)).answer(), 42)
  const layout = sourceLayout(client, cwd)
  const raw = (scalar, input, query = 'module') => spawnSync('wasmtime', compilerArgs(compiler, layout, query, [], {scalar}),
    {cwd, env, input, encoding: 'utf8', timeout: 30000})
  assert.equal(raw('replay', 'not a reply', 'check').status, 0)
  const unsupported = raw()
  assert.equal(unsupported.status, 1)
  assert.equal(unsupported.stdout, '')
  assert.match(unsupported.stderr, /client\.dx:2:\d+: compile requires a build-time evaluator/)
  const pending = raw('once')
  assert.equal(pending.status, 4)
  assert.match(pending.stdout, /^DXSCALAR1 \{.*\}\n$/)
  const line = pending.stdout.slice(0, -1)
  const {answer} = answerScalar(line, [])
  assert.equal(answer.value, '42')
  assert.throws(() => answerScalar('note: ' + line, []))
  assert.throws(() => answerScalar(line + '\n' + line, []))
  assert.throws(() => answerScalar(line, [answer]))
  assert.throws(() => answerScalar(line.replace('"kind":"i32"', '"kind":"other"'), []))
  assert.throws(() => answerScalar(line.replace('"wasm":"', '"wasm":"!'), []))
  const replay = reply => {
    const result = raw('replay', JSON.stringify({answers: [reply], source: null}))
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    return result.stderr
  }
  assert.match(replay({...answer, id: '0'.repeat(64)}), /input changed/)
  assert.match(replay({...answer, snapshot: '0'.repeat(64)}), /input changed/)
  assert.match(replay({...answer, value: '042'}), /invalid compile-time result/)
  assert.match(replay({...answer, error: 'ambiguous'}), /invalid compile-time reply/)
  writeFileSync(leaf, '(fn n [] i32/T 42)')
  assert.match(replay(answer), /input changed/)
  assert.equal(module(invoke(args)).answer(), 43)
  writeFileSync(client, '(fn answer [] i32/T 44)')
  assert.match(replay(answer), /input changed/)

  writeFileSync(client, '(fn label [] text/T (compile (ref/cast text/T (u16-array/literal 0 55296 33 56320 65535))))')
  const packed = raw('once')
  assert.equal(packed.status, 4)
  const units = answerScalar(packed.stdout.trimEnd(), []).answer
  assert.equal(units.value, '[0,55296,33,56320,65535]')
  assert.match(replay({...units, value: '[0,]'}), /invalid compile-time result/)
  assert.equal(raw('replay', JSON.stringify({answers: [units], source: null})).status, 0)

  // Identical sibling modules have distinct identities and share one compiler pass.
  const twins = '(fn answer [] i32/T (compile (+ (compile 21) (compile 21))))'
  writeFileSync(client, twins)
  const requests = raw('once')
  assert.equal(requests.status, 4)
  const lines = requests.stdout.trimEnd().split('\n')
  assert.equal(lines.length, 2)
  const answers = []
  const [left, right] = lines.map(frame => answerScalar(frame, answers).answer)
  assert.deepEqual(answers, [left, right])
  assert.notEqual(left.id, right.id)
  assert.equal(left.snapshot, right.snapshot)
  assert.deepEqual(answers.map(item => item.value), ['21', '21'])
  const batch = items => raw('replay', JSON.stringify({answers: items, source: null}))
  for (const replies of [[right, left], [left, left], [left, {...right, snapshot: '0'.repeat(64)}]]) {
    const rejected = batch(replies)
    assert.equal(rejected.status, 1)
    assert.equal(rejected.stdout, '')
    assert.match(rejected.stderr, /input changed/)
  }
  const dependent = batch(answers)
  assert.equal(dependent.status, 4)
  const parent = answerScalar(dependent.stdout.trimEnd(), answers).answer
  assert.equal(parent.value, '42')
  assert.equal(answers.length, 3)
  assert.equal(batch(answers).status, 0)
  assert.equal(module(invoke(args)).answer(), 42)
  const failed = batch([left, {id: right.id, snapshot: right.snapshot, error: 'second evaluation failed'}])
  assert.equal(failed.status, 1)
  assert.match(failed.stderr, /client\.dx:1:\d+: second evaluation failed/)
  assert.equal(failed.stdout, '')
  writeFileSync(client, twins + '\n')
  const stale = batch(answers)
  assert.equal(stale.status, 1)
  assert.match(stale.stderr, /input changed/)
  assert.equal(stale.stdout, '')
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
