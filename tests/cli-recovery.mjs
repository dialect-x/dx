import assert from 'node:assert/strict'
import {recoveryFixtures, checkFloatRecovery} from './recovery-fixtures.mjs'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {moduleCompiler} from './fixture.mjs'

const compiler = process.argv[3]
const root = resolve(process.argv[2], 'source project')
const compile = moduleCompiler(root, compiler, {precompile: true})
function file(name, source) {
  const path = join(root, name)
  mkdirSync(dirname(path), {recursive: true})
  writeFileSync(path, source)
  return path
}

mkdirSync(root, {recursive: true})
const binaryPath = join(root, 'out.wasm')
execFileSync('bash', [fileURLToPath(new URL('./commands/recover-format.sh', import.meta.url)), '--compiler', compiler])
const {reverse, recoveredModules, checkContinuations} = recoveryFixtures(root, compiler, compile)

checkContinuations()
// A callback reference from a mixed group to an earlier group still prevents recovery.
const opaqueRecord = `(type $prior (func))
  (rec (type (array (ref null $prior))) (type $open (sub (func))))
  (type $root (sub (struct))) (type $opaque (sub final $root (struct (field (ref null $open)))))`
checkFloatRecovery(root, recoveredModules, compile)

// The protected body and every legacy handler share a result label.
const legacyTry = `(module
  (import "host" "word" (tag $word (param i32)))
  (import "host" "pair" (tag $pair (param i32 i64)))
  (import "host" "act" (func $act))
  (func (export "choose") (param i32) (result i32)
    block (result i32)
      i32.const 40 i32.const 2
      try (param i32 i32) (result i32)
        call $act i32.add
      catch $word
        local.get 0 br_if 1 i32.const 1 i32.add
      catch $pair
        i32.wrap_i64 i32.add br 0
      catch_all
        i32.const 7
      end
      i32.const 3 i32.add
    end)
  (func (export "nested") (result i32) (local $saved i32)
    try (result i32)
      i32.const 40 throw $word
    catch $word
      local.set $saved
      try (result i32)
        i32.const 2 throw $word
      catch $word
        local.get $saved i32.add
      end
    end)
  (func (export "escape") (result i32)
    try (result i32)
      try (result i32)
        i32.const 41 throw $word
      catch $word
        i32.const 1 i32.add throw $word
      catch_all
        i32.const 0
      end
    catch $word
    end))`
const [legacyOriginal, legacyFull] = recoveredModules(legacyTry)
const [, legacySelection] = recoveredModules(legacyTry, ['choose'])
for (const module of [legacyOriginal, legacyFull, legacySelection]) {
  const word = new WebAssembly.Tag({parameters: ['i32']})
  const pair = new WebAssembly.Tag({parameters: ['i32', 'i64']})
  let thrown
  const api = new WebAssembly.Instance(module, {host: {word, pair, act() {
    if (thrown) throw thrown
  }}}).exports
  assert.equal(api.choose(0), 45)
  thrown = new WebAssembly.Exception(word, [41])
  assert.equal(api.choose(0), 45)
  assert.equal(api.choose(1), 41)
  thrown = new WebAssembly.Exception(pair, [40, 9007199254740994n])
  assert.equal(api.choose(1), 45)
  thrown = new Error('host')
  assert.equal(api.choose(0), 10)
  if (module !== legacySelection) {
    assert.equal(api.nested(), 42)
    assert.equal(api.escape(), 42)
  }
}

const overlappingNames = `(module
  (global $cell (mut i32) (i32.const 3))
  (global $other (@name "cell") (mut i32) (i32.const 7))
  (tag $signal (@name "cell") (param i32))
  (export "signal" (tag $signal))
  (func (export "fire") (param $cell i32) (param $tag0 i32)
    local.get $cell global.set $other
    global.get $cell global.get $other i32.add local.get $tag0 i32.add throw $signal))`
