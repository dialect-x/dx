import './reference.mjs'
import assert from 'node:assert/strict'
import {execFileSync, spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {parseArgs} from 'node:util'
import {checkPhases} from './self-host-phases.mjs'
import {createCompilerSession, queryPosition} from '../tools/compiler-session.mjs'
import {mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {prepare} from './seed.mjs'
import {readFile} from '../tools/check-source.mjs'

const features = ['-W', 'gc=y,function-references=y,tail-call=y,exceptions=y']
const {values: {parallel, timings, 'save-command': destination}} = parseArgs({options: {
  parallel: {type: 'boolean'}, timings: {type: 'boolean'}, 'save-command': {type: 'string'},
}})
if (destination === '' || (parallel && (destination || !process.env.DX_TEST_LOCK))) {
  throw new Error('Usage: node tests/self-host.mjs [--timings] [--save-command OUTPUT.wasm]')
}

function reportTime(name, start) {
  if (timings) console.error(`self-host ${name} ${((performance.now() - start) / 1000).toFixed(2)}s`)
}

async function timed(name, task) {
  const start = performance.now()
  try {
    return await task()
  } finally {
    reportTime(name, start)
  }
}

function phase(name, program, ...args) {
  return () => timed(name, async () => {
    const child = spawn(program, args, {stdio: 'inherit'})
    const [code, signal] = await once(child, 'close')
    if (code !== 0) throw new Error(`${name} failed (${signal ?? code})`)
  })
}

function rebuildCommand(cwd) {
  const bootstrap = join(cwd, 'bootstrap.wasm')
  execFileSync('./dx', ['build', 'compiler/lookup.dx', '-o', bootstrap])
  const command = join(cwd, 'lookup.wasm')
  execFileSync(process.execPath, ['tools/bootstrap.mjs', command, bootstrap])
  const first = readFileSync(command)
  const rebuilt = join(cwd, 'rebuilt.wasm')
  execFileSync(process.execPath, ['tools/bootstrap.mjs', rebuilt, command])
  const second = readFileSync(rebuilt)
  assert.equal(second.compare(first), 0, 'the standalone compiler changed its own command bytes')
  const exports = WebAssembly.Module.exports(new WebAssembly.Module(second))
  assert.deepEqual(exports.map(item => item.name).sort(), ['_start', 'memory'])
  for (const input of ['(fn main [] i32/T 1)', '(fn main [(x i32/T)] unit/T ())']) {
    const bad = spawnSync('wasmtime', [...features, rebuilt, 'build'], {input, encoding: 'utf8'})
    assert.equal(bad.status, 1)
    assert.equal(bad.stdout, '')
    assert.match(bad.stderr, /a command requires \(fn main/)
  }
  console.log(`dX rebuilt its standalone WASI command byte for byte (${second.length} bytes)`)
  return rebuilt
}

function checkScripts(command, cwd) {
  const launcher = fileURLToPath(new URL('../dx', import.meta.url))
  const script = join(cwd, 'external script')
  mkdirSync(script)
  const write = (name, source) => writeFileSync(join(script, name), source, {flag: 'wx'})
  write('local.dx', '(fn code [] i32/T 17)')
  write('main.dx', `(import local)
(import std/cli)
(fn main [] unit/T
  (do
    (match (cli/read-file-text "local.dx")
      ((Ok _) (trap))
      ((Err _) ()))
    (match (cli/args)
      ((:array arg) (cli/println arg))
      (_ (trap)))
    (match (cli/read-stdin-text)
      ((Ok input) (cli/println input))
      ((Err _) (trap)))
    (cli/exit (local/code))))`)
  function invoke(mode, args, expected) {
    const result = spawnSync(launcher, [mode, '--compiler', command, ...args],
      {cwd: script, input: 'stream', encoding: 'utf8'})
    assert.equal(result.status, expected, result.stderr)
    return result
  }
  write('transform.dx', `(import std/text)
(import std/cli)
(fn edit [(input text/T)] text/T :effects []
  (text/replace input "a" "b"))
(fn main [] unit/T (cli/print (edit "abc")))`)
  assert.equal(invoke('run', ['transform.dx'], 0).stdout, 'bbc')
  write('host.dx', `(import std/cli)
(fn helper [] text/T
  (match (cli/read-file-text "input") ((Ok s) s) (_ "")))
(fn edit [] text/T :effects [] (helper))
(fn main [] unit/T ())`)
  for (const mode of ['check', 'build']) {
    const failed = invoke(mode, ['host.dx'], 1)
    assert.match(failed.stderr, /host\.dx:4:20: cannot verify :effects \[\]: edit -> helper -> cli\/read-file-text .* -> wasi_snapshot_preview1\.path_open/)
  }
  const mapped = `(import std/array)
(import std/text)
(import std/cli)
(enum Mode (Change bool/T) (Keep))
(fn clean [(s text/T)] text/T (text/replace s "a" "b"))
(fn keep [(s text/T)] text/T s)
(fn edit [(items (array/T text/T)) (mode Mode) (flag bool/T)] (array/T text/T) :effects []
  (let transform (match mode
    ((Change active) :when active (let choose (if flag clean keep) choose))
    ((Change _) (do () keep))
    ((Keep) keep))
    (array/map items transform)))
(fn main [] unit/T
  (let items (array/literal _ "abc")
    (cli/print (text/format
      (array/get (edit items (variant _ Change true) true) 0)
      (array/get (edit items (variant _ Change true) false) 0)
      (array/get (edit items (variant _ Change false) true) 0)
      (array/get (edit items (variant _ Keep) true) 0)))))`
  write('mapped.dx', mapped)
  write('plain-map.dx', mapped.replace(' :effects []', ''))
  assert.equal(invoke('run', ['mapped.dx'], 0).stdout, 'bbcabcabcabc')
  for (const name of ['mapped', 'plain-map']) invoke('build', [name + '.dx'], 0)
  assert.deepEqual(readFileSync(join(script, 'mapped.wasm')), readFileSync(join(script, 'plain-map.wasm')))
  const ordered = `(import std/array)
(import std/cli)
(import std/order)
(import std/datetime)
(import std/tzif)
(import std/zoned)
(import std/timestamp)
(import std/result)
(fn resolve [(zone tzif/T) (wall datetime/T)] (result/T text/T zoned/Error) :effects []
  (result/map (zoned/try-resolve zone wall) timestamp/format))
(fn search [(xs (array/T i32/T))] i32/T :effects []
  (array/upper-bound xs 3))
(fn main [] unit/T (cli/print (search (array/literal i32/T 1 3 3 4))))`
  write('ordered.dx', ordered)
  assert.equal(invoke('run', ['ordered.dx'], 0).stdout, '3')
  write('ordered-host.dx', `(import std/equal)
${ordered}
(struct Item [(value i32/T)] :derive [equal/Eq])
(import/fn signal "host" "signal" [] unit/T)
(fn compare [(a Item) (b Item)] order/T
  (do (signal) (order/compare (get a value) (get b value))))
(impl order/Ord Item (compare compare))
(fn bad [(xs (array/T Item))] i32/T :effects []
  (array/upper-bound xs (new Item 3)))`)
  for (const mode of ['check', 'build']) {
    assert.match(invoke(mode, ['ordered-host.dx'], 1).stderr,
      /bad -> array\/upper-bound .* -> order\/compare -> compare -> signal -> host\.signal/)
  }
  write('forward.dx', `(import std/cli)
(fn invoke [(f (-> text/T text/T)) (s text/T)] text/T (f s))
(fn forward [(g (-> text/T text/T)) (s text/T)] text/T (invoke g s))
(fn read [(path text/T)] text/T
  (match (cli/read-file-text path) ((Ok s) s) (_ "")))
(fn edit [] text/T :effects [] (forward read "input"))
(fn main [] unit/T ())`)
  for (const mode of ['check', 'build']) {
    const failed = invoke(mode, ['forward.dx'], 1)
    assert.match(failed.stderr, /forward\.dx:6:20: cannot verify :effects \[\]: edit -> forward -> invoke -> read -> cli\/read-file-text .* -> wasi_snapshot_preview1\.path_open/)
  }
  const transform = `(import std/cli)
(import std/text)
(trait Edit (edit [Self] text/T))
(impl Edit text/T (edit change))
(fn change [(s text/T)] text/T (text/replace s "a" "b"))
(fn run [(s text/T)] text/T :effects [] (method Edit edit s))
(fn main [] unit/T (cli/print (run "abc")))`
  write('trait-edit.dx', transform)
  assert.equal(invoke('run', ['trait-edit.dx'], 0).stdout, 'bbc')
  write('trait-read.dx', transform.replace('(text/replace s "a" "b")',
    '(match (cli/read-file-text s) ((Ok value) value) (_ ""))'))
  assert.match(invoke('check', ['trait-read.dx'], 1).stderr,
    /cannot verify :effects \[\]: run -> change -> cli\/read-file-text .* -> wasi_snapshot_preview1\.path_open/)
  for (const choice of ['if', 'choose']) {
    write(`factory-${choice}.dx`, `(enum (Step A B) (Seed A) (Next (-> A B)))
(fn (next B A) [(f (-> A B))] (Step A B) (variant _ Next f))
(fn (choose T) [(flag bool/T) (a T) (b T)] T (if flag a b))
(fn first [(flag bool/T)] bool/T
  (let step (${choice} flag (next (lambda [x] (> x 0))) (variant Step Seed 42))
    (match step
      ((Seed x) (= x 42))
      ((Next f) (f 1)))))
(fn last [(flag bool/T)] i32/T
  (let step (${choice} flag (variant Step Seed true) (next (lambda [x] (if x 42 0))))
    (match step
      ((Seed x) (if x 1 0))
      ((Next f) (f true)))))
(test "factories infer inputs in either arm"
  (and (first true) (first false) (= (last true) 1) (= (last false) 42)))`)
    invoke('test', [`factory-${choice}.dx`], 0)
  }
  write('returned.dx', `(enum (Step A B) (Seed A) (Next (-> A B)))
(global (mut visits) i32/T 0)
(fn (next A B) [(f (-> A B))] (Step A B)
  (do
    (global/set visits (+ (global/get visits) 1))
    (variant _ Next f)))
(fn factory [(flag bool/T)] i32/T
  (let step
    (if flag
      (let g (next (lambda [x] (+ x 1))) g)
      (variant Step Seed 40))
    (match step
      ((Seed n) n)
      ((Next f) (f 41)))))
(fn direct [(flag bool/T)] i32/T
  (let step
    (if flag
      (variant Step Seed true)
      (let/* [
        (g 42)
        (g (do () (variant Step Next (lambda [x] (if x g 0)))))]
        g))
    (match step
      ((Seed b) (if b 1 0))
      ((Next f) (f true)))))
(test "a returned local keeps the sibling input and evaluates once"
  (and (= (factory false) 40)
    (= (global/get visits) 0)
    (= (factory true) 42)
    (= (global/get visits) 1)
    (= (direct true) 1)
    (= (direct false) 42)))`)
  invoke('test', ['returned.dx'], 0)
  assert.equal(invoke('type', ['returned.dx', '21', '54'], 0).stdout, 'bool/T\n')
  for (const [line, column, binder] of [[21, 56, 20], [22, 9, 21]]) {
    assert.equal(invoke('definition', ['returned.dx', String(line), String(column)], 0).stdout,
      join(script, 'returned.dx') + ':' + binder + ':10\n')
  }
  write('partial.dx', `(enum (Step A B) (Seed A) (Next (-> A B)))
(type/alias (Flip B A) (Step A B))
(fn (next A B) [(f (-> A B))] (Step A B) (variant _ Next f))
(fn choose [(flag bool/T)] bool/T
  (let step
    (if flag
      (variant Step Seed 42)
      (let/* [
        (g 41)
        ((g (Flip _ _)) (do () (next (lambda [x] (> x g)))))]
        g))
    (match step
      ((Seed n) (= n 42))
      ((Next f) (and (f 42) (! (f 41)))))))
(test "the seed supplies the parameter and the body supplies the result"
  (and (choose true) (choose false)))`)
  invoke('test', ['partial.dx'], 0)
  for (const [column, type] of [[19, 'bool/T'], [21, 'i32/T'], [47, 'i32/T']]) {
    assert.equal(invoke('type', ['partial.dx', '10', String(column)], 0).stdout, type + '\n')
  }
  for (const [line, column, target] of [[10, 55, '9:10'], [11, 9, '10:11']]) {
    assert.equal(invoke('definition', ['partial.dx', String(line), String(column)], 0).stdout,
      join(script, 'partial.dx') + ':' + target + '\n')
  }
  write('ascribed.dx', `(enum (Step A B) (Seed A) (Next (-> A B)))
(fn (next A B) [(f (-> A B))] (Step A B) (variant _ Next f))
(fn run [(flag bool/T)] i32/T
  (let step
    (if flag
      (as (Step _ _) (next (lambda [x] (+ x 1))))
      (variant Step Seed 40))
    (match step
      ((Seed n) n)
      ((Next f) (f 41)))))
(test "a sibling guides a partially ascribed initializer"
  (and (= (run true) 42) (= (run false) 40)))
(test "an outer type guides the inner array annotation"
  (= (array/length (as (array/T bool/T) (as (array/T _) (array/literal _)))) 0))`)
  invoke('test', ['ascribed.dx'], 0)
  const pending = '(keep '.repeat(24) + '(next (lambda [x] x))' + ')'.repeat(24)
  write('pending.dx', `(enum (Step A B) (Next (-> A B)))
(fn (keep T) [(x T)] T x)
(fn (next A B) [(f (-> A B))] (Step A B) (variant _ Next f))
(fn (choose T) [(a T) (b T)] T a)
(fn answer [] i32/T
  (let step (choose ${pending} (next (lambda [y] y))) 0))`)
  assert.match(invoke('check', ['pending.dx'], 1).stderr, /cannot infer the type of lambda parameter 'x'/)
  // The callback signature needs a result type while its body must still emit unreachable.
  write('choose.dx', `(import std/cli)
(fn (invoke A) [(step (-> A A)) (x A)] A
  (step x))
(fn main [] unit/T
  (let/* [
    (ok (match (cli/args) ((:array) true) (_ false)))
    (step (if ok (lambda [x] (+ x 1)) (lambda [(n i32/T)] (trap))))
    (alias step)]
    (cli/println (if (= (invoke alias 41) 42) "ok" "wrong"))))`)
  assert.equal(invoke('run', ['choose.dx'], 0).stdout, 'ok\n')
  const trap = invoke('run', ['--source-map', 'choose.dx', 'fail'], 134)
  assert.match(trap.stderr, /unreachable/)
  assert.match(trap.stderr, /choose\.dx:7:59\b/)
  const call = '(fn use [] i32/T (let _ "🙂" (m/code)))'
  const shadow = '(fn shadow [(use (-> i32/T))] i32/T (use))'
  const pair = '(fn pair [] (p/T i32/T bool/T) (p/make 1 true))'
  write('query.dx', ['(import local :as m)', '(import std/pair :as p)', call, shadow, pair].join('\r\n'))
  const reference = createCompilerSession(readFile)
  for (const [line, source, name] of [[3, call, 'm/code'], [4, shadow, 'use'], [5, pair, 'p/make']]) {
    const column = [...source.slice(0, source.lastIndexOf(name))].length + 1
    for (const mode of ['definition', 'type']) {
      const expected = queryPosition(reference, join(script, 'query.dx'), mode, line, column)
      assert.ok(expected, name)
      assert.equal(invoke(mode, ['query.dx', String(line), String(column)], 0).stdout, expected + '\n')
    }
  }
  assert.match(invoke('definition', ['query.dx', '3', '1'], 1).stderr, /no definition at this position/)
  invoke('type', ['query.dx', '0', '1'], 2)
  const deep = '(fn deep [(x i32/T)] i32/T ' + '(i32/+ '.repeat(12_000) + 'x' + ' 1)'.repeat(12_000) + ')'
  write('deep.dx', deep)
  const leaf = String(deep.lastIndexOf('x') + 1)
  assert.match(invoke('definition', ['deep.dx', '1', leaf], 0).stdout, /deep\.dx:1:12\n$/)
  assert.equal(invoke('type', ['deep.dx', '1', leaf], 0).stdout, 'i32/T\n')
  for (const [name, open, close, flag] of [
    ['left.dx', '(if flag ', ' 0)', 'true'],
    ['right.dx', '(if flag 0 ', ')', 'false'],
  ]) {
    const head = '(fn deep [(flag bool/T) (leaf i32/T)] i32/T '
    const start = head + open.repeat(1024)
    write(name, start + 'leaf' + close.repeat(1024) + ')\n' +
      `(fn main [] unit/T (if (= (deep ${flag} 42) 42) () (trap)))`)
    invoke('run', [name], 0)
    const position = [name, '1', String(start.length + 1)]
    assert.equal(invoke('type', position, 0).stdout, 'i32/T\n')
    assert.equal(invoke('definition', position, 0).stdout, join(script, name) + ':1:' + (head.indexOf('leaf') + 1) + '\n')
  }
  const prefix = '(fn shadow [(x bool/T)] i32/T ' + '(let/* [(y x) ((x _) (do () () '.repeat(1024)
  const local = '(let x 42 x)'
  const body = prefix + local + '))] (let z x z))'.repeat(1024) + ')'
  write('bindings.dx', body + '\n(fn main [] unit/T (if (= (shadow true) 42) () (trap)))')
  invoke('run', ['bindings.dx'], 0)
  const use = String(prefix.length + local.lastIndexOf('x') + 1)
  const binder = prefix.length + local.indexOf('x') + 1
  assert.equal(invoke('type', ['bindings.dx', '1', use], 0).stdout, 'i32/T\n')
  assert.equal(invoke('definition', ['bindings.dx', '1', use], 0).stdout, join(script, 'bindings.dx') + ':1:' + binder + '\n')
  const writes = '(fn writes [(cell Cell)] unit/T ' + '(set cell value '.repeat(4000) + '()' + ')'.repeat(4000) + ')'
  const generic = '(fn wrap [(n i32/T)] i32/T ' + '(keep '.repeat(4000) + 'n' + ')'.repeat(4000) + ')'
  const exit = generic.replace('wrap', 'stop').replace('n)', '(as i32/T (return n)))')
  write('nested.dx', ['(struct Cell [(mut value unit/T)])', '(fn (keep A) [(x A)] A x)', writes, generic, exit].join('\n'))
  assert.equal(invoke('type', ['nested.dx', '3', String(writes.lastIndexOf('value') + 1)], 0).stdout, 'unit/T\n')
  assert.equal(invoke('type', ['nested.dx', '4', String(generic.lastIndexOf('n') + 1)], 0).stdout, 'i32/T\n')
  assert.match(invoke('definition', ['nested.dx', '5', String(exit.lastIndexOf('keep') + 1)], 0).stdout, /nested\.dx:2:6\n$/)
  write('expression.dx', '(import local) (+ (local/code) 25)')
  invoke('check', ['expression.dx'], 0)
  write('math.dx', '(fn + [(x i32/T) (y i32/T)] i32/T (i32/+ x y)) (fn get [] i32/T 40)')
  write('operator.dx', '(import math :as m) (m/+ (m/get) 2)')
  invoke('check', ['operator.dx'], 0)
  write('bad-type.dx', '(struct (a/S A) [(value A)])')
  write('uses-type.dx', '(import bad-type)')
  assert.match(invoke('check', ['uses-type.dx'], 1).stderr, /bad-type\.dx:1:10: invalid declaration name 'a\/S'/)
  write('reserved.dx', '(fn main [] unit/T ())\n(fn/private (if A) [(x A)] A x)')
  for (const mode of ['check', 'build']) {
    assert.match(invoke(mode, ['reserved.dx'], 1).stderr, /reserved\.dx:2:14: invalid declaration name 'if'/)
  }
  write('mixed.dx', '(fn main [] unit/T ()) 42')
  assert.match(invoke('check', ['mixed.dx'], 1).stderr, /expected a declaration/)
  assert.equal(invoke('check', ['main.dx'], 0).stdout, '')
  invoke('build', ['main.dx'], 0)
  assert.ok(WebAssembly.validate(readFileSync(join(script, 'main.wasm'))))
  assert.equal(invoke('run', ['main.dx', '--two words'], 17).stdout, '--two words\nstream\n')
  write('typo.dx', '(fn n [] i32/T\r\n  (let amount 42 (do "🙂 amout" amout)))')
  write('consumer.dx', '(import typo) (fn answer [] i32/T (typo/n))')
  assert.match(invoke('check', ['consumer.dx'], 1).stderr.trim(),
    /typo\.dx:2:32: unbound name 'amout'\. Did you mean 'amount'\?$/)
  write('shape.dx', '(struct (Box A) [(mut count A) (court A)])')
  write('writer.dx', '(import shape :as s)\n(fn n [(box (s/Box i32/T))] unit/T\n  (set box coust 42))')
  write('caller.dx', '(import writer) (fn answer [] unit/T (writer/n))')
  assert.match(invoke('check', ['caller.dx'], 1).stderr.trim(),
    /writer\.dx:3:12: record '\(s\/Box i32\/T\)' has no field 'coust'\. Did you mean 'count'\?$/)
  write('checks.dx', '(fn main [] unit/T ())\n(test "bad" missing)')
  const diagnostic = invoke('check', ['checks.dx'], 1).stderr.trim()
  assert.match(diagnostic, /checks\.dx:2:13: unbound name 'missing'/)
  const session = spawnSync(launcher, ['check', '--compiler', command, '--stdio', 'checks.dx'],
    {cwd: script, input: 'check\ncheck\n', encoding: 'utf8'})
  assert.equal(session.status, 0, session.stderr)
  assert.deepEqual(session.stdout.trim().split('\n').map(line => JSON.parse(line)),
    [{ok: false, diagnostic}, {ok: false, diagnostic}])
  invoke('build', ['checks.dx'], 0)
  write('seed.test.dx', '(import checks)\n(fn id [(x i32/T)] i32/T x)\n(test "seed" [n] (= (id n) n))')
  invoke('check', ['seed.test.dx'], 0)
  assert.equal(invoke('type', ['seed.test.dx', '3', '22'], 0).stdout, '(-> i32/T i32/T)\n')
  assert.match(invoke('definition', ['seed.test.dx', '3', '25'], 0).stdout, /seed\.test\.dx:3:15\n$/)
  for (const [file, test, error] of [
    ['wrong-type.dx', '(test "type" 42)', /test expects bool\/T/],
    ['duplicate.dx', '(test "both" true) (test "both" false)', /duplicate test/],
    ['bad-seed.dx', '(test "seed" [a b] true)', /expected .*seed/],
  ]) {
    write(file, test)
    assert.match(invoke('check', [file], 1).stderr, error)
  }
  write('bad.dx', '(fn main [] unit/T missing)')
  for (const mode of ['check', 'build', 'run']) {
    const result = invoke(mode, ['bad.dx'], 1)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /bad\.dx:1:.*missing/)
  }
  for (const output of ['main.dx', command, '.']) invoke('build', ['main.dx', '-o', output], 2)
  invoke('build', ['main.dx', '--format', 'wat'], 0)
  assert.equal(invoke('run', ['--source-map', 'main.dx', 'mapped'], 17).stdout, 'mapped\nstream\n')
  write('timer.dx', '(import std/clock) (fn main [] unit/T (do (clock/now) ()))')
  assert.match(invoke('run', ['timer.dx'], 1).stderr, /requires --allow-clock/)
}

function checkSuites(command, cwd) {
  const launcher = fileURLToPath(new URL('../dx', import.meta.url))
  function compare(args, status, dir = process.cwd()) {
    const options = {cwd: dir, encoding: 'utf8'}
    const reference = spawnSync(launcher, ['test', ...args], options)
    const actual = spawnSync(launcher, ['test', '--compiler', command, ...args], options)
    assert.equal(reference.status, status, reference.stderr)
    assert.equal(actual.status, status, actual.stderr)
    assert.equal(actual.stdout, reference.stdout)
    assert.equal(actual.stderr, reference.stderr)
    return actual.stderr
  }
  // Exercise the same recursive discovery as a regular checkout, including newly added suites.
  compare(['--list'], 0)
  compare(['--jobs', '2', '--seed', '-2', '--cases', '5'], 0)
  writeFileSync(join(cwd, 'helper.dx'), '(fn ok [] bool/T true) (test "imported" false)', {flag: 'wx'})
  writeFileSync(join(cwd, 'suite.dx'), `(import helper)
(memory scratch 1)
(global (mut visits) i32/T 0)
(fn/private fresh [] bool/T
  (let n (memory/load-i32 scratch 0)
    (do
      (memory/store-i32 scratch 0 1)
      (global/set visits (+ (global/get visits) 1))
      (and (= n 0) (= (global/get visits) 1)))))
(test "isolated" (and (fresh) (helper/ok)))
(test "fresh cases" [seed] (fresh))
(test "false 🙂" false)
(test "replay" [n]
  (! (= n 2)))`.replaceAll('\n', '\r\n'), {flag: 'wx'})
  compare(['--list', '--jobs', '1', 'suite.dx'], 0, cwd)
  writeFileSync(join(cwd, 'list-invalid.dx'), '(test "wanted" true)\n(test "other" 42)', {flag: 'wx'})
  compare(['--list', '--filter', 'wanted', 'list-invalid.dx'], 1, cwd)
  compare(['--cases', '4', 'suite.dx'], 1, cwd)
  compare(['--filter', 'fresh', 'suite.dx'], 0, cwd)
  compare(['--seed', '2', '--cases', '1', '--filter', 'replay', 'suite.dx'], 1, cwd)
  mkdirSync(join(cwd, 'guide'))
  writeFileSync(join(cwd, 'guide/helper.dx'), '(fn ok [] bool/T true)', {flag: 'wx'})
  const guide = 'guide/examples.md'
  writeFileSync(join(cwd, guide), [
    '~~~dx', '(import missing)', '; (test "ignored" false)', '(unfinished', '~~~',
    '~~~dx', '(import helper)', '(test "same" (helper/ok))', '~~~',
    '~~~dx', '(test "same" [seed]', '  (= seed 0))', '~~~',
  ].join('\r\n'), {flag: 'wx'})
  compare(['--list', guide], 0, cwd)
  compare(['--cases', '2', guide], 1, cwd)
  writeFileSync(join(cwd, 'numbers.dx'), `
(test "wide" (let n (i64/literal "8") (i64/= n (i64/literal "2"))))
(test "single" (f32/= (f32/literal "1.25") (f32/literal "4.5")))
(test "double" (do () (f64/= (f64/literal 1.25) (f64/literal 4.5))))
`, {flag: 'wx'})
  compare(['numbers.dx'], 1, cwd)
  writeFileSync(join(cwd, 'text.test.dx'), '(import std/text) (test "std" (text/= "a" "a"))', {flag: 'wx'})
  compare(['text.test.dx'], 0, cwd)
  writeFileSync(join(cwd, 'difference.dx'), `(import std/text)
(global (mut visits) i32/T 0)
(fn/private once [(index i32/T) (value text/T)] text/T
  (if (= (global/get visits) index)
    (do (global/set visits (+ index 1)) value)
    (trap)))
(test "order" (let prefix "a" (text/= (once 0 prefix) (once 1 "ab"))))
(test "scalar" (do () (text/= "hi🙂" "hi🙃")))
(test "empty" (text/= "" "a"))
(test "numeric" (= 4 5))
(test "mixed pass" (text/= "same" "same"))
`, {flag: 'wx'})
  const differences = compare(['difference.dx'], 1, cwd)
  assert.match(differences, /expected: "ab"\n    actual: "a"\n  first difference at UTF-16 offset 1/)
  assert.match(differences, /expected: "hi🙃"\n    actual: "hi🙂"\n  first difference at UTF-16 offset 2/)
  assert.match(differences, /expected: "a"\n    actual: ""\n  first difference at UTF-16 offset 0/)
  writeFileSync(join(cwd, 'equality.dx'), `(import std/equal :as e)
(import std/text :as t)
(struct Key [(id i32/T)])
(struct Hidden [(n i32/T)] :derive [e/Eq])
(struct Point [(x i32/T)] :derive [e/Eq t/Display])
(global (mut step) i32/T 0)
(fn visit [(n i32/T)] unit/T
  (if (= n (global/get step)) (global/set step (+ n 1)) (trap)))
(fn make [(n i32/T)] Key (do (visit n) (new Key n)))
(fn compare [(a Key) (b Key)] bool/T
  (do (visit 2) (= (get a id) (get b id))))
(fn show [(k Key)] text/T
  (do (visit (+ 3 (get k id))) "key"))
(impl e/Eq Key (equal compare))
(impl t/Display Key (display show))
(fn same [(a i32/T) (b i32/T)] bool/T false)
(test "integer" (e/same 4 8))
(test "wide" (e/same (i64/literal "5000000000") (i64/literal "3")))
(test "boolean" (e/same true false))
(test "text" (e/same "a" "b"))
(test "derived" (e/same (new Point 4) (new Point 8)))
(test "array" (e/same (array/literal _ 1 2) (array/literal _ 3)))
(test "effects" (e/same (make 0) (make 1)))
(test "pass" (do (make 0) (make 1) (e/same (new Key 1) (new Key 1))))
(test "hidden" (e/same (new Hidden 1) (new Hidden 2)))
(test "no bound" (e/same (array/literal _ (new Hidden 1)) (array/literal _ (new Hidden 2))))
(test "local" (same 1 2))
(fn value [(n i32/T)] i32/T (do (visit n) n))
(test "reversed" (e/same :right (value 0) :left (value 1)))
`, {flag: 'wx'})
  const equality = compare(['equality.dx'], 1, cwd)
  assert.match(equality, /expected: false\n    actual: true/)
  assert.match(equality, /expected: 3\n    actual: 5000000000/)
  assert.match(equality, /expected: 0\n    actual: 1/)
  assert.ok(equality.includes('expected: "(Point {x 8})"'))
  assert.ok(equality.includes('actual: "[1 2]"'))
  assert.ok(equality.includes('both values display as "key"'))
  assert.doesNotMatch(equality, /unreachable|FAIL pass/)
  assert.equal(equality.match(/expected:/g).length, 7)
  const guides = '.claude/skills/dx/references'
  compare(['README.md', ...readdirSync(guides).filter(name => name.endsWith('.md')).map(name => join(guides, name))], 0)
  const compile = input => spawnSync('wasmtime', [...features, command, 'tests'], {input, timeout: 10000})
  // Retrying a nested body without new evidence doubles the work at each level.
  let nested = '(array/literal _)'
  for (let i = 0; i < 24; i++) {
    nested = `(if true (lambda [(x i32/T)] ${nested}) (lambda [y] (array/literal _)))`
  }
  const empty = compile('(fn unused [] bool/T true)')
  assert.equal(empty.status, 0, empty.stderr.toString())
  assert.deepEqual(WebAssembly.Module.exports(new WebAssembly.Module(empty.stdout)), [])
  for (const [source, diagnostic] of [
    ['(test "dup" true)\n(test "dup" false)', /2:2: duplicate test 'dup'/],
    ['(test "bad" 1)', /1:13: test expects bool\/T/],
    ['(test "bad" [a b] true)', /expected .*seed/],
    [`(test "nested" (let make ${nested} true))`, /cannot infer array element type/],
    ['(test "   " true)', /expected .*boolean-expression/],
  ]) {
    const result = compile(source)
    assert.ifError(result.error)
    assert.equal(result.status, 1)
    assert.equal(result.stdout.length, 0)
    assert.match(result.stderr.toString(), diagnostic)
  }
}

const bootstrap = createCompilerSession(readFile)
const diagnostics = []
for (const invalid of [
  '(fn answer [] i32/T false)',
  '(fn answer [] i32/T (+ 1 nope))',
  '(fn answer [] i32/T 1]',
  '(fn answer [] i32/T\r\n  (let amount 42 (do "🙂 amout" amout)))',
  '(fn answer [(a𐐀b i32/T)] i32/T a🙂b)',
  '(fn answer [(count i32/T) (court i32/T)] i32/T coust)',
  '(fn answer [] i32/T (do (let count 1 count) cont))',
  '(fn answer [] i32/T (let/* [(total 1) (count ttoal)] count))',
  '(fn answer [(count i32/T)] (-> i32/T) (lambda [] cont))',
  '(fn answer [(count i32/T)] (-> i32/T i32/T) (lambda [count] cont))',
  '(fn answer [(count (-> i32/T))] (-> i32/T i32/T) (lambda [count] (cont)))',
  '(fn answer [(count (FnRef i32/T))] i32/T (cont))',
  '(fn answer [(count (-> i32/T))] i32/T ((cont)))',
  '(fn answer [(count (-> i32/T))] i32/T ((cont i32/T)))',
  '(fn (id A) [(x A)] A x) (fn answer [] i32/T (let identity id ((identty i32/T) 42)))',
  '(fn answer [(count i32/T)] i32/T (apply cont))',
  '; 🙂\n(fn answer [] i32/T false)',
]) {
  assert.throws(() => bootstrap.compile(invalid, '{}'), diagnostic => {
    diagnostics.push([invalid, diagnostic.message])
    return true
  })
}

const tool = 'tools/json-sexp.dx'
const conversion = readFile(tool)
const cases = [
  [readFile('tests/scanner-corpus.json'), 0],
  // Split a four-byte scalar across the command's 4096-byte read boundary.
  ['"' + 'a'.repeat(4094) + '🙂"', 0],
  ['{"x":1.00,"x":[false,null,"🙂",9007199254740993]}', 0],
  ['["🙂",]', 1],
  ['{"x":'.repeat(66) + '0' + '}'.repeat(66), 1],
].map(([input, status]) => {
  const result = spawnSync('./dx', ['run', tool], {input, encoding: 'utf8'})
  assert.equal(result.status, status, result.stderr)
  assert.equal(status ? result.stdout : result.stderr, '')
  return {input, status, output: status ? result.stderr : result.stdout}
})

const scanner = {'tools/search.dx': readFile('tools/search.dx'), 'tools/repository.dx': readFile('tools/repository.dx')}
const term = 'memory/'
const hits = execFileSync('./dx', ['search', term, 'tools/search.dx'], {encoding: 'utf8'})
const cwd = mkdtempSync(join(tmpdir(), 'dx seed '))
try {
  const command = await timed('rebuild', () => rebuildCommand(cwd))
  await checkPhases({
    traits: phase('traits', 'tests/commands.sh', '--compiler', command, 'derived-traits', 'packed-view'),
    runtime: phase('runtime', 'tests/run-wasm.sh', '--compiler', command, '--cross'),
    scripts: () => timed('scripts', () => checkScripts(command, cwd)),
    launcher: phase('launcher', 'tests/commands.sh', '--compiler', command, 'local-compiler', 'launcher',
      'build-session', 'source-map', 'arithmetic-map', 'search', 'search-cache', 'select', 'git-graph', 'git-libraries'),
    compare: phase('compare', 'tests/commands.sh', '--compare', command),
  }, parallel)
  await timed('suites', () => checkSuites(command, cwd))
  const {seed, sources, standardLibrary} = await timed('prepare', () => prepare(command, cwd))
  const sessionStart = performance.now()
  const input = {sources, standardLibrary, diagnostics, conversion, cases, scanner, term, hits}
  writeFileSync(join(cwd, 'input.json'), JSON.stringify(input), {flag: 'wx'})
  const check = fileURLToPath(new URL('./self-host-check.mjs', import.meta.url))
  execFileSync(process.execPath, [check, command], {cwd, env: {PATH: ''}, stdio: 'inherit'})
  function buildTool(path, name) {
    const bytes = execFileSync('wasmtime', [...features, '--dir', '.', command, '--std', '--entry', path, 'build'])
    writeFileSync(join(cwd, name), bytes, {flag: 'wx'})
  }
  buildTool('tools/find-files.dx', 'find.wasm')
  mkdirSync(join(cwd, 'tree', 'sub'), {recursive: true})
  for (const file of ['one.dx', 'sub/two.dx', 'other.txt', '.hidden.dx']) {
    writeFileSync(join(cwd, 'tree', file), '', {flag: 'wx'})
  }
  const listed = execFileSync('wasmtime', [...features, '--dir', '.', 'find.wasm', '--suffix', '.dx', 'tree'],
    {cwd, encoding: 'utf8'})
  assert.equal(listed, 'tree/one.dx\ntree/sub/two.dx\n')
  const report = 'tools/test-report.dx'
  buildTool(report, 'report.wasm')
  for (const args of [['list'], ['list', '-fnames', 'protocols'], ['show', 'csv'], ['show', 'missing']]) {
    const expected = spawnSync('./dx', ['run', report, ...args], {encoding: 'utf8'})
    const actual = spawnSync('wasmtime', [...features, 'report.wasm', ...args], {cwd, encoding: 'utf8'})
    assert.equal(expected.status, args.includes('missing') ? 2 : 0, expected.stderr)
    assert.equal(actual.status, expected.status, actual.stderr)
    assert.equal(actual.stdout, expected.stdout)
    assert.equal(actual.stderr, expected.stderr)
  }
  const checked = new Set()
  function buildExample(name) {
    const path = `app/${name}.dx`
    buildTool(path, name + '.wasm')
    assert.ok(WebAssembly.validate(readFileSync(join(cwd, name + '.wasm'))), path)
    checked.add(name)
    return path
  }
  for (const [name, calls] of [
    ['measure', [
      [['-u', 'bytes', '🙂'], 0], [['--unit=utf16', '🙂'], 0], [['--help'], 0],
      [['--dx-complete', '--unit='], 0], [['--unit=wrong', 'x'], 2],
    ]],
    ['greet', [[[], 0], [['-lLfr'], 0], [['--language=es'], 2]]],
    ['scale', [
      [['-v', '0.1', '-v', '2'], 0], [['--factor=-1.5', '--value=2'], 0], [['-v', 'bad'], 2],
    ]],
    ['in-range', [
      [['--min=0.5', '--max=2'], 0, '0.25\n0.5\n1.5\n2\n2.1\n'],
      [['--min=1'], 1, '2\ninvalid\n'], [['--min=2', '--max=1'], 2],
    ]],
    ['json-total', [
      [[], 0, '{"payments":[{"paid":true,"cents":17},{"paid":false,"cents":9}]}\n'],
      [[], 1, '{"payments":[]}\n{"payments":[{}]}\n'], [[], 1, '{\n'],
    ]],
  ]) {
    const path = buildExample(name)
    for (const [args, status, input = ''] of calls) {
      const expected = spawnSync('./dx', ['run', path, ...args], {input})
      const actual = spawnSync('wasmtime', [...features, name + '.wasm', ...args], {cwd, input})
      assert.equal(expected.status, status, expected.stderr.toString())
      assert.equal(actual.status, status, actual.stderr.toString())
      assert.deepEqual(actual.stdout, expected.stdout)
      assert.deepEqual(actual.stderr, expected.stderr)
    }
  }
  // Use identical deterministic hosts without granting access to a real clock or child process.
  const time = buildExample('time')
  execFileSync('./dx', ['build', time, '-o', join(cwd, 'reference.wasm')])
  writeFileSync(join(cwd, 'clock.wat'), `(module (global $tick (mut i64) (i64.const 0))
    (func (export "now") (result i64)
      (global.set $tick (i64.add (global.get $tick) (i64.const 2500000)))
      (global.get $tick)))`, {flag: 'wx'})
  writeFileSync(join(cwd, 'process.wat'),
    '(module (func (export "run") (param i32 i32) (result i32) (i32.const 0)))', {flag: 'wx'})
  for (const [limit, status] of [['1ms', 1], ['3ms', 0]]) {
    for (const file of ['reference.wasm', 'time.wasm']) {
      const result = spawnSync('wasmtime', ['run', ...features,
        '--preload', 'wasi:clocks/monotonic-clock@0.2.0=clock.wat', '--preload', 'dx_process_v1=process.wat',
        file, '--max', limit, '/example'], {cwd, encoding: 'utf8'})
      assert.equal(result.status, status, result.stderr)
      assert.equal(result.stdout, '')
      assert.equal(result.stderr, '2.5 ms\n' + (status ? 'time: exceeded 1 ms\n' : ''))
    }
  }
  function exampleModule(name) {
    const output = join(cwd, name + '.wasm')
    execFileSync('./dx', ['build', '--compiler', command, '--module', 'app/' + name + '.dx', '-o', output])
    checked.add(name)
    return new WebAssembly.Module(readFileSync(output))
  }
  const plugin = exampleModule('extension')
  assert.deepEqual(WebAssembly.Module.imports(plugin), [])
  const {memory, transform} = new WebAssembly.Instance(plugin).exports
  const data = new Uint8Array(memory.buffer)
  assert.equal(data.length, 65536)
  assert.equal(transform(-1), -1)
  assert.equal(transform(data.length + 1), -1)
  data[0] = 0xff
  assert.equal(transform(1), -2)
  data.set(Buffer.from('a->b'))
  assert.equal(Buffer.from(data.slice(0, transform(4))).toString(), 'a→b')
  if (destination) {
    exampleModule('compression')
    for (const file of readdirSync('app')) {
      if (file.endsWith('.dx') && !checked.has(file.slice(0, -3))) buildExample(file.slice(0, -3))
    }
    // An imported standard module checks only reachable bodies.
    // Check each entry directly to cover private helpers and its own namespace.
    const modules = readdirSync('std').filter(file => file.endsWith('.dx'))
    for (const file of modules) {
      execFileSync('./dx', ['check', '--compiler', command, join('std', file)])
    }
    console.log(`Validated ${checked.size} examples and ${modules.length} standard modules with the release compiler`)
  }
  const locate = 'tools/locate.dx'
  buildTool(locate, 'locate.wasm')
  for (const [input, status] of [
    ['{"version":3,"sources":["a🙂.dx"],"mappings":"AAAA"}', 0],
    ['{"version":3,"sources":[17],"mappings":"AAAA"}', 1],
    ['{"version":3,"sources":[]}', 1],
    ['{"version":2147483648}', 1],
    ['[]', 1],
    ['{', 1],
  ]) {
    const options = {input, encoding: 'utf8'}
    const expected = spawnSync('./dx', ['run', locate, '0', '0x2'], options)
    const actual = spawnSync('wasmtime', [...features, 'locate.wasm', '0', '0x2'], {...options, cwd})
    assert.equal(expected.status, status, expected.stderr)
    assert.equal(actual.status, status, actual.stderr)
    assert.equal(actual.stdout, expected.stdout)
    assert.equal(actual.stderr, expected.stderr)
  }
  buildTool(tool, 'command.wasm')
  for (const {input, output, status} of cases) {
    const cli = spawnSync('wasmtime', [...features, 'command.wasm'], {cwd, input, encoding: 'utf8'})
    assert.equal(cli.status, status, cli.stderr)
    assert.equal(cli.stdout, status ? '' : output)
    assert.equal(cli.stderr, status ? output : '')
    const result = spawnSync('wasmtime', ['-W', 'gc=y,function-references=y,tail-call=y',
      '--invoke', 'main', 'json.wasm'], {cwd, input, encoding: 'utf8'})
    assert.equal(result.status, status, result.stderr)
    // Wasmtime prints the unit result on normal return and nothing on proc_exit.
    assert.equal(result.stdout, status ? '' : output + '0\n')
    if (status) assert.equal(result.stderr, output)
  }
  reportTime('sessions', sessionStart)
  if (destination) writeFileSync(destination, readFileSync(command), {flag: 'wx'})
  console.log(`dX rebuilt its compile entry twice byte for byte (${seed.length} bytes) and passed session checks`)
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
