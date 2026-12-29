import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {evaluateScalar} from '../tools/compile-evaluator.mjs'
import {createCompiler} from '../tools/in-memory.mjs'

const entry = 'app.dx'
const fib = '(fn fib [(n i32/T)] i32/T (if (< n 2) n (+ (fib (- n 1)) (fib (- n 2)))))\n'
const source = fib + '(export/fn answer [] i32/T (compile (fib 20)))'
const files = {[entry]: source}

function execute(result) {
  assert.ifError(result.error)
  return new WebAssembly.Instance(new WebAssembly.Module(result.bytes)).exports
}

// The adapter works on an empty PATH, but its opted-in evaluator needs Wasmtime.
checkCompileExpressions(new WebAssembly.Module(readFileSync(process.argv[2])))
console.log('In-memory compile-time values passed snapshot, recovery and isolation checks')

function checkCompileExpressions(module) {
  const plain = createCompiler(module)
  const literal = plain.compile({[entry]: '(export/fn answer [] i32/T 6765)'}, entry)
  assert.equal(execute(literal).answer(), 6765)
  assert.equal(plain.compile(files, entry).error, 'app.dx:2:29: compile requires a build-time evaluator')

  const requests = []
  function run(kind, bytes, request) {
    const guest = new WebAssembly.Module(bytes)
    requests.push({kind, request, frozen: Object.isFrozen(request), imports: WebAssembly.Module.imports(guest),
      exports: WebAssembly.Module.exports(guest)})
    const reply = evaluateScalar(kind, bytes)
    bytes.fill(0)
    return reply
  }
  const compiler = createCompiler(module, undefined, {evaluateScalar: run})
  const original = compiler.snapshot(files)
  assert.deepEqual(original.check(entry), {ok: true})
  assert.deepEqual(original.definitionAtOffset(entry, source.indexOf('fib 20')), {ok: true, definition: 'app.dx:1:5'})
  assert.deepEqual(original.effects(entry, 'answer'), {ok: true, effects: '(effects)'})
  assert.equal(requests.length, 0)
  assert.deepEqual(original.compile(entry), literal)
  assert.equal(requests.length, 1)
  const {id, snapshot} = requests[0].request
  assert.match(id, /^[0-9a-f]{64}$/)
  assert.match(snapshot, /^[0-9a-f]{64}$/)
  assert.deepEqual(requests[0], {
    kind: 'i32', request: {id, snapshot, kind: 'i32', path: entry, line: 2, column: 29},
    frozen: true, imports: [], exports: [{kind: 'function', name: 'value'}],
  })
  assert.deepEqual(original.compile(entry, 'answer'), literal)
  assert.deepEqual(requests[1], requests[0])

  const changed = text => original.withChanges(entry, [{text}])
  const edit = changed(source.replace('fib 20', 'fib 19'))
  assert.equal(execute(edit.compile(entry)).answer(), 4181)
  assert.notEqual(requests.at(-1).request.id, id)
  assert.notEqual(requests.at(-1).request.snapshot, snapshot)
  for (const [expr, message] of [['(i32/div 1 0)', 'expression trapped'], ['(spin)', 'fuel exhausted']]) {
    const bad = changed('(fn spin [] i32/T (spin))\n(export/fn answer [] i32/T (compile ' + expr + '))')
    const before = requests.length
    assert.deepEqual(bad.check(entry), {ok: true})
    assert.equal(requests.length, before)
    assert.equal(bad.compile(entry).error, 'app.dx:2:29: compile-time ' + message)
    assert.deepEqual(original.compile(entry), literal)
    assert.deepEqual(requests.at(-1), requests[0])
  }

  const guarded = changed(fib + '(export/fn answer [] i32/T (if (return 3) (compile (fib 20)) 4))')
  const guardedSite = fib.length + '(export/fn answer [] i32/T (if (return 3) (compile ('.length
  const before = requests.length
  assert.deepEqual(guarded.definitionAtOffset(entry, guardedSite), {ok: true, definition: 'app.dx:1:5'})
  assert.equal(requests.length, before)
  assert.equal(execute(guarded.compile(entry)).answer(), 3)
  assert.equal(requests.length, before + 1)
  const dead = changed('(export/fn answer [] i32/T (let n (return 3) (compile (i32/div 1 0))))')
  assert.deepEqual(dead.check(entry), {ok: true})
  assert.match(dead.compile(entry).error, /^app\.dx:1:\d+: compile-time expression trapped$/)

  const bounds = changed([
    '(export/fn lo [] i64/T (compile (i64/literal "-9223372036854775808")))',
    '(export/fn hi [] i64/T (compile (i64/literal "9223372036854775807")))',
    '(export/fn yes [] bool/T (compile (i64/< (lo) (hi))))',
    '(export/fn no [] bool/T (compile (! (yes))))',
  ].join('\n'))
  const {lo, hi, yes, no} = execute(bounds.compile(entry))
  assert.deepEqual([lo(), hi(), yes(), no()], [-9223372036854775808n, 9223372036854775807n, 1, 0])
  const last = requests.slice(-4)
  assert.deepEqual(last.map(r => r.kind), ['i64', 'i64', 'bool', 'bool'])
  assert.equal(new Set(last.map(r => r.request.id)).size, 4)
  assert.equal(new Set(last.map(r => r.request.snapshot)).size, 1)

  // A later independent failure must not jump ahead of a dependent one.
  const ordered = changed('(export/fn answer [] i32/T (compile (i32/div 1 (compile 0))))\n' +
    '(export/fn later [] i32/T (compile (i32/div 1 0)))')
  const offset = requests.length
  assert.equal(ordered.compile(entry).error, 'app.dx:1:29: compile-time expression trapped')
  assert.deepEqual(requests.slice(offset).map(item => item.request.line), [1, 1])

  // An element segment sees the final scalar even when its aggregate was checked before evaluation.
  const flags = [
    '(export/struct Box [(ok bool/T)])',
    '(fn ready [] bool/T true)',
    '(global flag bool/T (compile (ready)))',
    '(export/global copy bool/T (global/get flag))',
    '(export/table rows Box 1 :init (new Box false))',
    '(elements rows 0 [(new Box (global/get copy))])',
    '(export/fn answer [] bool/T (get (table/get rows 0) ok))',
  ].join('\n')
  const cells = changed(flags)
  const prior = requests.length
  assert.deepEqual(cells.check(entry), {ok: true})
  assert.deepEqual(cells.definitionAtOffset(entry, flags.indexOf('ready)))')), {ok: true, definition: 'app.dx:2:5'})
  assert.equal(requests.length, prior)
  const enabled = plain.compile({[entry]: flags.replace('(compile (ready))', 'true')}, entry)
  assert.deepEqual(cells.compile(entry), enabled)
  assert.equal(execute(enabled).answer(), 1)
  const disabled = cells.withChanges(entry, [{text: flags.replace('true', 'false')}])
  assert.equal(execute(disabled.compile(entry)).answer(), 0)
  assert.deepEqual(cells.compile(entry), enabled)

  const unused = changed('(global unused i32/T (compile (i32/div 1 0)))\n(export/fn answer [] i32/T 42)')
  assert.deepEqual(unused.check(entry), {ok: true})
  assert.equal(unused.compile(entry, 'answer').error, 'app.dx:1:23: compile-time expression trapped')

  // A runtime initializer stays in the output but cannot run in the evaluation module.
  const start = changed('(fn reset [] unit/T (trap)) (start reset)\n' + source)
  const staged = start.compile(entry)
  assert.ifError(staged.error)
  assert.throws(() => execute(staged), WebAssembly.RuntimeError)
  const command = '(fn main [] unit/T (if (compile true) () (trap)))'
  assert.deepEqual(changed(command).buildCommand(entry),
    plain.buildCommand({[entry]: command.replace('(compile true)', 'true')}, entry))

  // The answer depends on the imported source and a retained snapshot still has its original units.
  const label = '(import dep) (export/type Label text/T)\n' +
    '(global title Label (compile (dep/title)))\n' +
    '(export/fn last [] i32/T (u16-array/get (ref/cast u16-array/T (global/get title)) 127))'
  const title = unit => '(export/fn title [] text/T (ref/cast text/T (u16-array/repeat ' + unit + ' 128)))'
  const labels = compiler.snapshot({[entry]: label, 'dep.dx': title(65535)})
  const earlier = requests.length
  assert.deepEqual(labels.check(entry), {ok: true})
  assert.equal(requests.length, earlier)
  assert.equal(execute(labels.compile(entry)).last(), 65535)
  assert.equal(requests.at(-1).kind, 'text')
  const updated = labels.withChanges('dep.dx', [{text: title(55296)}])
  assert.equal(execute(updated.compile(entry)).last(), 55296)
  assert.notEqual(requests.at(-1).request.id, requests[earlier].request.id)
  assert.equal(execute(labels.compile(entry)).last(), 65535)
  assert.deepEqual(requests.at(-1), requests[earlier])

  // Repeating the same build must start a new exchange, even when the host previously succeeded.
  let reply
  const custom = createCompiler(module, undefined, {evaluateScalar() { return reply() }}).snapshot(files)
  const build = () => custom.compile(entry)
  for (const value of ['-0', '001', '2147483648', '\uD800', '1'.repeat(1025), 7, 1n, null]) {
    reply = () => ({value})
    assert.equal(build().error, 'app.dx:2:29: invalid compile-time result')
  }
  const fromText = custom.withChanges(entry, [{text: '(export/fn answer [] text/T (compile "a"))'}])
  for (const value of ['97', '[097]', '[65536]', '[97,]', JSON.stringify(Array(129).fill(0))]) {
    reply = () => ({value})
    assert.match(fromText.compile(entry).error, /^app\.dx:1:\d+: invalid compile-time result$/)
  }
  reply = () => ({value: '[97]'})
  assert.deepEqual(fromText.compile(entry), plain.compile({[entry]: '(export/fn answer [] text/T "a")'}, entry))
  reply = () => { throw new Error('host error') }
  assert.equal(build().error, 'app.dx:2:29: compile-time evaluator failed')
  reply = () => ({error: 'evaluation cancelled'})
  assert.equal(build().error, 'app.dx:2:29: evaluation cancelled')
  for (const answer of [17, 42]) {
    reply = () => ({value: String(answer)})
    assert.equal(execute(build()).answer(), answer)
  }
}