for (const module of recoveredModules(overlappingNames)) {
  const {signal, fire} = new WebAssembly.Instance(module).exports
  assert.throws(() => fire(5, 11), error => error.is(signal) && error.getArg(signal, 0) === 19)
}
const collisionSource = readFileSync(join(root, 'selected.dx'), 'utf8')
for (const fragment of ['(global (mut cell)', '(global (mut g1)', '(tag tag0 ',
  '[(p0 i32/T) (p1 i32/T)]', '(global/set g1 ', '(throw tag0 ']) {
  assert.ok(collisionSource.includes(fragment), collisionSource)
}

const globalsWat = `(module
  (import "env" "seed" (global $seed i32))
  (import "env" "wide" (global $wide (mut i64)))
  (global $local (mut i32) (global.get $seed))
  (global $fixed i32 (i32.const -2147483648))
  (global $large i64 (i64.const -9007199254740993))
  (export "counter" (global $local)) (export "alias" (global $local))
  (export "seed" (global $seed)) (export "wide" (global $wide))
  (export "fixed" (global $fixed)) (export "large" (global $large))
  (func (export "add") (param i32) (result i32)
    (global.set $local (i32.add (global.get $local) (local.get 0)))
    (global.get $local)))`
for (const module of recoveredModules(globalsWat)) {
  const env = {seed: new WebAssembly.Global({value: 'i32'}, 40),
    wide: new WebAssembly.Global({value: 'i64', mutable: true}, 1n)}
  const api = new WebAssembly.Instance(module, {env}).exports
  assert.equal(api.counter.value, api.alias.value)
  assert.equal(api.seed, env.seed)
  assert.equal(api.wide, env.wide)
  assert.equal(api.add(2), 42)
  api.alias.value = 100
  assert.equal(api.add(-1), 99)
  assert.equal(api.counter.value, 99)
  api.counter.value = -7
  assert.equal(api.alias.value, -7)
  assert.equal(api.fixed.value, -2147483648)
  assert.throws(() => { api.fixed.value = 0 }, TypeError)
  assert.equal(api.large.value, -9007199254740993n)
  api.wide.value = 9007199254740995n
  assert.equal(env.wide.value, 9007199254740995n)
  assert.equal(new WebAssembly.Instance(module, {env}).exports.counter.value, 40)
}
const globalSource = readFileSync(join(root, 'selected.dx'), 'utf8')
for (const fragment of ['(import/global seed ', '(global (mut local) i32/T (global/get seed))',
  '(global/set local ', '(global/get local)', '(export "alias" (global local))']) {
  assert.ok(globalSource.includes(fragment), globalSource)
}
for (const module of recoveredModules('(module (global (export "only") i32 (i32.const -7)))', ['only'])) {
  const {only} = new WebAssembly.Instance(module).exports
  assert.equal(only.value, -7)
  assert.throws(() => { only.value = 1 }, TypeError)
}
for (const module of recoveredModules('(module (memory (export "heap") 1 2 shared))', ['heap'])) {
  const {heap} = new WebAssembly.Instance(module).exports
  assert.ok(heap.buffer instanceof SharedArrayBuffer)
  assert.equal(heap.grow(1), 1)
}
const bareFields = `(func (export "add") (param i32 i32) (result i32) local.get 0 local.get 1 i32.add)
  (func (export "mul") (param i32 i32) (result i32) local.get 0 local.get 1 i32.mul)
  (global $counter (export "counter") (mut i32) (i32.const 42)) (memory (export "mem") 1 1)`
for (const module of recoveredModules(`(module ${bareFields})`)) {
  const api = new WebAssembly.Instance(module).exports
  assert.equal(api.add(19, 23), 42)
  assert.equal(api.mul(6, 7), 42)
  assert.equal(api.counter.value, 42)
  api.counter.value = 3
  assert.equal(api.counter.value, 3)
  assert.equal(api.mem.buffer.byteLength, 65536)
  assert.throws(() => api.mem.grow(1), RangeError)
}

assert.match(readFileSync(join(root, 'selected.dx'), 'utf8'), /\(global \(mut counter\) i32\/T 42\)/)

for (const module of recoveredModules('(module)')) {
  assert.deepEqual(Object.keys(new WebAssembly.Instance(module).exports), [])
}
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module
  (func (export "word") (result i32) i32.const 7)
  (func (export "wide") (param i64) (result i64) local.get 0))`})
const providers = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(binaryPath))).exports
for (const module of recoveredModules(`(module
  (import "env" "shared" (func (result i32)))
  (import "env" "shared" (func (param i64) (result i64))))`)) {
  assert.deepEqual(WebAssembly.Module.imports(module).map(x => [x.module, x.name, x.kind]),
    [['env', 'shared', 'function'], ['env', 'shared', 'function']])
  let reads = 0
  new WebAssembly.Instance(module, {env: {get shared() { return [providers.word, providers.wide][reads++] }}})
  assert.equal(reads, 2)
  assert.throws(() => new WebAssembly.Instance(module, {env: {}}), WebAssembly.LinkError)
  assert.throws(() => new WebAssembly.Instance(module, {env: {shared: providers.word}}), WebAssembly.LinkError)
}
const mixedImports = `(module
  (import "env" "slot" (global $seed i32))
  (import "env" "slot" (func $observe (param i32)))
  (import "env" "slot" (global $unused (mut i64)))
  (import "env" "done" (func $done))
  (func $init (call $observe (global.get $seed)) (call $done))
  (start $init))`
for (const module of recoveredModules(mixedImports)) {
  assert.deepEqual(WebAssembly.Module.imports(module).map(i => [i.name, i.kind]),
    [['slot', 'global'], ['slot', 'function'], ['slot', 'global'], ['done', 'function']])
  function instantiate(unused) {
    const visits = []
    const fields = [new WebAssembly.Global({value: 'i32'}, 42), n => visits.push(n), unused]
    new WebAssembly.Instance(module, {env: {
      get slot() { visits.push('slot'); return fields.shift() },
      get done() { visits.push('done'); return () => visits.push('start') },
    }})
    return visits
  }
  assert.deepEqual(instantiate(new WebAssembly.Global({value: 'i64', mutable: true}, 7n)),
    ['slot', 'slot', 'slot', 'done', 42, 'start'])
  for (const invalid of [undefined, new WebAssembly.Global({value: 'i64'}, 7n),
    new WebAssembly.Global({value: 'i32', mutable: true}, 7)]) {
    assert.throws(() => instantiate(invalid), WebAssembly.LinkError)
  }
}
const allImportKinds = `(module
  (import "host" "table" (table $a 1 2 funcref))
  (import "host" "seed" (global $seed i64))
  (import "host" "event" (tag $event (param i32)))
  (import "host" "visit" (func $visit (param i64)))
  (import "host" "memory" (memory $m 1 2))
  (import "host" "table" (table $b 0 funcref))
  (import "host" "total" (global $total (mut i64)))
  (func $init (global.set $total (global.get $seed)) (call $visit (global.get $total)))
  (start $init))`
for (const module of recoveredModules(allImportKinds)) {
  const expected = ['table', 'seed', 'event', 'visit', 'memory', 'table', 'total']
  assert.deepEqual(WebAssembly.Module.imports(module).map(i => i.name), expected)
  const total = new WebAssembly.Global({value: 'i64', mutable: true}, 0n)
  const host = {
    table: new WebAssembly.Table({initial: 1, maximum: 2, element: 'anyfunc'}),
    seed: 9007199254740993n,
    event: new WebAssembly.Tag({parameters: ['i32']}),
    visit(n) { assert.equal(n, host.seed) },
    memory: new WebAssembly.Memory({initial: 1, maximum: 2}),
    total,
  }
  const lookups = []
  new WebAssembly.Instance(module, {host: new Proxy(host, {
    get(object, name) { lookups.push(name); return object[name] },
  })})
  assert.deepEqual(lookups, expected)
  assert.equal(total.value, host.seed)
  for (const [name, wrong] of [
    ['memory', new WebAssembly.Memory({initial: 0, maximum: 2})],
    ['table', new WebAssembly.Table({initial: 1, element: 'anyfunc'})],
    ['event', new WebAssembly.Tag({parameters: ['f32']})],
  ]) {
    assert.throws(() => new WebAssembly.Instance(module, {host: {...host, [name]: wrong}}), WebAssembly.LinkError)
  }
}
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module
  (global (export "narrow") f32 (f32.const 1))
  (global (export "wide") (mut f64) (f64.const 2))
  (global (export "lanes") (mut v128) (v128.const i32x4 1 2 3 4)))`})
const numericGlobals = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(binaryPath))).exports
for (const module of recoveredModules(`(module
  (import "env" "narrow" (global f32))
  (import "env" "wide" (global (mut f64)))
  (import "env" "lanes" (global (mut v128))))`)) {
  assert.deepEqual(WebAssembly.Module.imports(module).map(i => i.name), ['narrow', 'wide', 'lanes'])
  new WebAssembly.Instance(module, {env: numericGlobals})
  assert.throws(() => new WebAssembly.Instance(module, {env: {...numericGlobals, lanes: numericGlobals.wide}}),
    WebAssembly.LinkError)
}
for (const module of recoveredModules(`(module
  (import "env" "narrow" (global $n f32))
  (import "env" "wide" (global $w (mut f64)))
  (export "first" (global $n)) (export "alias" (global $w)))`, ['alias', 'first'])) {
  const {first, alias} = new WebAssembly.Instance(module, {env: numericGlobals}).exports
  assert.equal(first.value, 1)
  alias.value = 17.5
  assert.equal(numericGlobals.wide.value, 17.5)
  numericGlobals.wide.value = 2
}
for (const module of recoveredModules('(module (import "host" "init" (func $init)) (start $init))')) {
  let calls = 0
  new WebAssembly.Instance(module, {host: {init() { calls++ }}})
  assert.equal(calls, 1)
}
for (const module of recoveredModules(`(module
  (import "env" "callbacks" (table 0 funcref))
  (func $one (result i32) i32.const 1)
  (func $two (result i32) i32.const 2)
  (elem (i32.const 0) $one $two)
  (elem (i32.const 1) $one))`)) {
  const callbacks = new WebAssembly.Table({initial: 2, element: 'anyfunc'})
  new WebAssembly.Instance(module, {env: {callbacks}})
  assert.equal(callbacks.get(0)(), 1)
  assert.equal(callbacks.get(0), callbacks.get(1))
  const short = new WebAssembly.Table({initial: 1, element: 'anyfunc'})
  assert.throws(() => new WebAssembly.Instance(module, {env: {callbacks: short}}), WebAssembly.RuntimeError)
}
for (const module of recoveredModules('(module (func (export "") (result i32) i32.const 19))')) {
  assert.equal(new WebAssembly.Instance(module).exports[''](), 19)
}
execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {input: `(module
  (func (export "ok") (result i32) i32.const 1)
  ${opaqueRecord} (global (export "bad") (ref null $opaque) (ref.null $opaque)))`})
const unsupported = reverse()
assert.equal(unsupported.status, 1)
assert.equal(unsupported.stdout, '')
assert.match(unsupported.stderr, /unsupported global type/)
assert.equal(reverse('ok').status, 0)
// Element section with one segment and the invalid flags value 8.
writeFileSync(binaryPath, Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 9, 2, 1, 8]))
const malformedElements = reverse()
assert.equal(malformedElements.status, 1)
assert.equal(malformedElements.stdout, '')
assert.match(malformedElements.stderr, /invalid Wasm element section/)

// A memory and a parameter compete for the same name.
for (const module of recoveredModules(`(module (memory $x 1)
  (data (i32.const 4) "A")
  (func (export "f") (param $x i32) (result i32) (i32.load $x (local.get $x))))`)) {
  const {f} = new WebAssembly.Instance(module).exports
  assert.equal(f(0), 0)
  assert.equal(f(4), 65)
}
const shadowSource = readFileSync(join(root, 'selected.dx'), 'utf8')
assert.match(shadowSource, /\(memory x 1\)/)
assert.match(shadowSource, /\(p0 i32\/T\)/)
assert.match(shadowSource, /\(memory\/load-i32 x /)

const memoryWat = `(module
  (import "env" "heap" (memory $host 1 2))
  (memory $local 1 2)
  (data (memory $local) (i32.const 0) "A")
  (export "local" (memory $local)) (export "alias" (memory $local))
  (export "external" (memory $host))
  (func (export "read") (result i32) (i32.load8_u $local (i32.const 0))))`
for (const module of recoveredModules(memoryWat, ['local', 'external', 'alias', 'read'])) {
  const heap = new WebAssembly.Memory({initial: 1, maximum: 2})
  const api = new WebAssembly.Instance(module, {env: {heap}}).exports
  assert.equal(api.external, heap)
  assert.equal(api.local, api.alias)
  assert.equal(api.read(), 65)
  new Uint8Array(api.alias.buffer)[0] = 42
  assert.equal(api.read(), 42)
  assert.equal(new Uint8Array(heap.buffer)[0], 0)
  assert.equal(api.local.grow(1), 1)
  assert.equal(api.alias.buffer.byteLength, 131072)
  assert.throws(() => api.alias.grow(1), RangeError)
}
const memorySource = readFileSync(join(root, 'selected.dx'), 'utf8')
for (const fragment of ['(import/memory host ', '(memory local ', '(data d0 local ',
  '(memory/load-byte local ', '(export "external" (memory host))', '(export "alias" (memory local))']) {
  assert.ok(memorySource.includes(fragment), memorySource)
}

const bulkNames = `(module
  (memory $dest 1 2) (memory $src 1) (memory $dup (@name "src") 1)
  (memory $collision (@name "payload") 1)
  (data $bytes "A")
  (func $payload (result i32) (memory.size $collision))
  (func (export "run") (result i32)
    (memory.init $src $bytes (i32.const 0) (i32.const 0) (i32.const 1))
    (memory.fill $src (i32.const 1) (i32.const 66) (i32.const 1))
    (memory.copy $dest $src (i32.const 4) (i32.const 0) (i32.const 2))
    (i32.store8 $dup (i32.const 0) (i32.const 3))
    (i32.add (i32.load16_u $dest (i32.const 4))
      (i32.add (memory.grow $dest (i32.const 1))
        (i32.add (call $payload) (i32.load8_u $dup (i32.const 0)))))))`
for (const module of recoveredModules(bulkNames)) {
  assert.equal(new WebAssembly.Instance(module).exports.run(), 0x4241 + 5)
}
const bulkSource = readFileSync(join(root, 'selected.dx'), 'utf8')
for (const fragment of ['(memory/init src bytes ', '(memory/fill src ', '(memory/copy dest src ',
  '(memory/grow dest ', '(memory/store-byte m2 ', '(memory/size m3)']) {
  assert.ok(bulkSource.includes(fragment), bulkSource)
}

const tableWat = `(module
  (type $unary (func (param i32) (result i32)))
  (import "env" "callbacks" (table $host 1 2 funcref))
  (table $local 2 3 funcref)
  (table $duplicate (@name "local") (export "empty") 0 funcref)
  (func $increment (type $unary) local.get 0 i32.const 1 i32.add)
  (elem (table $local) (i32.const 0) func $increment)
  (export "local" (table $local)) (export "alias" (table $local))
  (export "host" (table $host))
  (func (export "host-call") (param $host i32) (result i32)
    local.get $host i32.const 0 call_indirect $host (type $unary))
  (func (export "apply") (param $local i32) (result i32)
    local.get 0 i32.const 0 call_indirect $local (type $unary)))`
for (const module of recoveredModules(tableWat, ['local', 'apply', 'alias', 'host', 'host-call', 'empty'])) {
  const callbacks = new WebAssembly.Table({element: 'anyfunc', initial: 1, maximum: 2})
  const api = new WebAssembly.Instance(module, {env: {callbacks}}).exports
  assert.equal(api.host, callbacks)
  assert.equal(api.local, api.alias)
  const increment = api.local.get(0)
  callbacks.set(0, increment)
  assert.equal(api['host-call'](9), 10)
  assert.equal(api.empty.length, 0)
  assert.equal(api.apply(41), 42)
  assert.equal(api.alias.get(1), null)
  api.alias.set(0, null)
  assert.throws(() => api.apply(41), WebAssembly.RuntimeError)
  api.local.set(0, increment)
  assert.equal(api.apply(0), 1)
  assert.equal(api.alias.grow(1), 2)
  assert.equal(api.local.length, 3)
  assert.throws(() => api.local.grow(1), RangeError)
}
const tableSource = readFileSync(join(root, 'selected.dx'), 'utf8')
for (const fragment of ['(import/table host ', '(table local ', '(elements local ',
  '(table/call host ', '(table/call local ', '(export "alias" (table local))', '(table t2 ']) {
  assert.ok(tableSource.includes(fragment), tableSource)
}
for (const module of recoveredModules(tableWat, ['local'])) {
  const api = new WebAssembly.Instance(module, {
    env: {callbacks: new WebAssembly.Table({element: 'anyfunc', initial: 1, maximum: 2})},
  }).exports
  assert.equal(api.local.get(0)(41), 42)
}
{
  const wat = `(module
    (import "env" "slot" (global $slot (mut funcref)))
    (export "left" (global $slot)) (export "right" (global $slot))
    (func (export "clear") ref.null func global.set $slot)
    (func (export "unused") unreachable))`
  const {answer} = new WebAssembly.Instance(new WebAssembly.Module(
    execFileSync('wasm-tools', ['parse'], {input: '(module (func (export "answer") (result i32) i32.const 42))'})
  )).exports
  const names = ['right', 'left', 'clear']
  const [original, rebuilt] = recoveredModules(wat, names)
  assert.deepEqual(WebAssembly.Module.exports(rebuilt).map(item => item.name), names)
  for (const module of [original, rebuilt]) {
    const slot = new WebAssembly.Global({value: 'anyfunc', mutable: true}, null)
    const {left, right, clear} = new WebAssembly.Instance(module, {env: {slot}}).exports
    slot.value = answer
    assert.equal(left.value(), 42)
    assert.equal(right.value, answer)
    clear()
    assert.equal(slot.value, null)
    assert.equal(right.value, null)
  }
}
for (const [field, message] of [
  [opaqueRecord + ' (global (export "field") (ref null $opaque) (ref.null $opaque))', /unsupported global type at index 0/],
  ['(global (export "field") funcref (ref.null extern))', /unsupported global type at index 0/],
  [opaqueRecord + ' (table (export "field") 1 (ref null $opaque))', /unsupported table at index 0/],
  ['(export "field" (global 7))', /unknown global index/],
  ['(export "field" (memory 7))', /unsupported memory index/],
  ['(export "field" (tag 7))', /unsupported Wasm tag at index 7/],
]) {
  execFileSync('wasm-tools', ['parse', '-', '-o', binaryPath], {
    input: `(module (func (export "valid") (result i32) i32.const 1) ${field})`,
  })
  const failed = reverse('valid', 'field')
  assert.equal(failed.status, 1)
  assert.equal(failed.stdout, '')
  assert.match(failed.stderr, message)
}
const invalidSeed = file('invalid-seed.wat', `(module
  (global (mut i64) (i64.const 7)) (global $copy i64 (global.get 0))
  (func (export "read") (result i64) global.get $copy))`)
execFileSync('wasm-tools', ['parse', invalidSeed, '-o', join(root, 'out.wasm')])
const mutableSeed = reverse('read')
assert.equal(mutableSeed.status, 1)
assert.equal(mutableSeed.stdout, '')
assert.match(mutableSeed.stderr, /expected an immutable global at index 0/)

{
  const dx = fileURLToPath(new URL('../dx', import.meta.url))
  const formatter = ['fmt', '--compiler', compiler]
  const input = [
    '( ; trait/private&object in a comment',
    '  trait/private&object Count :type T :pack pack (current [Self] i32/T))',
    '(fn example [] text/T "(trait/private&object")',
    '(trait/private&objects)',
    '(trait/view&private T :of Read :pack pack)',
    '',
  ]
  const source = file('format/sample.dx', input.join('\n'))
  assert.equal(spawnSync(dx, [...formatter, '--check', source]).status, 1)
  execFileSync(dx, [...formatter, source])
  input[1] = input[1].replace('private&object', 'object&private')
  input[4] = input[4].replace('view&private', 'private&view')
  assert.equal(readFileSync(source, 'utf8'), input.join('\n'))
  execFileSync(dx, [...formatter, '--check', source])
}
